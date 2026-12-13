const dfsClient = require('../services/dfsClient');
const clusterManager = require('../services/clusterManager');
const statsModel = require('../models/statsModel');
const fileModel = require('../models/fileModel');

async function getNodesStatus(_req, res, next) {
  try {
    const status = await dfsClient.getNodesStatus();
    return res.status(200).json(status);
  } catch (err) {
    return next(err);
  }
}

async function getNodesFiles(_req, res, next) {
  try {
    const inventory = await dfsClient.getNodesFiles();
    const backupNode = inventory.nodes?.find((n) => n.role === 'backup' && n.online);
    if (backupNode) {
      const backupSet = new Set(backupNode.files.map((f) => `${f.originNode}::${f.storageKey}`));
      const bothPresentKeys = [];
      for (const node of inventory.nodes) {
        if (node.role === 'primary' && node.online) {
          for (const f of node.files) {
            if (backupSet.has(`${node.node}::${f.storageKey}`)) {
              bothPresentKeys.push(f.storageKey);
            }
          }
        }
      }
      await fileModel.markPrimaryRestoredCompleted(bothPresentKeys);
    }
    return res.status(200).json(inventory);
  } catch (err) {
    return next(err);
  }
}

async function retryBackups(_req, res, next) {
  try {
    const result = await dfsClient.retryBackups();
    const completedKeys = Array.isArray(result.data?.completedStorageKeys)
      ? result.data.completedStorageKeys
      : [];
    const restoredPrimaryKeys = Array.isArray(result.data?.restoredPrimaryStorageKeys)
      ? result.data.restoredPrimaryStorageKeys
      : [];

    if (completedKeys.length > 0) {
      await fileModel.markBackupsCompleted(completedKeys);
    }
    if (restoredPrimaryKeys.length > 0) {
      await fileModel.markPrimaryRestoredCompleted(restoredPrimaryKeys);
    }

    return res.status(result.statusCode).json({
      backupNodeOnline: result.data.backupNodeOnline,
      attempted: result.data.attempted,
      completed: result.data.completed,
      remaining: result.data.remaining,
    });
  } catch (err) {
    return next(err);
  }
}

async function getStatistics(_req, res, next) {
  try {
    const dbStats = await statsModel.getDatabaseStats();
    let dfsInventory = null;
    let dfsOnline = true;

    try {
      dfsInventory = await dfsClient.getNodesFiles();
    } catch (_err) {
      dfsOnline = false;
    }

    const nodeDistribution = dfsInventory
      ? dfsInventory.nodes
          .filter((n) => n.role === 'primary')
          .map((n) => ({
            node: n.node,
            port: n.port,
            online: n.online,
            fileCount: n.fileCount,
          }))
      : null;

    return res.status(200).json({
      database: dbStats,
      dfs: dfsInventory
        ? {
            online: dfsOnline,
            nodeDistribution,
            summary: dfsInventory.summary,
          }
        : {
            online: false,
            nodeDistribution: null,
            summary: null,
          },
    });
  } catch (err) {
    return next(err);
  }
}

async function getQueues(_req, res, next) {
  try {
    const queues = await dfsClient.getQueues();
    return res.status(200).json(queues);
  } catch (err) {
    return next(err);
  }
}

async function getClusterStatus(_req, res, next) {
  try {
    const status = await clusterManager.getClusterStatus();
    return res.status(200).json(status);
  } catch (err) {
    return next(err);
  }
}

async function startNode(req, res, next) {
  try {
    const result = await clusterManager.startNode(req.params.nodeId);
    return res.status(200).json(result);
  } catch (err) {
    return next(err);
  }
}

async function stopNode(req, res, next) {
  try {
    const result = await clusterManager.stopNode(req.params.nodeId);
    return res.status(200).json(result);
  } catch (err) {
    return next(err);
  }
}

async function restartNode(req, res, next) {
  try {
    const result = await clusterManager.restartNode(req.params.nodeId);
    return res.status(200).json(result);
  } catch (err) {
    return next(err);
  }
}

async function startAllNodes(_req, res, next) {
  try {
    const result = await clusterManager.startAllNodes();
    return res.status(200).json(result);
  } catch (err) {
    return next(err);
  }
}

async function stopAllNodes(_req, res, next) {
  try {
    const result = await clusterManager.stopAllNodes();
    return res.status(200).json(result);
  } catch (err) {
    return next(err);
  }
}

async function restartCoordinator(_req, res, next) {
  try {
    const result = await clusterManager.restartCoordinator();
    return res.status(200).json(result);
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  getNodesStatus,
  getNodesFiles,
  retryBackups,
  getStatistics,
  getQueues,
  getClusterStatus,
  startNode,
  stopNode,
  restartNode,
  startAllNodes,
  stopAllNodes,
  restartCoordinator,
};
