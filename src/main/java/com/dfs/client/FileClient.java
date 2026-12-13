
package com.dfs.client;

import java.io.*;
import java.net.Socket;
import javax.swing.*;

public class FileClient {

    private static final String SERVER_HOST = "localhost";
    private static final int SERVER_PORT = 6000;

    private static final JFrame owner = new JFrame();

    public static void main(String[] args) {

        owner.setAlwaysOnTop(true);

        String[] options = {
            "Upload File",
            "Download File",
            "List Files",
            "Exit"
        };

        while (true) {

            JOptionPane pane = new JOptionPane(
                    "Distributed File Storage System",
                    JOptionPane.INFORMATION_MESSAGE,
                    JOptionPane.DEFAULT_OPTION,
                    null,
                    options,
                    options[0]
            );

            JDialog dialog = pane.createDialog(
                    owner, "Main Menu");

            dialog.setAlwaysOnTop(true);
            dialog.setVisible(true);
            dialog.dispose();

            Object choice = pane.getValue();

            if ("Upload File".equals(choice)) {
                uploadFile();

            } else if ("Download File".equals(choice)) {
                downloadFile();

            } else if ("List Files".equals(choice)) {
                listFiles();

            } else {
                break;
            }
        }

        owner.dispose();
    }

    private static void uploadFile() {

        JFileChooser fileChooser = new JFileChooser();
        fileChooser.setDialogTitle("Select a File to Upload");

        int result = fileChooser.showOpenDialog(owner);

        if (result != JFileChooser.APPROVE_OPTION) {
            return;
        }

        File file = fileChooser.getSelectedFile();

        try (Socket socket = new Socket(
                    SERVER_HOST, SERVER_PORT);
             DataOutputStream output = new DataOutputStream(
                    socket.getOutputStream());
             DataInputStream input = new DataInputStream(
                    socket.getInputStream());
             FileInputStream fileInput = new FileInputStream(file)) {

            output.writeUTF("UPLOAD");
            output.writeUTF(file.getName());
            output.writeLong(file.length());

            byte[] buffer = new byte[4096];
            int bytesRead;

            while ((bytesRead = fileInput.read(buffer)) != -1) {
                output.write(buffer, 0, bytesRead);
            }

            output.flush();

            String response = input.readUTF();

            if (response.equals("UPLOAD_SUCCESS")) {

                showMessage(
                        "File uploaded successfully!",
                        "Upload Successful",
                        JOptionPane.INFORMATION_MESSAGE
                );

            } else if (response.equals("UPLOAD_PARTIAL_SUCCESS")) {

                showMessage(
                        "Only one copy was saved. "
                        + "Please check the server windows.",
                        "Partial Upload",
                        JOptionPane.WARNING_MESSAGE
                );

            } else {

                showMessage(
                        "Upload failed: " + response,
                        "Upload Failed",
                        JOptionPane.ERROR_MESSAGE
                );
            }

        } catch (IOException e) {

            showMessage(
                    "Upload failed: " + e.getMessage(),
                    "Connection Error",
                    JOptionPane.ERROR_MESSAGE
            );
        }
    }

    private static void downloadFile() {

        String fileName = JOptionPane.showInputDialog(
                owner,
                "Enter the exact filename you want to download:",
                "Download File",
                JOptionPane.QUESTION_MESSAGE
        );

        if (fileName == null || fileName.isBlank()) {
            return;
        }

        JFileChooser fileChooser = new JFileChooser();
        fileChooser.setDialogTitle("Choose Where to Save the File");
        fileChooser.setSelectedFile(new File(fileName));

        int result = fileChooser.showSaveDialog(owner);

        if (result != JFileChooser.APPROVE_OPTION) {
            return;
        }

        File destination = fileChooser.getSelectedFile();

        if (destination.exists()) {

            int confirm = JOptionPane.showConfirmDialog(
                    owner,
                    "This file already exists. Replace it?",
                    "Confirm Replacement",
                    JOptionPane.YES_NO_OPTION
            );

            if (confirm != JOptionPane.YES_OPTION) {
                return;
            }
        }

        try (Socket socket = new Socket(
                    SERVER_HOST, SERVER_PORT);
             DataOutputStream output = new DataOutputStream(
                    socket.getOutputStream());
             DataInputStream input = new DataInputStream(
                    socket.getInputStream())) {

            output.writeUTF("DOWNLOAD");
            output.writeUTF(fileName);
            output.flush();

            String response = input.readUTF();

            // More than one original node has this filename.
            if (response.equals("MULTIPLE")) {

                int count = input.readInt();

                String[] choices = new String[count];

                int[] nodeNumbers = new int[count];

                for (int i = 0; i < count; i++) {

                    nodeNumbers[i] = input.readInt();

                    choices[i] = "Node " + nodeNumbers[i];
                }

                String selected = (String) JOptionPane.showInputDialog(
                        owner,
                        "This filename exists on multiple nodes.\n"
                        + "Which file do you want?",
                        "Select Storage Node",
                        JOptionPane.QUESTION_MESSAGE,
                        null,
                        choices,
                        choices[0]
                );

                if (selected == null) {

                    output.writeInt(-1);
                    output.flush();

                    input.readUTF();

                    return;
                }

                int selectedNode = Integer.parseInt(
                        selected.replace("Node ", ""));

                output.writeInt(selectedNode);
                output.flush();

                response = input.readUTF();
            }

            if (response.equals("NOT_FOUND")) {

                showMessage(
                        "The requested file could not be found.",
                        "File Not Found",
                        JOptionPane.WARNING_MESSAGE
                );

                return;
            }

            if (response.equals("DOWNLOAD_CANCELLED")) {
                return;
            }

            if (!response.equals("DOWNLOAD_SUCCESS")) {

                showMessage(
                        "Download failed: " + response,
                        "Download Failed",
                        JOptionPane.ERROR_MESSAGE
                );

                return;
            }

            long fileSize = input.readLong();

            try (FileOutputStream fileOutput =
                         new FileOutputStream(destination)) {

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
                                "Download was interrupted.");
                    }

                    fileOutput.write(buffer, 0, bytesRead);
                    remaining -= bytesRead;
                }
            }

            showMessage(
                    "File downloaded successfully!\n\n"
                    + "Saved to:\n" + destination.getAbsolutePath(),
                    "Download Successful",
                    JOptionPane.INFORMATION_MESSAGE
            );

        } catch (IOException e) {

            showMessage(
                    "Download failed: " + e.getMessage(),
                    "Connection Error",
                    JOptionPane.ERROR_MESSAGE
            );
        }
    }

    private static void listFiles() {

        try (Socket socket = new Socket(
                    SERVER_HOST, SERVER_PORT);
             DataOutputStream output = new DataOutputStream(
                    socket.getOutputStream());
             DataInputStream input = new DataInputStream(
                    socket.getInputStream())) {

            output.writeUTF("LIST");
            output.flush();

            int totalCopies = input.readInt();
            String fileList = input.readUTF();

            showMessage(
                    "Total stored copies: " + totalCopies
                    + "\n\n" + fileList,
                    "Files Across Storage Nodes",
                    JOptionPane.INFORMATION_MESSAGE
            );

        } catch (IOException e) {

            showMessage(
                    "Could not retrieve files: " + e.getMessage(),
                    "Connection Error",
                    JOptionPane.ERROR_MESSAGE
            );
        }
    }

    private static void showMessage(
            String message,
            String title,
            int messageType) {

        JOptionPane pane = new JOptionPane(
                message, messageType);

        JDialog dialog = pane.createDialog(owner, title);

        dialog.setAlwaysOnTop(true);
        dialog.setVisible(true);
        dialog.dispose();
    }
}
