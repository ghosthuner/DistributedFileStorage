const fs = require('fs/promises');
const dfsClient = require('./dfsClient');
const fileModel = require('../models/fileModel');
const { generateSharingCode } = require('../utils/sharingCode');

async function generateUniqueSharingCode() {
  for (let attempt = 0; attempt < 10; attempt++) {
    const code = generateSharingCode();
    const exists = await fileModel.sharingCodeExists(code);
    if (!exists) {
      return code;
    }
  }
  const err = new Error('Unable to generate a unique sharing code.');
  err.statusCode = 500;
  throw err;
}

async function uploadDocumentForOwner(ownerId, uploadedFile) {
  try {
    const dfsResult = await dfsClient.uploadFile(uploadedFile.path, uploadedFile.originalname);
    const sharingCode = await generateUniqueSharingCode();

    const saved = await fileModel.createFile({
      teacherId: ownerId,
      storageKey: dfsResult.storageKey,
      originalFilename: dfsResult.originalFilename || uploadedFile.originalname,
      fileSize: Number.isFinite(dfsResult.fileSize) ? dfsResult.fileSize : uploadedFile.size,
      mimeType: uploadedFile.mimetype || 'application/octet-stream',
      sharingCode,
      primaryNode: dfsResult.originalNode,
      backupStatus: dfsResult.backupStatus,
    });

    return {
      file: {
        id: saved.id,
        teacher_id: saved.teacher_id,
        original_filename: saved.original_filename,
        file_size: saved.file_size,
        mime_type: saved.mime_type,
        sharing_code: saved.sharing_code,
        primary_node: saved.primary_node,
        backup_status: saved.backup_status,
        created_at: saved.created_at,
      },
      sharingCode: saved.sharing_code,
      dfs: {
        status: dfsResult.status,
        originalNode: dfsResult.originalNode,
        originalSaved: dfsResult.originalSaved,
        backupSaved: dfsResult.backupSaved,
        backupStatus: dfsResult.backupStatus,
      },
    };
  } finally {
    await fs.unlink(uploadedFile.path).catch(() => {});
  }
}

module.exports = {
  uploadDocumentForOwner,
};
