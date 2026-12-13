const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');

const UPLOAD_TMP_DIR = path.resolve(__dirname, '../../uploads-tmp');
fs.mkdirSync(UPLOAD_TMP_DIR, { recursive: true });

const MAX_FILE_SIZE_BYTES = 50 * 1024 * 1024; // 50 MB

const ALLOWED_EXTENSIONS = new Set([
  '.pdf', '.doc', '.docx', '.ppt', '.pptx',
  '.xls', '.xlsx', '.txt', '.md', '.csv',
  '.zip', '.png', '.jpg', '.jpeg',
]);

const EXECUTABLE_MAGICS = [
  Buffer.from([0x4d, 0x5a]), // MZ (PE/EXE/DLL)
  Buffer.from([0x7f, 0x45, 0x4c, 0x46]), // ELF
  Buffer.from([0xca, 0xfe, 0xba, 0xbe]), // Mach-O / Java class
  Buffer.from([0xfe, 0xed, 0xfa, 0xce]), // Mach-O 32
  Buffer.from([0xfe, 0xed, 0xfa, 0xcf]), // Mach-O 64
  Buffer.from([0xcf, 0xfa, 0xed, 0xfe]), // Mach-O 64 reverse
];

function startsWithBytes(buf, bytes) {
  if (buf.length < bytes.length) {
    return false;
  }
  for (let i = 0; i < bytes.length; i++) {
    if (buf[i] !== bytes[i]) {
      return false;
    }
  }
  return true;
}

function isZipSignature(buf) {
  return (
    startsWithBytes(buf, [0x50, 0x4b, 0x03, 0x04]) ||
    startsWithBytes(buf, [0x50, 0x4b, 0x05, 0x06]) ||
    startsWithBytes(buf, [0x50, 0x4b, 0x07, 0x08])
  );
}

function isOle2Signature(buf) {
  return startsWithBytes(buf, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
}

function hasExecutableSignature(buf) {
  return EXECUTABLE_MAGICS.some((magic) => startsWithBytes(buf, magic));
}

function isPlainTextBuffer(buf) {
  if (hasExecutableSignature(buf)) {
    return false;
  }
  return !buf.includes(0x00);
}

function matchesExpectedSignature(ext, buf) {
  if (hasExecutableSignature(buf)) {
    return false;
  }

  switch (ext) {
    case '.pdf':
      return startsWithBytes(buf, [0x25, 0x50, 0x44, 0x46, 0x2d]); // %PDF-
    case '.png':
      return startsWithBytes(buf, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    case '.jpg':
    case '.jpeg':
      return startsWithBytes(buf, [0xff, 0xd8, 0xff]);
    case '.zip':
    case '.docx':
    case '.pptx':
    case '.xlsx':
      return isZipSignature(buf);
    case '.doc':
    case '.ppt':
    case '.xls':
      return isOle2Signature(buf);
    case '.txt':
    case '.md':
    case '.csv':
      return isPlainTextBuffer(buf);
    default:
      return false;
  }
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, UPLOAD_TMP_DIR);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    cb(null, `${crypto.randomUUID()}${ext}`);
  },
});

function fileFilter(_req, file, cb) {
  const ext = path.extname(file.originalname || '').toLowerCase();
  if (!ALLOWED_EXTENSIONS.has(ext)) {
    const err = new Error(
      `Unsupported file type (${ext || 'none'}). Allowed: ${Array.from(ALLOWED_EXTENSIONS).join(', ')}`
    );
    err.statusCode = 400;
    return cb(err);
  }
  return cb(null, true);
}

const multerUpload = multer({
  storage,
  limits: { fileSize: MAX_FILE_SIZE_BYTES },
  fileFilter,
}).single('file');

async function validateFileSignature(filePath, originalFilename) {
  const ext = path.extname(originalFilename || '').toLowerCase();
  const handle = await fsp.open(filePath, 'r');
  try {
    const buf = Buffer.alloc(4096);
    const { bytesRead } = await handle.read(buf, 0, buf.length, 0);
    const sample = buf.subarray(0, bytesRead);

    if (bytesRead === 0) {
      const err = new Error('Uploaded file is empty.');
      err.statusCode = 400;
      throw err;
    }

    if (!matchesExpectedSignature(ext, sample)) {
      const err = new Error(
        `File content does not match the claimed ${ext} file format.`
      );
      err.statusCode = 400;
      throw err;
    }
  } finally {
    await handle.close();
  }
}

function uploadSingleDocument(req, res, next) {
  multerUpload(req, res, async (err) => {
    if (err) {
      return next(err);
    }
    if (!req.file) {
      return next();
    }

    try {
      await validateFileSignature(req.file.path, req.file.originalname);
      return next();
    } catch (sigErr) {
      await fsp.unlink(req.file.path).catch(() => {});
      return next(sigErr);
    }
  });
}

module.exports = {
  uploadSingleDocument,
  validateFileSignature,
};
