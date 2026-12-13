const { pipeline } = require('stream/promises');
const dfsClient = require('../services/dfsClient');
const fileModel = require('../models/fileModel');
const downloadLogModel = require('../models/downloadLogModel');
const { uploadDocumentForOwner } = require('../services/fileUploadService');

function normalizeCode(rawCode) {
  if (typeof rawCode !== 'string') {
    return '';
  }
  return rawCode.trim().toUpperCase();
}

async function lookupFile(req, res, next) {
  try {
    const sharingCode = normalizeCode(req.body?.sharingCode);
    if (!sharingCode) {
      return res.status(400).json({ error: 'Sharing code is required.' });
    }

    const file = await fileModel.findBySharingCode(sharingCode);
    if (!file) {
      return res.status(404).json({ error: 'No file found for that sharing code.' });
    }

    return res.status(200).json({
      file: {
        id: file.id,
        originalFilename: file.original_filename,
        fileSize: Number(file.file_size),
        mimeType: file.mime_type,
        sharingCode: file.sharing_code,
        teacherName: file.teacher_name,
        createdAt: file.created_at,
      },
    });
  } catch (err) {
    return next(err);
  }
}

async function downloadFile(req, res, next) {
  try {
    const sharingCode = normalizeCode(req.params.sharingCode);
    if (!sharingCode) {
      return res.status(400).json({ error: 'Sharing code is required.' });
    }

    const file = await fileModel.findBySharingCode(sharingCode);
    if (!file) {
      return res.status(404).json({ error: 'Invalid sharing code. File not found.' });
    }

    const dfsResult = await dfsClient.downloadFile(file.storage_key);
    if (!dfsResult.found) {
      return res.status(404).json({ error: 'File metadata exists, but file was not found in DFS storage.' });
    }

    const safeName = file.original_filename.replace(/"/g, '_');
    res.setHeader('Content-Type', file.mime_type || 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
    res.setHeader('X-Served-From', dfsResult.servedFrom);
    res.setHeader('X-Served-Node', String(dfsResult.servedNode));
    if (dfsResult.originalNode !== null) {
      res.setHeader('X-Original-Node', String(dfsResult.originalNode));
    }

    try {
      await pipeline(dfsResult.stream, res, { end: false });
    } catch (streamErr) {
      dfsResult.cleanup?.();
      if (!res.headersSent) {
        return next(streamErr);
      }
      if (!res.destroyed) {
        res.destroy(streamErr);
      }
      return undefined;
    }

    try {
      await downloadLogModel.createDownloadLog({
        fileId: file.id,
        studentId: req.user.id,
        servedFrom: dfsResult.servedFrom,
        servedNode: dfsResult.servedNode,
      });
    } catch (logErr) {
      console.error('[Download Log Error]', logErr.message);
    } finally {
      if (!res.writableEnded) {
        res.end();
      }
    }
  } catch (err) {
    if (!res.headersSent) {
      return next(err);
    }
    return undefined;
  }
}

async function getDownloadHistory(req, res, next) {
  try {
    const history = await downloadLogModel.findByStudentId(req.user.id);
    return res.status(200).json({ history });
  } catch (err) {
    return next(err);
  }
}

async function listMyStoredFiles(req, res, next) {
  try {
    const files = await fileModel.findByTeacherId(req.user.id);
    return res.status(200).json({ files });
  } catch (err) {
    return next(err);
  }
}

async function uploadMyStoredFile(req, res, next) {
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

async function downloadMyStoredFile(req, res, next) {
  try {
    const fileId = Number(req.params.fileId);
    if (!Number.isInteger(fileId) || fileId <= 0) {
      return res.status(400).json({ error: 'Invalid file identifier.' });
    }

    const file = await fileModel.findByIdAndOwner(fileId, req.user.id);
    if (!file) {
      return res.status(404).json({ error: 'Stored file not found.' });
    }

    const dfsResult = await dfsClient.downloadFile(file.storage_key);
    if (!dfsResult.found) {
      return res.status(404).json({ error: 'File metadata exists, but file was not found in DFS storage.' });
    }

    const safeName = file.original_filename.replace(/"/g, '_');
    res.setHeader('Content-Type', file.mime_type || 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
    res.setHeader('X-Served-From', dfsResult.servedFrom);
    res.setHeader('X-Served-Node', String(dfsResult.servedNode));
    if (dfsResult.originalNode !== null) {
      res.setHeader('X-Original-Node', String(dfsResult.originalNode));
    }

    try {
      await pipeline(dfsResult.stream, res);
    } catch (streamErr) {
      dfsResult.cleanup?.();
      if (!res.headersSent) {
        return next(streamErr);
      }
      if (!res.destroyed) {
        res.destroy(streamErr);
      }
    }
    return undefined;
  } catch (err) {
    if (!res.headersSent) {
      return next(err);
    }
    return undefined;
  }
}

module.exports = {
  lookupFile,
  downloadFile,
  getDownloadHistory,
  listMyStoredFiles,
  uploadMyStoredFile,
  downloadMyStoredFile,
};
