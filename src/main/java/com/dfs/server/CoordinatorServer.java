
package com.dfs.server;

import java.io.*;
import java.net.*;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;

public class CoordinatorServer {

    private static final int PORT = 6000;
    public static final int HTTP_PORT = 6080;
    private static final String HOST = "localhost";

    private static final int[] NODE_PORTS = {
        6001, 6002, 6003
    };

    private static final int BACKUP_PORT = 6004;

    private static final Path STORAGE_DIR = Path.of("storage");
    private static final Path TEMP_DIR =
            STORAGE_DIR.resolve("coordinator-temp");

    private static final Path MARKER_FILE =
            STORAGE_DIR.resolve("backup-initialized.txt");

    private static final Path PENDING_FILE =
            STORAGE_DIR.resolve("pending-backups.txt");

    private static final Path PENDING_PRIMARY_FILE =
            STORAGE_DIR.resolve("pending-primary-restores.txt");

    private static final Object NODE_SELECTION_LOCK = new Object();
    private static final Object BACKUP_LOCK = new Object();
    private static final Object PRIMARY_RECOVERY_LOCK = new Object();

    private static int nextNode = 0;

    public static void main(String[] args) {

        ExecutorService tcpExecutor = Executors.newCachedThreadPool();

        try {
            Files.createDirectories(TEMP_DIR);

            try (ServerSocket serverSocket = new ServerSocket(PORT)) {

                System.out.println("==============================");
                System.out.println(" DISTRIBUTED FILE COORDINATOR");
                System.out.println("==============================");
                System.out.println("Coordinator started on port: " + PORT);

                initializeBackupSystem();
                CoordinatorHttpApi.start(HTTP_PORT);
                startPrimaryRecoveryScheduler();

                System.out.println("\nWaiting for clients...");

                while (true) {

                    Socket client = serverSocket.accept();
                    tcpExecutor.submit(() -> handleTcpClient(client));
                }
            }

        } catch (IOException e) {

            System.out.println(
                    "Coordinator error: " + e.getMessage());
        } finally {
            tcpExecutor.shutdown();
        }
    }

    private static void handleTcpClient(Socket client) {

        try (Socket socket = client;
             DataInputStream input = new DataInputStream(
                     socket.getInputStream());
             DataOutputStream output = new DataOutputStream(
                     socket.getOutputStream())) {

            System.out.println("\nClient connected!");

            String command = input.readUTF();

            if (command.equals("UPLOAD")) {

                receiveAndReplicate(input, output);

            } else if (command.equals("LIST")) {

                sendAllFiles(output);

            } else if (command.equals("DOWNLOAD")) {

                handleDownload(input, output);

            } else {

                output.writeUTF("Unknown command");
            }

            output.flush();

        } catch (IOException e) {
            System.out.println(
                    "Client connection error: " + e.getMessage());
        }
    }

    // INITIAL BACKUP SYSTEM

    private static void initializeBackupSystem() throws IOException {

        if (Files.exists(MARKER_FILE)) {

            System.out.println(
                    "\nInitial backup already completed.");

            System.out.println(
                    "Checking pending backups...");

            processPendingBackups();

        } else {

            System.out.println(
                    "\nFirst-time backup synchronization...");

            synchronizeExistingFiles();
        }

        processPendingPrimaryRestores();
    }

    private static void synchronizeExistingFiles()
            throws IOException {

        boolean allNodesScanned = true;

        for (int i = 0; i < NODE_PORTS.length; i++) {

            int nodeNumber = i + 1;

            System.out.println(
                    "\nChecking existing files on Node " + nodeNumber);

            try {

                List<String> files = getNodeFiles(NODE_PORTS[i]);

                for (String fileName : files) {
                    addPendingBackup(nodeNumber, fileName);
                }

            } catch (IOException e) {

                allNodesScanned = false;

                System.out.println(
                        "Node " + nodeNumber
                        + " unavailable: " + e.getMessage());
            }
        }

        processPendingBackups();

        if (allNodesScanned) {

            Files.writeString(
                    MARKER_FILE,
                    "Initial backup synchronization completed.");

            System.out.println(
                    "\nInitial backup scan completed.");

        } else {

            System.out.println(
                    "\nSome original nodes were unavailable.");

            System.out.println(
                    "Initial scan will be retried next startup.");
        }
    }

    // UPLOAD AND REPLICATION

    private static void receiveAndReplicate(
            DataInputStream input,
            DataOutputStream output) throws IOException {

        String fileName = input.readUTF();
        long fileSize = input.readLong();

        if (!isValidFileName(fileName) || fileSize < 0) {
            output.writeUTF("Invalid file information");
            return;
        }

        Path tempFile = Files.createTempFile(
                TEMP_DIR, "upload-", ".tmp");

        try {

            try (FileOutputStream fileOutput =
                         new FileOutputStream(tempFile.toFile())) {

                byte[] buffer = new byte[4096];
                long remaining = fileSize;

                while (remaining > 0) {

                    int bytesRead = input.read(
                            buffer,
                            0,
                            (int) Math.min(buffer.length, remaining)
                    );

                    if (bytesRead == -1) {
                        throw new IOException(
                                "Client transfer interrupted");
                    }

                    fileOutput.write(buffer, 0, bytesRead);
                    remaining -= bytesRead;
                }
            }

            int selectedNode = selectNextNodeIndex();

            int nodeNumber = selectedNode + 1;
            int originalPort = NODE_PORTS[selectedNode];

            System.out.println(
                    "Original destination: Node " + nodeNumber);

            boolean originalSaved = uploadToNode(
                    originalPort, fileName, tempFile);

            String backupName =
                    "node" + nodeNumber + "__" + fileName;

            boolean backupSaved = uploadToNode(
                    BACKUP_PORT, backupName, tempFile);

            if (originalSaved && backupSaved) {

                removePendingBackup(nodeNumber, fileName);

                output.writeUTF("UPLOAD_SUCCESS");

                System.out.println(
                        "Original and backup copies saved.");

                processPendingBackups();

            } else if (originalSaved) {

                addPendingBackup(nodeNumber, fileName);

                output.writeUTF("UPLOAD_PARTIAL_SUCCESS");

                System.out.println(
                        "Original saved. Backup is pending.");

            } else if (backupSaved) {

                addPendingPrimaryRestore(nodeNumber, fileName);

                output.writeUTF("UPLOAD_PARTIAL_SUCCESS");

                System.out.println(
                        "Backup saved, primary restoration queued.");

            } else {

                output.writeUTF("UPLOAD_FAILED");

                System.out.println(
                        "Neither copy could be saved.");
            }

        } finally {

            Files.deleteIfExists(tempFile);
        }
    }

    private static boolean uploadToNode(
            int port, String fileName, Path filePath) {

        try (Socket socket = connectToNode(port);
             DataOutputStream output = new DataOutputStream(
                     socket.getOutputStream());
             DataInputStream input = new DataInputStream(
                     socket.getInputStream());
             FileInputStream fileInput =
                     new FileInputStream(filePath.toFile())) {

            output.writeUTF("UPLOAD");
            output.writeUTF(fileName);
            output.writeLong(Files.size(filePath));

            byte[] buffer = new byte[4096];
            int bytesRead;

            while ((bytesRead = fileInput.read(buffer)) != -1) {
                output.write(buffer, 0, bytesRead);
            }

            output.flush();

            return input.readUTF().equals("UPLOAD_SUCCESS");

        } catch (IOException e) {

            System.out.println(
                    "Could not upload to port " + port
                    + ": " + e.getMessage());

            return false;
        }
    }

    // DOWNLOAD AND AUTOMATIC BACKUP RECOVERY

    private static void handleDownload(
            DataInputStream input,
            DataOutputStream output) throws IOException {

        String fileName = input.readUTF();

        if (!isValidFileName(fileName)) {
            output.writeUTF("DOWNLOAD_FAILED");
            return;
        }

        System.out.println(
                "Download requested: " + fileName);

        Set<Integer> candidates = findCandidateNodes(fileName);

        if (candidates.isEmpty()) {

            output.writeUTF("NOT_FOUND");

            System.out.println(
                    "File not found: " + fileName);

            return;
        }

        int selectedNode;

        if (candidates.size() > 1) {

            output.writeUTF("MULTIPLE");
            output.writeInt(candidates.size());

            for (int nodeNumber : candidates) {
                output.writeInt(nodeNumber);
            }

            output.flush();

            selectedNode = input.readInt();

            if (!candidates.contains(selectedNode)) {

                output.writeUTF("DOWNLOAD_CANCELLED");
                return;
            }

        } else {

            selectedNode = candidates.iterator().next();
        }

        int originalPort = NODE_PORTS[selectedNode - 1];

        Path tempFile = Files.createTempFile(
                TEMP_DIR, "download-", ".tmp");

        try {

            System.out.println(
                    "Checking original file on Node "
                    + selectedNode + "...");

            boolean downloaded = downloadFromNode(
                    originalPort, fileName, tempFile);

            if (downloaded) {

                System.out.println(
                        "Original file retrieved from Node "
                        + selectedNode + ".");

            } else {

                System.out.println(
                        "Original unavailable. Trying Node 4 backup...");

                String backupName =
                        "node" + selectedNode + "__" + fileName;

                downloaded = downloadFromNode(
                        BACKUP_PORT, backupName, tempFile);

                if (downloaded) {

                    System.out.println(
                            "File recovered from Node 4: "
                            + backupName);
                }
            }

            if (!downloaded) {

                output.writeUTF("DOWNLOAD_FAILED");

                System.out.println(
                        "File could not be recovered.");

                return;
            }

            output.writeUTF("DOWNLOAD_SUCCESS");
            output.writeLong(Files.size(tempFile));

            try (FileInputStream fileInput =
                         new FileInputStream(tempFile.toFile())) {

                byte[] buffer = new byte[4096];
                int bytesRead;

                while ((bytesRead = fileInput.read(buffer)) != -1) {
                    output.write(buffer, 0, bytesRead);
                }
            }

            output.flush();

            System.out.println(
                    "Download completed: " + fileName);

        } finally {

            Files.deleteIfExists(tempFile);
        }
    }

    // FIND MATCHING FILES ON ORIGINAL AND BACKUP NODES

    private static Set<Integer> findCandidateNodes(
            String fileName) {
        return findCandidateNodesWithStatus(fileName).candidates();
    }

    private record CandidateSearchResult(
            Set<Integer> candidates,
            boolean anyNodeUnreachable) {}

    private static CandidateSearchResult findCandidateNodesWithStatus(
            String fileName) {

        Set<Integer> candidates = new TreeSet<>();
        boolean anyNodeUnreachable = false;

        for (int i = 0; i < NODE_PORTS.length; i++) {

            try {

                List<String> files = getNodeFiles(NODE_PORTS[i]);

                if (files.contains(fileName)) {
                    candidates.add(i + 1);
                }

            } catch (IOException e) {

                anyNodeUnreachable = true;
                System.out.println(
                        "Could not search Node " + (i + 1));
            }
        }

        try {

            List<String> backupFiles = getNodeFiles(BACKUP_PORT);

            for (int nodeNumber = 1;
                    nodeNumber <= NODE_PORTS.length;
                    nodeNumber++) {

                String backupName =
                        "node" + nodeNumber + "__" + fileName;

                if (backupFiles.contains(backupName)) {
                    candidates.add(nodeNumber);
                }
            }

        } catch (IOException e) {

            anyNodeUnreachable = true;
            System.out.println(
                    "Could not search backup node.");
        }

        return new CandidateSearchResult(candidates, anyNodeUnreachable);
    }

    // DOWNLOAD A FILE FROM A NODE

    private static boolean downloadFromNode(
            int port, String fileName, Path destination) {

        try (Socket socket = connectToNode(port);
             DataOutputStream output = new DataOutputStream(
                     socket.getOutputStream());
             DataInputStream input = new DataInputStream(
                     socket.getInputStream())) {

            output.writeUTF("DOWNLOAD");
            output.writeUTF(fileName);
            output.flush();

            long fileSize = input.readLong();

            if (fileSize < 0) {
                return false;
            }

            try (FileOutputStream fileOutput =
                         new FileOutputStream(destination.toFile())) {

                byte[] buffer = new byte[4096];
                long remaining = fileSize;

                while (remaining > 0) {

                    int bytesRead = input.read(
                            buffer,
                            0,
                            (int) Math.min(buffer.length, remaining)
                    );

                    if (bytesRead == -1) {
                        throw new IOException(
                                "Download interrupted");
                    }

                    fileOutput.write(buffer, 0, bytesRead);
                    remaining -= bytesRead;
                }
            }

            return true;

        } catch (IOException e) {

            System.out.println(
                    "Download from port " + port
                    + " failed: " + e.getMessage());

            return false;
        }
    }

    // BACKUP QUEUE

    private static void addPendingBackup(
            int nodeNumber, String fileName) throws IOException {

        if (!isValidFileName(fileName)) {
            return;
        }

        synchronized (BACKUP_LOCK) {
            String entry = nodeNumber + "\t" + fileName;

            List<String> pending = readPendingBackups();

            if (!pending.contains(entry)) {

                pending.add(entry);

                Files.write(
                        PENDING_FILE,
                        pending,
                        StandardOpenOption.CREATE,
                        StandardOpenOption.TRUNCATE_EXISTING
                );
            }
        }
    }

    private static void removePendingBackup(
            int nodeNumber, String fileName) throws IOException {

        synchronized (BACKUP_LOCK) {
            String entry = nodeNumber + "\t" + fileName;

            List<String> pending = readPendingBackups();

            pending.remove(entry);

            Files.write(
                    PENDING_FILE,
                    pending,
                    StandardOpenOption.CREATE,
                    StandardOpenOption.TRUNCATE_EXISTING
            );
        }
    }

    private static List<String> readPendingBackups()
            throws IOException {

        synchronized (BACKUP_LOCK) {
            if (!Files.exists(PENDING_FILE)) {
                return new ArrayList<>();
            }

            return new ArrayList<>(
                    Files.readAllLines(PENDING_FILE));
        }
    }

    private static List<String> processPendingBackups()
            throws IOException {

        synchronized (BACKUP_LOCK) {

        List<String> pending = readPendingBackups();
        List<String> completedKeys = new ArrayList<>();

        if (pending.isEmpty()) {
            System.out.println("No pending backups.");
            return completedKeys;
        }

        if (!isNodeAvailable(BACKUP_PORT)) {

            System.out.println(
                    "Backup Node 4 unavailable.");

            System.out.println(
                    "Pending backups will be retried later.");

            return completedKeys;
        }

        System.out.println(
                "\nRetrying " + pending.size()
                + " pending backup(s)...");

        List<String> remaining = new ArrayList<>();

        for (String entry : pending) {

            String[] parts = entry.split("\t", 2);

            if (parts.length != 2) {
                remaining.add(entry);
                continue;
            }

            int nodeNumber;

            try {
                nodeNumber = Integer.parseInt(parts[0]);
            } catch (NumberFormatException e) {
                remaining.add(entry);
                continue;
            }

            if (nodeNumber < 1 || nodeNumber > NODE_PORTS.length) {
                remaining.add(entry);
                continue;
            }

            String fileName = parts[1];

            Path tempFile = Files.createTempFile(
                    TEMP_DIR, "retry-", ".tmp");

            try {

                int originalPort = NODE_PORTS[nodeNumber - 1];

                boolean downloaded = downloadFromNode(
                        originalPort, fileName, tempFile);

                if (!downloaded) {
                    remaining.add(entry);
                    continue;
                }

                String backupName =
                        "node" + nodeNumber + "__" + fileName;

                boolean uploaded = uploadToNode(
                        BACKUP_PORT, backupName, tempFile);

                if (uploaded) {

                    completedKeys.add(fileName);
                    System.out.println(
                            "Backup completed: " + backupName);

                } else {

                    remaining.add(entry);
                }

            } finally {

                Files.deleteIfExists(tempFile);
            }
        }

        Files.write(
                PENDING_FILE,
                remaining,
                StandardOpenOption.CREATE,
                StandardOpenOption.TRUNCATE_EXISTING
        );

        System.out.println(
                "Pending backups remaining: " + remaining.size());
        return completedKeys;
        }
    }

    // LIST FILES

    private static void sendAllFiles(
            DataOutputStream output) throws IOException {

        StringBuilder allFiles = new StringBuilder();

        int originalCount = 0;
        int backupCount = 0;

        for (int i = 0; i < NODE_PORTS.length; i++) {

            allFiles.append("Node ")
                    .append(i + 1)
                    .append(":\n");

            try {

                List<String> files = getNodeFiles(NODE_PORTS[i]);

                if (files.isEmpty()) {
                    allFiles.append("  No files\n");
                }

                for (String file : files) {

                    allFiles.append("  - ")
                            .append(file)
                            .append("\n");

                    originalCount++;
                }

            } catch (IOException e) {

                allFiles.append("  Node unavailable\n");
            }

            allFiles.append("\n");
        }

        allFiles.append("Node 4 - BACKUP:\n");

        try {

            List<String> files = getNodeFiles(BACKUP_PORT);

            if (files.isEmpty()) {
                allFiles.append("  No backup files\n");
            }

            for (String file : files) {

                allFiles.append("  - ")
                        .append(file)
                        .append("\n");

                backupCount++;
            }

        } catch (IOException e) {

            allFiles.append("  Backup node unavailable\n");
        }

        int totalCopies = originalCount + backupCount;

        allFiles.append("\n------------------------------\n");
        allFiles.append("Original files: ")
                .append(originalCount)
                .append("\n");

        allFiles.append("Backup copies: ")
                .append(backupCount)
                .append("\n");

        allFiles.append("Total stored copies: ")
                .append(totalCopies);

        output.writeInt(totalCopies);
        output.writeUTF(allFiles.toString());

        System.out.println(
                "Listing completed. Original files: "
                + originalCount
                + ", Backup copies: " + backupCount);
    }

    // GENERAL HELPERS

    private static boolean isNodeAvailable(int port) {

        try (Socket socket = connectToNode(port);
             DataOutputStream output = new DataOutputStream(
                     socket.getOutputStream());
             DataInputStream input = new DataInputStream(
                     socket.getInputStream())) {

            output.writeUTF("PING");
            output.flush();

            return input.readUTF().equals("PONG");

        } catch (IOException e) {
            return false;
        }
    }

    private static List<String> getNodeFiles(int port)
            throws IOException {

        List<String> files = new ArrayList<>();

        try (Socket socket = connectToNode(port);
             DataOutputStream output = new DataOutputStream(
                     socket.getOutputStream());
             DataInputStream input = new DataInputStream(
                     socket.getInputStream())) {

            output.writeUTF("LIST");
            output.flush();

            int count = input.readInt();

            for (int i = 0; i < count; i++) {
                files.add(input.readUTF());
            }
        }

        return files;
    }

    private static Socket connectToNode(int port)
            throws IOException {

        Socket socket = new Socket();

        socket.connect(
                new InetSocketAddress(HOST, port), 3000);

        socket.setSoTimeout(30000);

        return socket;
    }

    public static boolean isValidFileName(String fileName) {

        return fileName != null
                && !fileName.isBlank()
                && !fileName.contains("/")
                && !fileName.contains("\\")
                && !fileName.contains("\t")
                && !fileName.contains("\n")
                && !fileName.contains("\r")
                && !fileName.equals(".")
                && !fileName.equals("..");
    }

    // HTTP API BRIDGE HELPERS

    private static int selectNextNodeIndex() {
        synchronized (NODE_SELECTION_LOCK) {
            int selected = nextNode;
            nextNode = (nextNode + 1) % NODE_PORTS.length;
            return selected;
        }
    }

    public static Path createTempFile(String prefix) throws IOException {
        Files.createDirectories(TEMP_DIR);
        return Files.createTempFile(TEMP_DIR, prefix, ".tmp");
    }

    public static String sanitizeFileName(String originalFileName) {
        if (originalFileName == null) {
            return "file";
        }
        String sanitized = originalFileName
                .replace("/", "_")
                .replace("\\", "_")
                .replace("\t", "_")
                .replace("\n", "_")
                .replace("\r", "_")
                .trim();
        if (sanitized.isBlank() || sanitized.equals(".") || sanitized.equals("..")) {
            return "file";
        }
        if (sanitized.length() > 150) {
            sanitized = sanitized.substring(sanitized.length() - 150);
        }
        return sanitized;
    }

    public static String generateStorageKey(String originalFileName) {
        return UUID.randomUUID() + "__" + sanitizeFileName(originalFileName);
    }

    public static String extractOriginalFileName(String storageKey) {
        if (storageKey != null && storageKey.length() > 38 && storageKey.charAt(36) == '_' && storageKey.charAt(37) == '_') {
            return storageKey.substring(38);
        }
        return storageKey;
    }

    public static UploadResult uploadFromTempFile(
            String originalFileName, Path tempFile) throws IOException {

        String displayName = sanitizeFileName(originalFileName);
        String storageKey = generateStorageKey(displayName);
        long fileSize = Files.size(tempFile);

        int selectedNode = selectNextNodeIndex();
        int nodeNumber = selectedNode + 1;
        int originalPort = NODE_PORTS[selectedNode];

        System.out.println(
                "[HTTP] Original destination: Node " + nodeNumber
                + " (" + storageKey + ")");

        boolean originalSaved = uploadToNode(
                originalPort, storageKey, tempFile);

        String backupName = "node" + nodeNumber + "__" + storageKey;
        boolean backupSaved = uploadToNode(
                BACKUP_PORT, backupName, tempFile);

        String backupStatus;
        if (originalSaved && backupSaved) {
            removePendingBackup(nodeNumber, storageKey);
            removePendingPrimaryRestore(nodeNumber, storageKey);
            backupStatus = "completed";
            processPendingBackups();
        } else if (originalSaved) {
            addPendingBackup(nodeNumber, storageKey);
            backupStatus = "pending";
        } else if (backupSaved) {
            addPendingPrimaryRestore(nodeNumber, storageKey);
            backupStatus = "backup_only";
        } else {
            backupStatus = "failed";
        }

        return new UploadResult(
                storageKey,
                displayName,
                fileSize,
                nodeNumber,
                originalSaved,
                backupSaved,
                backupStatus
        );
    }

    public static DownloadResult downloadToTempFile(
            String storageKey) throws IOException {

        if (!isValidFileName(storageKey)) {
            return new DownloadResult(
                    false, false, storageKey,
                    extractOriginalFileName(storageKey),
                    null, -1, -1, null);
        }

        CandidateSearchResult search = findCandidateNodesWithStatus(storageKey);
        Set<Integer> candidates = search.candidates();

        if (candidates.isEmpty()) {
            return new DownloadResult(
                    search.anyNodeUnreachable(), false, storageKey,
                    extractOriginalFileName(storageKey),
                    null, -1, -1, null);
        }

        int selectedNode = candidates.iterator().next();
        int originalPort = NODE_PORTS[selectedNode - 1];

        Path tempFile = createTempFile("http-download-");

        try {
            if (downloadFromNode(originalPort, storageKey, tempFile)) {
                System.out.println(
                        "[HTTP] Original file retrieved from Node "
                        + selectedNode + ": " + storageKey);
                return new DownloadResult(
                        true, true, storageKey,
                        extractOriginalFileName(storageKey),
                        tempFile, selectedNode, selectedNode, "original");
            }

            System.out.println(
                    "[HTTP] Original unavailable on Node "
                    + selectedNode + ". Trying Node 4 backup...");

            String backupName = "node" + selectedNode + "__" + storageKey;

            if (downloadFromNode(BACKUP_PORT, backupName, tempFile)) {
                System.out.println(
                        "[HTTP] File recovered from Node 4: " + backupName);
                return new DownloadResult(
                        true, true, storageKey,
                        extractOriginalFileName(storageKey),
                        tempFile, selectedNode, 4, "backup");
            }

            Files.deleteIfExists(tempFile);
            return new DownloadResult(
                    true, false, storageKey,
                    extractOriginalFileName(storageKey),
                    null, selectedNode, -1, null);

        } catch (IOException e) {
            Files.deleteIfExists(tempFile);
            throw e;
        }
    }

    public static List<NodeStatusInfo> getNodesStatus() {
        List<NodeStatusInfo> statuses = new ArrayList<>();
        for (int i = 0; i < NODE_PORTS.length; i++) {
            int nodeNumber = i + 1;
            int port = NODE_PORTS[i];
            boolean online = isNodeAvailable(port);
            statuses.add(new NodeStatusInfo(nodeNumber, "primary", port, online));
        }
        statuses.add(new NodeStatusInfo(4, "backup", BACKUP_PORT, isNodeAvailable(BACKUP_PORT)));
        return statuses;
    }

    public static NodesInventory getNodesInventory() throws IOException {
        List<NodeInventory> nodes = new ArrayList<>();
        int originalCount = 0;
        int backupCount = 0;

        for (int i = 0; i < NODE_PORTS.length; i++) {
            int nodeNumber = i + 1;
            int port = NODE_PORTS[i];
            try {
                List<String> rawFiles = getNodeFiles(port);
                List<NodeFileEntry> entries = new ArrayList<>();
                for (String key : rawFiles) {
                    entries.add(new NodeFileEntry(
                            key,
                            extractOriginalFileName(key),
                            null,
                            nodeNumber,
                            "original"
                    ));
                    originalCount++;
                }
                nodes.add(new NodeInventory(nodeNumber, "primary", port, true, entries));
            } catch (IOException e) {
                nodes.add(new NodeInventory(nodeNumber, "primary", port, false, List.of()));
            }
        }

        try {
            List<String> rawBackups = getNodeFiles(BACKUP_PORT);
            List<NodeFileEntry> backupEntries = new ArrayList<>();
            for (String backupKey : rawBackups) {
                int originNode = -1;
                String storageKey = backupKey;
                if (backupKey.startsWith("node")) {
                    int idx = backupKey.indexOf("__");
                    if (idx > 4) {
                        try {
                            originNode = Integer.parseInt(backupKey.substring(4, idx));
                            storageKey = backupKey.substring(idx + 2);
                        } catch (NumberFormatException ignored) {
                        }
                    }
                }
                backupEntries.add(new NodeFileEntry(
                        storageKey,
                        extractOriginalFileName(storageKey),
                        backupKey,
                        originNode,
                        "backup"
                ));
                backupCount++;
            }
            nodes.add(new NodeInventory(4, "backup", BACKUP_PORT, true, backupEntries));
        } catch (IOException e) {
            nodes.add(new NodeInventory(4, "backup", BACKUP_PORT, false, List.of()));
        }

        int pendingCount = readPendingBackups().size();
        return new NodesInventory(nodes, originalCount, backupCount, originalCount + backupCount, pendingCount);
    }

    public static BackupRetryResult retryPendingBackups() throws IOException {
        synchronized (BACKUP_LOCK) {
            int before = readPendingBackups().size();
            boolean backupOnline = isNodeAvailable(BACKUP_PORT);
            List<String> completedKeys = List.of();
            if (before > 0 && backupOnline) {
                completedKeys = processPendingBackups();
            }
            List<String> restoredPrimaryKeys = processPendingPrimaryRestores();
            int remaining = readPendingBackups().size();
            int completed = completedKeys.size();
            return new BackupRetryResult(
                    before, completed, remaining, backupOnline,
                    completedKeys, restoredPrimaryKeys);
        }
    }

    // PRIMARY NODE RECOVERY QUEUE

    private static void startPrimaryRecoveryScheduler() {
        ScheduledExecutorService scheduler = Executors.newSingleThreadScheduledExecutor(r -> {
            Thread t = new Thread(r, "primary-recovery-scheduler");
            t.setDaemon(true);
            return t;
        });
        scheduler.scheduleWithFixedDelay(() -> {
            try {
                if (Files.exists(PENDING_PRIMARY_FILE) && Files.size(PENDING_PRIMARY_FILE) > 0) {
                    processPendingPrimaryRestores();
                }
            } catch (IOException e) {
                System.out.println("Primary recovery scheduler error: " + e.getMessage());
            }
        }, 3, 3, TimeUnit.SECONDS);
    }

    private static void addPendingPrimaryRestore(
            int nodeNumber, String fileName) throws IOException {

        if (!isValidFileName(fileName) || nodeNumber < 1 || nodeNumber > NODE_PORTS.length) {
            return;
        }

        synchronized (PRIMARY_RECOVERY_LOCK) {
            String entry = nodeNumber + "\t" + fileName;
            List<String> pending = readPendingPrimaryRestores();
            if (!pending.contains(entry)) {
                pending.add(entry);
                Files.write(
                        PENDING_PRIMARY_FILE,
                        pending,
                        StandardOpenOption.CREATE,
                        StandardOpenOption.TRUNCATE_EXISTING
                );
            }
        }
    }

    private static void removePendingPrimaryRestore(
            int nodeNumber, String fileName) throws IOException {

        synchronized (PRIMARY_RECOVERY_LOCK) {
            if (!Files.exists(PENDING_PRIMARY_FILE)) {
                return;
            }
            String entry = nodeNumber + "\t" + fileName;
            List<String> pending = readPendingPrimaryRestores();
            if (pending.remove(entry)) {
                Files.write(
                        PENDING_PRIMARY_FILE,
                        pending,
                        StandardOpenOption.CREATE,
                        StandardOpenOption.TRUNCATE_EXISTING
                );
            }
        }
    }

    private static List<String> readPendingPrimaryRestores() throws IOException {
        synchronized (PRIMARY_RECOVERY_LOCK) {
            if (!Files.exists(PENDING_PRIMARY_FILE)) {
                return new ArrayList<>();
            }
            return new ArrayList<>(Files.readAllLines(PENDING_PRIMARY_FILE));
        }
    }

    public static List<String> processPendingPrimaryRestores() throws IOException {
        synchronized (PRIMARY_RECOVERY_LOCK) {
            List<String> pending = readPendingPrimaryRestores();
            List<String> restoredKeys = new ArrayList<>();
            if (pending.isEmpty()) {
                return restoredKeys;
            }

            if (!isNodeAvailable(BACKUP_PORT)) {
                return restoredKeys;
            }

            List<String> remaining = new ArrayList<>();

            for (String entry : pending) {
                String[] parts = entry.split("\t", 2);
                if (parts.length != 2) {
                    remaining.add(entry);
                    continue;
                }

                int nodeNumber;
                try {
                    nodeNumber = Integer.parseInt(parts[0]);
                } catch (NumberFormatException e) {
                    remaining.add(entry);
                    continue;
                }

                if (nodeNumber < 1 || nodeNumber > NODE_PORTS.length) {
                    remaining.add(entry);
                    continue;
                }

                String storageKey = parts[1];
                int originalPort = NODE_PORTS[nodeNumber - 1];

                if (!isNodeAvailable(originalPort)) {
                    remaining.add(entry);
                    continue;
                }

                Path tempFile = Files.createTempFile(TEMP_DIR, "primary-restore-", ".tmp");
                try {
                    String backupName = "node" + nodeNumber + "__" + storageKey;
                    boolean downloaded = downloadFromNode(BACKUP_PORT, backupName, tempFile);
                    if (!downloaded) {
                        remaining.add(entry);
                        continue;
                    }

                    boolean restored = uploadToNode(originalPort, storageKey, tempFile);
                    if (restored) {
                        restoredKeys.add(storageKey);
                        System.out.println("Primary restored on Node " + nodeNumber + ": " + storageKey);
                    } else {
                        remaining.add(entry);
                    }
                } finally {
                    Files.deleteIfExists(tempFile);
                }
            }

            Files.write(
                    PENDING_PRIMARY_FILE,
                    remaining,
                    StandardOpenOption.CREATE,
                    StandardOpenOption.TRUNCATE_EXISTING
            );

            return restoredKeys;
        }
    }

    public static QueuesSnapshot getQueuesSnapshot() throws IOException {
        List<QueueEntry> backups = parseQueueEntries(readPendingBackups());
        List<QueueEntry> primaryRestores = parseQueueEntries(readPendingPrimaryRestores());
        return new QueuesSnapshot(backups, primaryRestores);
    }

    private static List<QueueEntry> parseQueueEntries(List<String> lines) {
        List<QueueEntry> entries = new ArrayList<>();
        for (String line : lines) {
            if (line == null || line.isBlank()) {
                continue;
            }
            String[] parts = line.split("\t", 2);
            if (parts.length != 2) {
                continue;
            }
            int nodeNumber;
            try {
                nodeNumber = Integer.parseInt(parts[0].trim());
            } catch (NumberFormatException e) {
                continue;
            }
            if (nodeNumber < 1 || nodeNumber > NODE_PORTS.length) {
                continue;
            }
            String storageKey = parts[1];
            entries.add(new QueueEntry(nodeNumber, storageKey, extractOriginalFileName(storageKey)));
        }
        return entries;
    }

    public record QueueEntry(
            int node,
            String storageKey,
            String originalFilename) {}

    public record QueuesSnapshot(
            List<QueueEntry> pendingBackups,
            List<QueueEntry> pendingPrimaryRestores) {}

    public record UploadResult(
            String storageKey,
            String originalFilename,
            long fileSize,
            int originalNode,
            boolean originalSaved,
            boolean backupSaved,
            String backupStatus) {
        public boolean isSuccess() {
            return originalSaved || backupSaved;
        }
    }

    public record DownloadResult(
            boolean found,
            boolean available,
            String storageKey,
            String originalFilename,
            Path tempFile,
            int originalNode,
            int servedNode,
            String servedFrom) {}

    public record NodeStatusInfo(
            int node,
            String role,
            int port,
            boolean online) {}

    public record NodeFileEntry(
            String storageKey,
            String originalFilename,
            String backupKey,
            int originNode,
            String type) {}

    public record NodeInventory(
            int node,
            String role,
            int port,
            boolean online,
            List<NodeFileEntry> files) {}

    public record NodesInventory(
            List<NodeInventory> nodes,
            int originalFiles,
            int backupCopies,
            int totalStoredCopies,
            int pendingBackups) {}

    public record BackupRetryResult(
            int attempted,
            int completed,
            int remaining,
            boolean backupNodeOnline,
            List<String> completedStorageKeys,
            List<String> restoredPrimaryStorageKeys) {}
}
