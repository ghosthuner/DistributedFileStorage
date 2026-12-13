
package com.dfs.storage;

import java.io.*;
import java.net.*;
import java.nio.file.*;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class StorageNodeServer {

    public static void start(
            String nodeName, int port, String folder) {

        Path storageDir = Path.of(folder)
                .toAbsolutePath().normalize();
        ExecutorService executor = Executors.newCachedThreadPool();

        try {
            Files.createDirectories(storageDir);

            try (ServerSocket serverSocket = new ServerSocket(port)) {

                System.out.println("==============================");
                System.out.println(nodeName + " STORAGE SERVER");
                System.out.println("==============================");
                System.out.println("Port: " + port);
                System.out.println("Storage: " + storageDir);
                System.out.println("Waiting for requests...");

                while (true) {

                    Socket client = serverSocket.accept();
                    executor.submit(() -> handleClient(client, nodeName, storageDir));
                }
            }

        } catch (IOException e) {

            System.out.println(
                    nodeName + " error: " + e.getMessage());
        } finally {
            executor.shutdown();
        }
    }

    private static void handleClient(
            Socket client, String nodeName, Path storageDir) {

        try (Socket socket = client;
             DataInputStream input = new DataInputStream(
                     socket.getInputStream());
             DataOutputStream output = new DataOutputStream(
                     socket.getOutputStream())) {

            String command = input.readUTF();

            switch (command) {

                case "PING":
                    output.writeUTF("PONG");
                    break;

                case "UPLOAD":
                    receiveFile(input, output, storageDir);
                    break;

                case "LIST":
                    sendFileList(output, storageDir);
                    break;

                case "DOWNLOAD":
                    sendFile(input, output, storageDir);
                    break;

                default:
                    output.writeUTF("Unknown command");
            }

            output.flush();

        } catch (IOException e) {
            System.out.println(
                    nodeName + " client error: " + e.getMessage());
        }
    }

    private static void receiveFile(
            DataInputStream input,
            DataOutputStream output,
            Path storageDir) throws IOException {

        String fileName = input.readUTF();
        long fileSize = input.readLong();

        if (!isValidFileName(fileName) || fileSize < 0) {
            output.writeUTF("Invalid file information");
            return;
        }

        Path destination = storageDir.resolve(fileName).normalize();

        if (!destination.getParent().equals(storageDir)) {
            output.writeUTF("Invalid file path");
            return;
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
                    throw new IOException("Transfer interrupted");
                }

                fileOutput.write(buffer, 0, bytesRead);
                remaining -= bytesRead;
            }
        }

        System.out.println("File received: " + fileName);
        output.writeUTF("UPLOAD_SUCCESS");
    }

    private static void sendFileList(
            DataOutputStream output,
            Path storageDir) throws IOException {

        File[] files = storageDir.toFile().listFiles(File::isFile);

        if (files == null) {
            output.writeInt(0);
            return;
        }

        output.writeInt(files.length);

        for (File file : files) {
            output.writeUTF(file.getName());
        }
    }

    private static void sendFile(
            DataInputStream input,
            DataOutputStream output,
            Path storageDir) throws IOException {

        String fileName = input.readUTF();

        if (!isValidFileName(fileName)) {
            output.writeLong(-1);
            return;
        }

        Path filePath = storageDir.resolve(fileName).normalize();

        if (!filePath.getParent().equals(storageDir)
                || !Files.isRegularFile(filePath)) {

            output.writeLong(-1);
            return;
        }

        long fileSize = Files.size(filePath);

        output.writeLong(fileSize);

        try (FileInputStream fileInput =
                     new FileInputStream(filePath.toFile())) {

            byte[] buffer = new byte[4096];
            int bytesRead;

            while ((bytesRead = fileInput.read(buffer)) != -1) {
                output.write(buffer, 0, bytesRead);
            }
        }

        System.out.println("File sent: " + fileName);
    }

    private static boolean isValidFileName(String fileName) {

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
}
