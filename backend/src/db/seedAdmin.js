const bcrypt = require('bcrypt');
const { pool, query } = require('../config/db');
const env = require('../config/env');

async function seedAdmin() {
  try {
    if (!env.adminPassword) {
      throw new Error('ADMIN_PASSWORD must be set in .env to seed the administrator.');
    }

    const email = env.adminEmail.trim().toLowerCase();
    const existing = await query(
      'SELECT id, email, role FROM users WHERE email = $1',
      [email]
    );

    if (existing.rowCount > 0) {
      console.log(`Admin account already exists for ${email}.`);
      return;
    }

    const passwordHash = await bcrypt.hash(env.adminPassword, 12);
    const result = await query(
      `INSERT INTO users (full_name, email, password_hash, role)
       VALUES ($1, $2, $3, 'admin')
       RETURNING id, full_name, email, role, created_at`,
      [env.adminFullName.trim(), email, passwordHash]
    );

    console.log('Seeded admin account:', {
      id: result.rows[0].id,
      email: result.rows[0].email,
      role: result.rows[0].role,
    });
  } finally {
    await pool.end();
  }
}

seedAdmin().catch((err) => {
  console.error('Admin seed failed:', err.message);
  process.exit(1);
});
