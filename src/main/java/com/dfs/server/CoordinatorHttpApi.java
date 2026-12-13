package com.dfs.server;

import com.dfs.server.CoordinatorServer.BackupRetryResult;
import com.dfs.server.CoordinatorServer.DownloadResult;
import com.dfs.server.CoordinatorServer.NodeFileEntry;
import com.dfs.server.CoordinatorServer.NodeInventory;
import com.dfs.server.CoordinatorServer.NodeStatusInfo;
import com.dfs.server.CoordinatorServer.NodesInventory;
import com.dfs.server.CoordinatorServer.QueueEntry;
import com.dfs.server.CoordinatorServer.QueuesSnapshot;
import com.dfs.server.CoordinatorServer.UploadResult;
import com.sun.net.httpserver.Headers;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.concurrent.Executors;

public class CoordinatorHttpApi {

    private static final int BUFFER_SIZE = 8192;

    public static HttpServer start(int port) throws IOException {
        HttpServer server = HttpServer.create(new InetSocketAddress(port), 0);
        server.setExecutor(Executors.newCachedThreadPool());

        server.createContext("/api/upload", CoordinatorHttpApi::handleUpload);
        server.createContext("/api/download/", CoordinatorHttpApi::handleDownload);
        server.createContext("/api/nodes/status", CoordinatorHttpApi::handleNodesStatus);
        server.createContext("/api/nodes/files", CoordinatorHttpApi::handleNodesFiles);
        server.createContext("/api/queues", CoordinatorHttpApi::handleQueues);
        server.createContext("/api/backups/retry", CoordinatorHttpApi::handleBackupsRetry);

        server.start();
        System.out.println("HTTP API started on port: " + port);
        return server;
    }

    private static void handleUpload(HttpExchange exchange) throws IOException {
        if (!"POST".equalsIgnoreCase(exchange.getRequestMethod())) {
            sendJsonError(exchange, 405, "Method not allowed. Use POST.");
            return;
        }

        Path tempFile = CoordinatorServer.createTempFile("http-upload-");
        try {
            Headers headers = exchange.getRequestHeaders();
            String contentType = headers.getFirst("Content-Type");
            String originalFilename = null;

            if (contentType != null && contentType.toLowerCase().contains("multipart/form-data")) {
                String boundary = extractBoundary(contentType);
                if (boundary == null || boundary.isBlank()) {
                    sendJsonError(exchange, 400, "Missing multipart boundary.");
                    return;
                }
                originalFilename = parseMultipartFile(exchange.getRequestBody(), boundary, tempFile);
                if (originalFilename == null) {
                    sendJsonError(exchange, 400, "No file part found in multipart request.");
                    return;
                }
            } else {
                originalFilename = headers.getFirst("X-Filename");
                if (originalFilename == null || originalFilename.isBlank()) {
                    originalFilename = extractQueryParam(exchange.getRequestURI().getRawQuery(), "filename");
                }
                if (originalFilename == null || originalFilename.isBlank()) {
                    sendJsonError(exchange, 400, "Missing filename. Provide multipart form-data or X-Filename header.");
                    return;
                }
                streamToFile(exchange.getRequestBody(), tempFile);
            }

            UploadResult result = CoordinatorServer.uploadFromTempFile(originalFilename, tempFile);

            String statusText = (result.originalSaved() && result.backupSaved())
                    ? "UPLOAD_SUCCESS"
                    : (result.isSuccess() ? "UPLOAD_PARTIAL_SUCCESS" : "UPLOAD_FAILED");

            StringBuilder json = new StringBuilder();
            json.append("{");
            json.append("\"status\":\"").append(escapeJson(statusText)).append("\",");
            json.append("\"storageKey\":\"").append(escapeJson(result.storageKey())).append("\",");
            json.append("\"originalFilename\":\"").append(escapeJson(result.originalFilename())).append("\",");
            json.append("\"fileSize\":").append(result.fileSize()).append(",");
            json.append("\"originalNode\":").append(result.originalNode()).append(",");
            json.append("\"originalSaved\":").append(result.originalSaved()).append(",");
            json.append("\"backupSaved\":").append(result.backupSaved()).append(",");
            json.append("\"backupStatus\":\"").append(escapeJson(result.backupStatus())).append("\"");
            json.append("}");

            int statusCode = result.isSuccess() ? 201 : 503;
            sendJson(exchange, statusCode, json.toString());

        } catch (IllegalArgumentException e) {
            sendJsonError(exchange, 400, e.getMessage());
        } catch (IOException e) {
            sendJsonError(exchange, 500, "Upload failed: " + e.getMessage());
        } finally {
            Files.deleteIfExists(tempFile);
        }
    }

    private static void handleDownload(HttpExchange exchange) throws IOException {
        if (!"GET".equalsIgnoreCase(exchange.getRequestMethod())) {
            sendJsonError(exchange, 405, "Method not allowed. Use GET.");
            return;
        }

        String path = exchange.getRequestURI().getRawPath();
        String prefix = "/api/download/";
        if (!path.startsWith(prefix) || path.length() <= prefix.length()) {
            sendJsonError(exchange, 400, "Missing storageKey in path.");
            return;
        }

        String rawKey = path.substring(prefix.length());
        String storageKey = URLDecoder.decode(rawKey, StandardCharsets.UTF_8);

        if (!CoordinatorServer.isValidFileName(storageKey)) {
            sendJsonError(exchange, 400, "Invalid storageKey.");
            return;
        }

        DownloadResult result = null;
        try {
            result = CoordinatorServer.downloadToTempFile(storageKey);

            if (!result.found()) {
                sendJsonError(exchange, 404, "File not found.");
                return;
            }

            if (!result.available() || result.tempFile() == null) {
                sendJsonError(exchange, 503, "File unavailable on both primary and backup nodes.");
                return;
            }

            long fileSize = Files.size(result.tempFile());
            String safeFilename = result.originalFilename().replace("\"", "_");

            Headers responseHeaders = exchange.getResponseHeaders();
            responseHeaders.set("Content-Type", "application/octet-stream");
            responseHeaders.set("Content-Disposition", "attachment; filename=\"" + safeFilename + "\"");
            responseHeaders.set("X-Storage-Key", result.storageKey());
            responseHeaders.set("X-Original-Filename", result.originalFilename());
            responseHeaders.set("X-Original-Node", String.valueOf(result.originalNode()));
            responseHeaders.set("X-Served-From", result.servedFrom());
            responseHeaders.set("X-Served-Node", String.valueOf(result.servedNode()));

            exchange.sendResponseHeaders(200, fileSize);
            try (InputStream fileIn = Files.newInputStream(result.tempFile());
                 OutputStream responseOut = exchange.getResponseBody()) {
                byte[] buffer = new byte[BUFFER_SIZE];
                int bytesRead;
                while ((bytesRead = fileIn.read(buffer)) != -1) {
                    responseOut.write(buffer, 0, bytesRead);
                }
            }
        } catch (IOException e) {
            sendJsonError(exchange, 500, "Download failed: " + e.getMessage());
        } finally {
            if (result != null && result.tempFile() != null) {
                Files.deleteIfExists(result.tempFile());
            }
        }
    }

    private static void handleNodesStatus(HttpExchange exchange) throws IOException {
        if (!"GET".equalsIgnoreCase(exchange.getRequestMethod())) {
            sendJsonError(exchange, 405, "Method not allowed. Use GET.");
            return;
        }

        List<NodeStatusInfo> statuses = CoordinatorServer.getNodesStatus();
        StringBuilder json = new StringBuilder();
        json.append("{");
        json.append("\"coordinator\":{\"tcpPort\":6000,\"httpPort\":")
            .append(CoordinatorServer.HTTP_PORT)
            .append(",\"online\":true},");
        json.append("\"nodes\":[");
        for (int i = 0; i < statuses.size(); i++) {
            NodeStatusInfo node = statuses.get(i);
            if (i > 0) {
                json.append(",");
            }
            json.append("{");
            json.append("\"node\":").append(node.node()).append(",");
            json.append("\"role\":\"").append(escapeJson(node.role())).append("\",");
            json.append("\"port\":").append(node.port()).append(",");
            json.append("\"online\":").append(node.online());
            json.append("}");
        }
        json.append("]}");

        sendJson(exchange, 200, json.toString());
    }

    private static void handleNodesFiles(HttpExchange exchange) throws IOException {
        if (!"GET".equalsIgnoreCase(exchange.getRequestMethod())) {
            sendJsonError(exchange, 405, "Method not allowed. Use GET.");
            return;
        }

        try {
            NodesInventory inventory = CoordinatorServer.getNodesInventory();
            StringBuilder json = new StringBuilder();
            json.append("{");
            json.append("\"nodes\":[");
            List<NodeInventory> nodes = inventory.nodes();
            for (int i = 0; i < nodes.size(); i++) {
                NodeInventory node = nodes.get(i);
                if (i > 0) {
                    json.append(",");
                }
                json.append("{");
                json.append("\"node\":").append(node.node()).append(",");
                json.append("\"role\":\"").append(escapeJson(node.role())).append("\",");
                json.append("\"port\":").append(node.port()).append(",");
                json.append("\"online\":").append(node.online()).append(",");
                json.append("\"fileCount\":").append(node.files().size()).append(",");
                json.append("\"files\":[");
                List<NodeFileEntry> files = node.files();
                for (int j = 0; j < files.size(); j++) {
                    NodeFileEntry file = files.get(j);
                    if (j > 0) {
                        json.append(",");
                    }
                    json.append("{");
                    json.append("\"storageKey\":\"").append(escapeJson(file.storageKey())).append("\",");
                    json.append("\"originalFilename\":\"").append(escapeJson(file.originalFilename())).append("\",");
                    if (file.backupKey() != null) {
                        json.append("\"backupKey\":\"").append(escapeJson(file.backupKey())).append("\",");
                    } else {
                        json.append("\"backupKey\":null,");
                    }
                    json.append("\"originNode\":").append(file.originNode()).append(",");
                    json.append("\"type\":\"").append(escapeJson(file.type())).append("\"");
                    json.append("}");
                }
                json.append("]}");
            }
            json.append("],");
            json.append("\"summary\":{");
            json.append("\"originalFiles\":").append(inventory.originalFiles()).append(",");
            json.append("\"backupCopies\":").append(inventory.backupCopies()).append(",");
            json.append("\"totalStoredCopies\":").append(inventory.totalStoredCopies()).append(",");
            json.append("\"pendingBackups\":").append(inventory.pendingBackups());
            json.append("}}");

            sendJson(exchange, 200, json.toString());
        } catch (IOException e) {
            sendJsonError(exchange, 500, "Could not list files: " + e.getMessage());
        }
    }

    private static void handleQueues(HttpExchange exchange) throws IOException {
        if (!"GET".equalsIgnoreCase(exchange.getRequestMethod())) {
            sendJsonError(exchange, 405, "Method not allowed. Use GET.");
            return;
        }

        try {
            QueuesSnapshot snapshot = CoordinatorServer.getQueuesSnapshot();
            StringBuilder json = new StringBuilder();
            json.append("{");
            json.append("\"pendingBackups\":");
            appendQueueEntriesArray(json, snapshot.pendingBackups());
            json.append(",\"pendingPrimaryRestores\":");
            appendQueueEntriesArray(json, snapshot.pendingPrimaryRestores());
            json.append("}");
            sendJson(exchange, 200, json.toString());
        } catch (IOException e) {
            sendJsonError(exchange, 500, "Could not inspect queues: " + e.getMessage());
        }
    }

    private static void appendQueueEntriesArray(StringBuilder sb, List<QueueEntry> entries) {
        sb.append("[");
        if (entries != null) {
            for (int i = 0; i < entries.size(); i++) {
                QueueEntry entry = entries.get(i);
                if (i > 0) {
                    sb.append(",");
                }
                sb.append("{");
                sb.append("\"node\":").append(entry.node()).append(",");
                sb.append("\"storageKey\":\"").append(escapeJson(entry.storageKey())).append("\",");
                sb.append("\"originalFilename\":\"").append(escapeJson(entry.originalFilename())).append("\"");
                sb.append("}");
            }
        }
        sb.append("]");
    }

    private static void handleBackupsRetry(HttpExchange exchange) throws IOException {
        if (!"POST".equalsIgnoreCase(exchange.getRequestMethod())) {
            sendJsonError(exchange, 405, "Method not allowed. Use POST.");
            return;
        }

        try {
            BackupRetryResult result = CoordinatorServer.retryPendingBackups();
            StringBuilder json = new StringBuilder();
            json.append("{");
            json.append("\"backupNodeOnline\":").append(result.backupNodeOnline()).append(",");
            json.append("\"attempted\":").append(result.attempted()).append(",");
            json.append("\"completed\":").append(result.completed()).append(",");
            json.append("\"remaining\":").append(result.remaining()).append(",");
            json.append("\"completedStorageKeys\":");
            appendJsonStringArray(json, result.completedStorageKeys());
            json.append(",\"restoredPrimaryStorageKeys\":");
            appendJsonStringArray(json, result.restoredPrimaryStorageKeys());
            json.append("}");

            int statusCode = (result.remaining() > 0 && !result.backupNodeOnline()) ? 503 : 200;
            sendJson(exchange, statusCode, json.toString());
        } catch (IOException e) {
            sendJsonError(exchange, 500, "Backup retry failed: " + e.getMessage());
        }
    }

    private static void streamToFile(InputStream in, Path dest) throws IOException {
        try (OutputStream out = Files.newOutputStream(dest)) {
            byte[] buffer = new byte[BUFFER_SIZE];
            int bytesRead;
            while ((bytesRead = in.read(buffer)) != -1) {
                out.write(buffer, 0, bytesRead);
            }
        }
    }

    private static String extractBoundary(String contentType) {
        for (String part : contentType.split(";")) {
            String trimmed = part.trim();
            if (trimmed.toLowerCase().startsWith("boundary=")) {
                String b = trimmed.substring("boundary=".length()).trim();
                if (b.startsWith("\"") && b.endsWith("\"") && b.length() >= 2) {
                    b = b.substring(1, b.length() - 1);
                }
                return b;
            }
        }
        return null;
    }

    private static String parseMultipartFile(
            InputStream input, String boundary, Path destination) throws IOException {

        byte[] firstBoundary = ("--" + boundary).getBytes(StandardCharsets.ISO_8859_1);
        byte[] nextDelimiter = ("\r\n--" + boundary).getBytes(StandardCharsets.ISO_8859_1);

        if (!skipToDelimiter(input, firstBoundary)) {
            throw new IllegalArgumentException("Invalid multipart stream: boundary not found.");
        }

        while (true) {
            int b1 = input.read();
            int b2 = input.read();
            if (b1 == -1 || b2 == -1) {
                return null;
            }
            // End of multipart body: "--"
            if (b1 == '-' && b2 == '-') {
                return null;
            }
            // Expect "\r\n" after boundary
            if (b1 != '\r' || b2 != '\n') {
                throw new IllegalArgumentException("Malformed multipart boundary line ending.");
            }

            String headersBlock = readPartHeaders(input);
            if (headersBlock == null) {
                return null;
            }

            String filename = extractFilenameFromDisposition(headersBlock);
            if (filename != null) {
                streamPartUntilDelimiter(input, nextDelimiter, destination);
                return filename;
            } else {
                streamPartUntilDelimiter(input, nextDelimiter, null);
            }
        }
    }

    private static boolean skipToDelimiter(InputStream input, byte[] delimiter) throws IOException {
        int matched = 0;
        int b;
        while ((b = input.read()) != -1) {
            if ((byte) b == delimiter[matched]) {
                matched++;
                if (matched == delimiter.length) {
                    return true;
                }
            } else {
                matched = ((byte) b == delimiter[0]) ? 1 : 0;
            }
        }
        return false;
    }

    private static String readPartHeaders(InputStream input) throws IOException {
        ByteArrayOutputStream headerBytes = new ByteArrayOutputStream();
        int prev3 = -1, prev2 = -1, prev1 = -1;
        int b;
        while ((b = input.read()) != -1) {
            headerBytes.write(b);
            if (prev3 == '\r' && prev2 == '\n' && prev1 == '\r' && b == '\n') {
                return headerBytes.toString(StandardCharsets.UTF_8);
            }
            if (headerBytes.size() > 16384) {
                throw new IllegalArgumentException("Multipart part headers too large.");
            }
            prev3 = prev2;
            prev2 = prev1;
            prev1 = b;
        }
        return null;
    }

    private static String extractFilenameFromDisposition(String headersBlock) {
        for (String line : headersBlock.split("\r\n")) {
            if (line.toLowerCase().startsWith("content-disposition:")) {
                for (String param : line.split(";")) {
                    String trimmed = param.trim();
                    if (trimmed.toLowerCase().startsWith("filename=")) {
                        String name = trimmed.substring("filename=".length()).trim();
                        if (name.startsWith("\"") && name.endsWith("\"") && name.length() >= 2) {
                            name = name.substring(1, name.length() - 1);
                        }
                        if (!name.isBlank()) {
                            int slash = Math.max(name.lastIndexOf('/'), name.lastIndexOf('\\'));
                            return slash >= 0 ? name.substring(slash + 1) : name;
                        }
                    }
                }
            }
        }
        return null;
    }

    private static void streamPartUntilDelimiter(
            InputStream input, byte[] delimiter, Path destination) throws IOException {

        try (OutputStream out = destination != null ? Files.newOutputStream(destination) : OutputStream.nullOutputStream()) {
            byte[] buf = new byte[BUFFER_SIZE + delimiter.length];
            int buffered = 0;

            while (true) {
                int read = input.read(buf, buffered, buf.length - buffered);
                if (read == -1) {
                    throw new IllegalArgumentException("Unexpected end of multipart stream.");
                }
                buffered += read;

                int idx = indexOf(buf, buffered, delimiter);
                if (idx >= 0) {
                    out.write(buf, 0, idx);
                    // Push-back is not needed; we only need to know if this was the final boundary.
                    // Since we stop after finding the first file part, we are done.
                    return;
                }

                int safeFlush = buffered - delimiter.length;
                if (safeFlush > 0) {
                    out.write(buf, 0, safeFlush);
                    System.arraycopy(buf, safeFlush, buf, 0, delimiter.length);
                    buffered = delimiter.length;
                }
            }
        }
    }

    private static int indexOf(byte[] haystack, int length, byte[] needle) {
        outer:
        for (int i = 0; i <= length - needle.length; i++) {
            for (int j = 0; j < needle.length; j++) {
                if (haystack[i + j] != needle[j]) {
                    continue outer;
                }
            }
            return i;
        }
        return -1;
    }

    private static String extractQueryParam(String rawQuery, String key) {
        if (rawQuery == null || rawQuery.isBlank()) {
            return null;
        }
        for (String pair : rawQuery.split("&")) {
            int eq = pair.indexOf('=');
            if (eq > 0) {
                String k = URLDecoder.decode(pair.substring(0, eq), StandardCharsets.UTF_8);
                if (k.equals(key)) {
                    return URLDecoder.decode(pair.substring(eq + 1), StandardCharsets.UTF_8);
                }
            }
        }
        return null;
    }

    private static void sendJson(HttpExchange exchange, int statusCode, String json) throws IOException {
        byte[] bytes = json.getBytes(StandardCharsets.UTF_8);
        exchange.getResponseHeaders().set("Content-Type", "application/json; charset=utf-8");
        exchange.sendResponseHeaders(statusCode, bytes.length);
        try (OutputStream out = exchange.getResponseBody()) {
            out.write(bytes);
        }
    }

    private static void sendJsonError(HttpExchange exchange, int statusCode, String message) throws IOException {
        String json = "{\"error\":\"" + escapeJson(message) + "\"}";
        sendJson(exchange, statusCode, json);
    }

    private static void appendJsonStringArray(StringBuilder sb, List<String> items) {
        sb.append("[");
        if (items != null) {
            for (int i = 0; i < items.size(); i++) {
                if (i > 0) {
                    sb.append(",");
                }
                sb.append("\"").append(escapeJson(items.get(i))).append("\"");
            }
        }
        sb.append("]");
    }

    private static String escapeJson(String value) {
        if (value == null) {
            return "";
        }
        StringBuilder sb = new StringBuilder(value.length());
        for (int i = 0; i < value.length(); i++) {
            char c = value.charAt(i);
            switch (c) {
                case '"' -> sb.append("\\\"");
                case '\\' -> sb.append("\\\\");
                case '\b' -> sb.append("\\b");
                case '\f' -> sb.append("\\f");
                case '\n' -> sb.append("\\n");
                case '\r' -> sb.append("\\r");
                case '\t' -> sb.append("\\t");
                default -> {
                    if (c < 0x20) {
                        sb.append(String.format("\\u%04x", (int) c));
                    } else {
                        sb.append(c);
                    }
                }
            }
        }
        return sb.toString();
    }
}
