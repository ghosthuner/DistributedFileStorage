const express = require('express');
const teacherController = require('../controllers/teacherController');
const studentController = require('../controllers/studentController');
const { authenticate, authorize } = require('../middleware/auth');
const { uploadSingleDocument } = require('../middleware/upload');

const router = express.Router();

router.use(authenticate, authorize('teacher'));

router.get('/files', teacherController.listMyFiles);
router.post('/files', uploadSingleDocument, teacherController.uploadFile);

router.post('/files/lookup', studentController.lookupFile);
router.get('/files/:sharingCode/download', studentController.downloadFile);
router.get('/download-history', studentController.getDownloadHistory);

module.exports = router;
