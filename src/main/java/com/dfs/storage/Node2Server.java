
package com.dfs.storage;

public class Node2Server {

    public static void main(String[] args) {
        StorageNodeServer.start(
                "Node 2",
                6002,
                "storage/node2"
        );
    }
}
