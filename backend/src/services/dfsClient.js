const fs = require('fs');
const path = require('path');
const { Readable } = require('stream');
const env = require('../config/env');

function createDfsError(message, statusCode = 502) {
  const err = new Error(message);
  err.statusCode = statusCode;
  err.expose = true;
  return err;
}

async function fetchDfs(endpoint, options = {}, timeoutMs = env.dfsTimeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort(new Error(`Request timed out after ${timeoutMs}ms`));
  }, timeoutMs);

  try {
    const response = await fetch(`${env.dfsApiUrl}${endpoint}`, {
      ...options,
      signal: controller.signal,
    });
    return { response, controller, clearTimer: () => clearTimeout(timer) };
  } catch (err) {
    clearTimeout(timer);
    if (err.name === 'AbortError' || err.name === 'TimeoutError') {
      throw createDfsError(`Java DFS request timed out after ${timeoutMs}ms.`, 503);
    }
    throw createDfsError(`Java DFS Coordinator is unreachable: ${err.message}`, 503);
  }
}

async function uploadFile(filePath, originalFilename) {
  const safeName = path.basename(originalFilename || 'file');
  const stream = fs.createReadStream(filePath);

  const { response, clearTimer } = await fetchDfs(
    '/api/upload',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/octet-stream',
        'X-Filename': safeName,
      },
      body: stream,
      duplex: 'half',
    },
    env.dfsTransferTimeoutMs
  );

  let payload = null;
  try {
    payload = await response.json().catch(() => null);
  } finally {
    clearTimer();
    stream.destroy();
  }

  if (!response.ok || !payload || payload.status === 'UPLOAD_FAILED') {
    const reason = payload?.error || `HTTP ${response.status}`;
    throw createDfsError(`DFS upload failed: ${reason}`, response.status >= 500 ? 503 : 502);
  }

  return payload;
}

async function downloadFile(storageKey) {
  const { response, controller, clearTimer } = await fetchDfs(
    `/api/download/${encodeURIComponent(storageKey)}`,
    { method: 'GET' },
    env.dfsTransferTimeoutMs
  );

  if (response.status === 404) {
    clearTimer();
    await response.body?.cancel().catch(() => {});
    return { found: false };
  }

  if (!response.ok) {
    let payload = null;
    try {
      payload = await response.json().catch(() => null);
    } finally {
      clearTimer();
    }
    throw createDfsError(
      payload?.error || `DFS download failed with HTTP ${response.status}`,
      response.status === 503 ? 503 : 502
    );
  }

  const servedFrom = response.headers.get('x-served-from');
  const servedNodeRaw = response.headers.get('x-served-node');
  const originalNodeRaw = response.headers.get('x-original-node');

  const servedNode = Number(servedNodeRaw);
  const originalNode = Number(originalNodeRaw);

  if (
    (servedFrom !== 'original' && servedFrom !== 'backup') ||
    !Number.isInteger(servedNode) ||
    servedNode < 1 ||
    servedNode > 4
  ) {
    clearTimer();
    await response.body?.cancel().catch(() => {});
    throw createDfsError('Java DFS returned invalid download source headers.', 502);
  }

  const nodeStream = Readable.fromWeb(response.body);
  const cleanup = () => {
    clearTimer();
  };
  nodeStream.once('end', cleanup);
  nodeStream.once('close', cleanup);
  nodeStream.once('error', () => {
    clearTimer();
    controller.abort();
  });

  return {
    found: true,
    stream: nodeStream,
    cleanup: () => {
      clearTimer();
      nodeStream.destroy();
      controller.abort();
    },
    contentLength: response.headers.get('content-length'),
    servedFrom,
    servedNode,
    originalNode: Number.isInteger(originalNode) ? originalNode : null,
  };
}

async function getNodesStatus() {
  const { response, clearTimer } = await fetchDfs('/api/nodes/status', { method: 'GET' });
  try {
    const payload = await response.json().catch(() => null);
    if (!response.ok || !payload) {
      throw createDfsError('Failed to fetch node status from Java DFS.', 502);
    }
    return payload;
  } finally {
    clearTimer();
  }
}

async function getNodesFiles() {
  const { response, clearTimer } = await fetchDfs('/api/nodes/files', { method: 'GET' });
  try {
    const payload = await response.json().catch(() => null);
    if (!response.ok || !payload) {
      throw createDfsError('Failed to fetch node file inventory from Java DFS.', 502);
    }
    return payload;
  } finally {
    clearTimer();
  }
}

async function retryBackups() {
  const { response, clearTimer } = await fetchDfs(
    '/api/backups/retry',
    { method: 'POST' },
    env.dfsTransferTimeoutMs
  );
  try {
    const payload = await response.json().catch(() => null);
    if (!payload) {
      throw createDfsError('Failed to trigger backup retry on Java DFS.', 502);
    }
    return { statusCode: response.status, data: payload };
  } finally {
    clearTimer();
  }
}

async function getQueues() {
  const { response, clearTimer } = await fetchDfs('/api/queues', { method: 'GET' });
  try {
    const payload = await response.json().catch(() => null);
    if (!response.ok || !payload) {
      throw createDfsError('Failed to fetch queues from Java DFS.', 502);
    }
    return payload;
  } finally {
    clearTimer();
  }
}

module.exports = {
  uploadFile,
  downloadFile,
  getNodesStatus,
  getNodesFiles,
  getQueues,
  retryBackups,
};
