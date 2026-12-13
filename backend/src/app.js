const express = require('express');
const cors = require('cors');
const env = require('./config/env');
const { query } = require('./config/db');
const authRoutes = require('./routes/auth');
const teacherRoutes = require('./routes/teacher');
const studentRoutes = require('./routes/student');
const adminRoutes = require('./routes/admin');
const errorHandler = require('./middleware/errorHandler');

const app = express();

app.use(
  cors({
    origin: env.corsOrigin,
    exposedHeaders: [
      'X-Served-From',
      'X-Served-Node',
      'X-Original-Node',
      'Content-Disposition',
    ],
  })
);
app.use(express.json());

app.get('/api/health', async (_req, res, next) => {
  try {
    await query('SELECT 1');
    return res.status(200).json({ status: 'ok', database: 'connected' });
  } catch (err) {
    return next(err);
  }
});

app.use('/api/auth', authRoutes);
app.use('/api/teacher', teacherRoutes);
app.use('/api/student', studentRoutes);
app.use('/api/admin', adminRoutes);

app.use((_req, res) => {
  return res.status(404).json({ error: 'Endpoint not found.' });
});

app.use(errorHandler);

module.exports = app;
