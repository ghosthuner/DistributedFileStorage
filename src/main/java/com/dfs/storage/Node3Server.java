
package com.dfs.storage;

public class Node3Server {

    public static void main(String[] args) {
        StorageNodeServer.start(
                "Node 3",
                6003,
                "storage/node3"
        );
    }
}
