package com.dfs.storage;

public class Node4Server {

    public static void main(String[] args) {
        StorageNodeServer.start(
                "Node 4 - BACKUP",
                6004,
                "storage/node4"
        );
    }
}