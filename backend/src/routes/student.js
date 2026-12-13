const express = require('express');
const studentController = require('../controllers/studentController');
const { authenticate, authorize } = require('../middleware/auth');
const { uploadSingleDocument } = require('../middleware/upload');

const router = express.Router();

router.use(authenticate, authorize('student'));

router.post('/files/lookup', studentController.lookupFile);
router.get('/files/:sharingCode/download', studentController.downloadFile);
router.get('/download-history', studentController.getDownloadHistory);

router.get('/my-files', studentController.listMyStoredFiles);
router.post('/my-files', uploadSingleDocument, studentController.uploadMyStoredFile);
router.get('/my-files/:fileId/download', studentController.downloadMyStoredFile);

module.exports = router;
