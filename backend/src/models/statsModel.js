const { query } = require('../config/db');

async function getDatabaseStats() {
  const [userCounts, fileCount, downloadCounts, recentDownloads] = await Promise.all([
    query(`SELECT role, COUNT(*)::int AS count FROM users GROUP BY role`),
    query(`SELECT COUNT(*)::int AS total_files FROM files`),
    query(`
      SELECT
        COUNT(*)::int AS total_downloads,
        COUNT(*) FILTER (WHERE served_from = 'original')::int AS original_downloads,
        COUNT(*) FILTER (WHERE served_from = 'backup')::int AS backup_downloads
      FROM download_logs
    `),
    query(`
      SELECT dl.id, dl.served_from, dl.served_node, dl.downloaded_at,
             f.original_filename, f.sharing_code,
             s.full_name AS student_name, s.email AS student_email
      FROM download_logs dl
      JOIN files f ON f.id = dl.file_id
      JOIN users s ON s.id = dl.student_id
      ORDER BY dl.downloaded_at DESC
      LIMIT 20
    `),
  ]);

  const roleMap = { teacher: 0, student: 0, admin: 0 };
  for (const row of userCounts.rows) {
    roleMap[row.role] = row.count;
  }

  return {
    totalTeachers: roleMap.teacher,
    totalStudents: roleMap.student,
    totalAdmins: roleMap.admin,
    totalUploadedFiles: fileCount.rows[0]?.total_files || 0,
    totalDownloads: downloadCounts.rows[0]?.total_downloads || 0,
    originalDownloads: downloadCounts.rows[0]?.original_downloads || 0,
    backupDownloads: downloadCounts.rows[0]?.backup_downloads || 0,
    recentDownloads: recentDownloads.rows,
  };
}

module.exports = {
  getDatabaseStats,
};
