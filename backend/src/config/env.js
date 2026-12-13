const path = require('path');
const dotenv = require('dotenv');

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const requiredVars = ['DATABASE_URL', 'JWT_SECRET'];
for (const key of requiredVars) {
  if (!process.env[key] || process.env[key].trim() === '') {
    throw new Error(`Missing required environment variable: ${key}`);
  }
}

module.exports = {
  port: Number(process.env.PORT) || 4000,
  databaseUrl: process.env.DATABASE_URL,
  jwtSecret: process.env.JWT_SECRET,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '8h',
  dfsApiUrl: (process.env.DFS_API_URL || 'http://localhost:6080').replace(/\/+$/, ''),
  dfsTimeoutMs: Number(process.env.DFS_TIMEOUT_MS) || 15000,
  dfsTransferTimeoutMs: Number(process.env.DFS_TRANSFER_TIMEOUT_MS) || 60000,
  javaBin: process.env.JAVA_BIN || 'C:\\Program Files\\Apache NetBeans\\jdk\\bin\\java.exe',
  corsOrigin: process.env.CORS_ORIGIN || true,
  adminEmail: process.env.ADMIN_EMAIL || 'admin@academicdfs.local',
  adminPassword: process.env.ADMIN_PASSWORD || '',
  adminFullName: process.env.ADMIN_FULL_NAME || 'System Administrator',
};
