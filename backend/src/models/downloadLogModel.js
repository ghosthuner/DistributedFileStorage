const { query } = require('../config/db');

async function createDownloadLog({ fileId, studentId, servedFrom, servedNode }) {
  const result = await query(
    `INSERT INTO download_logs (file_id, student_id, served_from, served_node)
     VALUES ($1, $2, $3, $4)
     RETURNING id, file_id, student_id, served_from, served_node, downloaded_at`,
    [fileId, studentId, servedFrom, servedNode]
  );
  return result.rows[0];
}

async function findByStudentId(studentId) {
  const result = await query(
    `SELECT dl.id, dl.served_from, dl.served_node, dl.downloaded_at,
            f.original_filename, f.file_size, f.mime_type, f.sharing_code,
            u.full_name AS teacher_name
     FROM download_logs dl
     JOIN files f ON f.id = dl.file_id
     JOIN users u ON u.id = f.teacher_id
     WHERE dl.student_id = $1
     ORDER BY dl.downloaded_at DESC`,
    [studentId]
  );
  return result.rows;
}

module.exports = {
  createDownloadLog,
  findByStudentId,
};
