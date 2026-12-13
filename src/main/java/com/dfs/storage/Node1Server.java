
package com.dfs.storage;

public class Node1Server {

    public static void main(String[] args) {
        StorageNodeServer.start(
                "Node 1",
                6001,
                "storage/node1"
        );
    }
}
