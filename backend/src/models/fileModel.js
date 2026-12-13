const { query } = require('../config/db');

async function createFile({
  teacherId,
  storageKey,
  originalFilename,
  fileSize,
  mimeType,
  sharingCode,
  primaryNode,
  backupStatus,
}) {
  const result = await query(
    `INSERT INTO files (
       teacher_id, storage_key, original_filename, file_size,
       mime_type, sharing_code, primary_node, backup_status
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     RETURNING id, teacher_id, storage_key, original_filename, file_size,
               mime_type, sharing_code, primary_node, backup_status, created_at`,
    [
      teacherId,
      storageKey,
      originalFilename,
      fileSize,
      mimeType,
      sharingCode,
      primaryNode,
      backupStatus,
    ]
  );
  return result.rows[0];
}

async function findByTeacherId(teacherId) {
  const result = await query(
    `SELECT f.id, f.original_filename, f.file_size, f.mime_type,
            f.sharing_code, f.primary_node, f.backup_status, f.created_at,
            COUNT(dl.id)::int AS download_count
     FROM files f
     LEFT JOIN download_logs dl ON dl.file_id = f.id
     WHERE f.teacher_id = $1
     GROUP BY f.id
     ORDER BY f.created_at DESC`,
    [teacherId]
  );
  return result.rows;
}

async function findBySharingCode(sharingCode) {
  const result = await query(
    `SELECT f.id, f.teacher_id, f.storage_key, f.original_filename, f.file_size,
            f.mime_type, f.sharing_code, f.primary_node, f.backup_status, f.created_at,
            u.full_name AS teacher_name
     FROM files f
     JOIN users u ON u.id = f.teacher_id
     WHERE f.sharing_code = $1`,
    [sharingCode]
  );
  return result.rows[0] || null;
}

async function findByIdAndOwner(fileId, ownerId) {
  const result = await query(
    `SELECT id, teacher_id, storage_key, original_filename, file_size,
            mime_type, sharing_code, primary_node, backup_status, created_at
     FROM files
     WHERE id = $1 AND teacher_id = $2`,
    [fileId, ownerId]
  );
  return result.rows[0] || null;
}

async function sharingCodeExists(sharingCode) {
  const result = await query(
    'SELECT 1 FROM files WHERE sharing_code = $1 LIMIT 1',
    [sharingCode]
  );
  return result.rowCount > 0;
}

async function markBackupsCompleted(storageKeys) {
  if (!Array.isArray(storageKeys) || storageKeys.length === 0) {
    return 0;
  }
  const result = await query(
    `UPDATE files
     SET backup_status = 'completed'
     WHERE storage_key = ANY($1::varchar[])
       AND backup_status <> 'completed'`,
    [storageKeys]
  );
  return result.rowCount;
}

async function markPrimaryRestoredCompleted(storageKeys) {
  if (!Array.isArray(storageKeys) || storageKeys.length === 0) {
    return 0;
  }
  const result = await query(
    `UPDATE files
     SET backup_status = 'completed'
     WHERE storage_key = ANY($1::varchar[])
       AND backup_status = 'backup_only'`,
    [storageKeys]
  );
  return result.rowCount;
}

module.exports = {
  createFile,
  findByTeacherId,
  findByIdAndOwner,
  findBySharingCode,
  sharingCodeExists,
  markBackupsCompleted,
  markPrimaryRestoredCompleted,
};
