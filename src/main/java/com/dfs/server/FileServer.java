
package com.dfs.server;

import java.io.*;
import java.net.*;
import java.nio.file.*;

public class FileServer {

    private static final int PORT = 5000;
    private static final Path STORAGE_DIR =
            Path.of("storage").toAbsolutePath().normalize();

    public static void main(String[] args) {

        try {
            Files.createDirectories(STORAGE_DIR);

            try (ServerSocket serverSocket = new ServerSocket(PORT)) {

                System.out.println("================================");
                System.out.println(" DISTRIBUTED FILE STORAGE SERVER");
                System.out.println("================================");
                System.out.println("Server started on port: " + PORT);
                System.out.println("Storage directory: " + STORAGE_DIR);
                System.out.println("Waiting for clients...");

                while (true) {

                    try (Socket client = serverSocket.accept();
                         DataInputStream input = new DataInputStream(
                                 client.getInputStream());
                         DataOutputStream output = new DataOutputStream(
                                 client.getOutputStream())) {

                        System.out.println("Client connected!");

                        String command = input.readUTF();

                        if (command.equals("UPLOAD")) {
                            receiveFile(input, output);
                        } else if (command.equals("LIST")) {
                            sendFileList(output);
                        } else {
                            output.writeUTF("Unknown command");
                        }
                    }
                }
            }

        } catch (IOException e) {
            System.out.println("Server error: " + e.getMessage());
        }
    }

    private static void receiveFile(
            DataInputStream input, DataOutputStream output)
            throws IOException {

        String fileName = input.readUTF();
        long fileSize = input.readLong();

        if (fileName.isBlank() || fileName.contains("/")
                || fileName.contains("\\") || fileSize < 0) {

            output.writeUTF("Invalid file information");
            return;
        }

        Path destination = STORAGE_DIR.resolve(fileName).normalize();

        if (!destination.getParent().equals(STORAGE_DIR)) {
            output.writeUTF("Invalid file path");
            return;
        }

        try (FileOutputStream fileOutput =
                     new FileOutputStream(destination.toFile())) {

            byte[] buffer = new byte[4096];
            long remaining = fileSize;

            while (remaining > 0) {

                int bytesToRead = (int) Math.min(
                        buffer.length, remaining);

                int bytesRead = input.read(buffer, 0, bytesToRead);

                if (bytesRead == -1) {
                    throw new IOException("File transfer interrupted");
                }

                fileOutput.write(buffer, 0, bytesRead);
                remaining -= bytesRead;
            }
        }

        System.out.println("File received: " + fileName);
        output.writeUTF("UPLOAD_SUCCESS");
    }

    private static void sendFileList(DataOutputStream output)
            throws IOException {

        File[] files = STORAGE_DIR.toFile().listFiles(File::isFile);

        if (files == null) {
            output.writeInt(0);
            return;
        }

        output.writeInt(files.length);

        for (File file : files) {
            output.writeUTF(file.getName());
        }

        System.out.println("File list sent to client.");
    }
}
