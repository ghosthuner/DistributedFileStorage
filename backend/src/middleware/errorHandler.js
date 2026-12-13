const multer = require('multer');

function errorHandler(err, _req, res, _next) {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({ error: 'File exceeds maximum allowed size of 50 MB.' });
    }
    return res.status(400).json({ error: `Upload error: ${err.message}` });
  }

  const statusCode = err.statusCode || 500;
  const message = statusCode >= 500 && !err.expose
    ? (err.publicMessage || 'Internal server error.')
    : err.message;

  if (statusCode >= 500) {
    console.error('[Server Error]', err.message);
  }

  return res.status(statusCode).json({ error: message });
}

module.exports = errorHandler;
