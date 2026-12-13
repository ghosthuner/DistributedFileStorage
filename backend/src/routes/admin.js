const express = require('express');
const adminController = require('../controllers/adminController');
const { authenticate, authorize } = require('../middleware/auth');

const router = express.Router();

router.use(authenticate, authorize('admin'));

router.get('/nodes/status', adminController.getNodesStatus);
router.get('/nodes/files', adminController.getNodesFiles);
router.post('/backups/retry', adminController.retryBackups);
router.get('/statistics', adminController.getStatistics);
router.get('/queues', adminController.getQueues);

router.get('/cluster/status', adminController.getClusterStatus);
router.post('/cluster/nodes/start-all', adminController.startAllNodes);
router.post('/cluster/nodes/stop-all', adminController.stopAllNodes);
router.post('/cluster/nodes/:nodeId/start', adminController.startNode);
router.post('/cluster/nodes/:nodeId/stop', adminController.stopNode);
router.post('/cluster/nodes/:nodeId/restart', adminController.restartNode);
router.post('/cluster/coordinator/restart', adminController.restartCoordinator);

module.exports = router;
