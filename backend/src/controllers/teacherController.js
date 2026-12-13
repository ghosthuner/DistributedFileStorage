const fileModel = require('../models/fileModel');
const { uploadDocumentForOwner } = require('../services/fileUploadService');

async function listMyFiles(req, res, next) {
  try {
    const files = await fileModel.findByTeacherId(req.user.id);
    return res.status(200).json({ files });
  } catch (err) {
    return next(err);
  }
}

async function uploadFile(req, res, next) {
  if (!req.file) {
    return res.status(400).json({ error: 'No file uploaded. Provide a document in the "file" field.' });
  }

  try {
    const result = await uploadDocumentForOwner(req.user.id, req.file);
    return res.status(201).json(result);
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  listMyFiles,
  uploadFile,
};
