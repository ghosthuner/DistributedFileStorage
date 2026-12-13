const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');

const { validateFileSignature } = require('../src/middleware/upload');

test('validateFileSignature accepts valid PDF and DOCX magic bytes', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'dfs-sig-'));
  try {
    const pdfPath = path.join(dir, 'sample.pdf');
    await fs.writeFile(pdfPath, Buffer.from('%PDF-1.4\n%Valid PDF\n'));
    await validateFileSignature(pdfPath, 'sample.pdf');

    const docxPath = path.join(dir, 'sample.docx');
    await fs.writeFile(docxPath, Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from('docx')]));
    await validateFileSignature(docxPath, 'sample.docx');
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('validateFileSignature rejects mismatched extension/content and executables', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'dfs-sig-bad-'));
  try {
    const exeAsPdf = path.join(dir, 'fake.pdf');
    await fs.writeFile(exeAsPdf, Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00]));
    await assert.rejects(
      () => validateFileSignature(exeAsPdf, 'fake.pdf'),
      (err) => err.statusCode === 400
    );

    const textAsDocx = path.join(dir, 'fake.docx');
    await fs.writeFile(textAsDocx, Buffer.from('plain text masquerading as docx'));
    await assert.rejects(
      () => validateFileSignature(textAsDocx, 'fake.docx'),
      (err) => err.statusCode === 400
    );

    const exeAsTxt = path.join(dir, 'script.txt');
    await fs.writeFile(exeAsTxt, Buffer.from([0x4d, 0x5a, 0x00, 0x01]));
    await assert.rejects(
      () => validateFileSignature(exeAsTxt, 'script.txt'),
      (err) => err.statusCode === 400
    );
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('dfsClient returns 503 timeout error when Java DFS hangs', async () => {
  const hangingServer = http.createServer((_req, _res) => {
    // Intentionally never respond to simulate a hung DFS server
  });

  await new Promise((resolve) => hangingServer.listen(0, '127.0.0.1', resolve));
  const { port } = hangingServer.address();

  const prevUrl = process.env.DFS_API_URL;
  const prevTimeout = process.env.DFS_TIMEOUT_MS;
  process.env.DFS_API_URL = `http://127.0.0.1:${port}`;
  process.env.DFS_TIMEOUT_MS = '250';
  process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgresql://placeholder';
  process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret';

  // Reload env and dfsClient with test timeout
  delete require.cache[require.resolve('../src/config/env')];
  delete require.cache[require.resolve('../src/services/dfsClient')];
  const dfsClient = require('../src/services/dfsClient');

  try {
    await assert.rejects(
      () => dfsClient.getNodesStatus(),
      (err) => err.statusCode === 503 && /timed out/i.test(err.message)
    );
  } finally {
    if (prevUrl === undefined) delete process.env.DFS_API_URL;
    else process.env.DFS_API_URL = prevUrl;
    if (prevTimeout === undefined) delete process.env.DFS_TIMEOUT_MS;
    else process.env.DFS_TIMEOUT_MS = prevTimeout;
    hangingServer.closeAllConnections?.();
    await new Promise((resolve) => hangingServer.close(resolve));
  }
});

test('studentController.downloadFile terminates HTTP response when downloadLog INSERT fails', async () => {
  const { Readable } = require('node:stream');
  const fileModel = require('../src/models/fileModel');
  const downloadLogModel = require('../src/models/downloadLogModel');
  const dfsClient = require('../src/services/dfsClient');
  const studentController = require('../src/controllers/studentController');

  const origFindByCode = fileModel.findBySharingCode;
  const origDfsDownload = dfsClient.downloadFile;
  const origCreateLog = downloadLogModel.createDownloadLog;

  fileModel.findBySharingCode = async () => ({
    id: 99,
    storage_key: 'uuid__doc.pdf',
    original_filename: 'doc.pdf',
    mime_type: 'application/pdf',
  });
  dfsClient.downloadFile = async () => ({
    found: true,
    stream: Readable.from([Buffer.from('%PDF-1.4\nTest')]),
    contentLength: '13',
    servedFrom: 'original',
    servedNode: 1,
    originalNode: 1,
    cleanup: () => {},
  });
  downloadLogModel.createDownloadLog = async () => {
    throw new Error('Simulated DB write failure');
  };

  try {
    const server = http.createServer((req, res) => {
      req.params = { sharingCode: 'DFS-TEST-0001' };
      req.user = { id: 1 };
      studentController.downloadFile(req, res, (err) => {
        if (err && !res.headersSent) {
          res.statusCode = 500;
          res.end(err.message);
        }
      });
    });

    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();

    try {
      const res = await fetch(`http://127.0.0.1:${port}/download`, {
        signal: AbortSignal.timeout(3000),
      });
      assert.equal(res.status, 200);
      const body = await res.text();
      assert.equal(body, '%PDF-1.4\nTest');
    } finally {
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(resolve));
    }
  } finally {
    fileModel.findBySharingCode = origFindByCode;
    dfsClient.downloadFile = origDfsDownload;
    downloadLogModel.createDownloadLog = origCreateLog;
  }
});
