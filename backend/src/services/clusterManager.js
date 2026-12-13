const { spawn } = require('child_process');
const net = require('net');
const path = require('path');
const env = require('../config/env');

const TARGETS = Object.freeze({
  node1: Object.freeze({
    id: 'node1',
    label: 'Node 1',
    role: 'primary',
    mainClass: 'com.dfs.storage.Node1Server',
    ports: Object.freeze([6001]),
    primaryPort: 6001,
  }),
  node2: Object.freeze({
    id: 'node2',
    label: 'Node 2',
    role: 'primary',
    mainClass: 'com.dfs.storage.Node2Server',
    ports: Object.freeze([6002]),
    primaryPort: 6002,
  }),
  node3: Object.freeze({
    id: 'node3',
    label: 'Node 3',
    role: 'primary',
    mainClass: 'com.dfs.storage.Node3Server',
    ports: Object.freeze([6003]),
    primaryPort: 6003,
  }),
  node4: Object.freeze({
    id: 'node4',
    label: 'Node 4',
    role: 'backup',
    mainClass: 'com.dfs.storage.Node4Server',
    ports: Object.freeze([6004]),
    primaryPort: 6004,
  }),
  coordinator: Object.freeze({
    id: 'coordinator',
    label: 'Coordinator',
    role: 'coordinator',
    mainClass: 'com.dfs.server.CoordinatorServer',
    ports: Object.freeze([6000, 6080]),
    primaryPort: 6080,
  }),
});

const NODE_IDS = Object.freeze(['node1', 'node2', 'node3', 'node4']);
const ALL_TARGET_IDS = Object.freeze(['node1', 'node2', 'node3', 'node4', 'coordinator']);

function createHttpError(message, statusCode) {
  const err = new Error(message);
  err.statusCode = statusCode;
  err.expose = true;
  return err;
}

function defaultIsPortOpen(port, host = '127.0.0.1', timeoutMs = 800) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host, port });
    const timer = setTimeout(() => {
      socket.destroy();
      resolve(false);
    }, timeoutMs);
    socket.once('connect', () => {
      clearTimeout(timer);
      socket.destroy();
      resolve(true);
    });
    socket.once('error', () => {
      clearTimeout(timer);
      socket.destroy();
      resolve(false);
    });
  });
}

function defaultPingStorageNode(port, host = '127.0.0.1', timeoutMs = 1500) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host, port });
    const timer = setTimeout(() => {
      socket.destroy();
      resolve(false);
    }, timeoutMs);

    const chunks = [];
    socket.once('connect', () => {
      const msg = Buffer.from('PING', 'utf8');
      const frame = Buffer.alloc(2 + msg.length);
      frame.writeUInt16BE(msg.length, 0);
      msg.copy(frame, 2);
      socket.write(frame);
    });
    socket.on('data', (chunk) => {
      chunks.push(chunk);
      const buf = Buffer.concat(chunks);
      if (buf.length >= 2) {
        const len = buf.readUInt16BE(0);
        if (buf.length >= 2 + len) {
          clearTimeout(timer);
          const reply = buf.subarray(2, 2 + len).toString('utf8');
          socket.end();
          resolve(reply === 'PONG');
        }
      }
    });
    socket.once('error', () => {
      clearTimeout(timer);
      socket.destroy();
      resolve(false);
    });
  });
}

async function defaultCheckCoordinatorHealth(timeoutMs = 1500) {
  try {
    const res = await fetch(`${env.dfsApiUrl}/api/nodes/status`, {
      method: 'GET',
      signal: AbortSignal.timeout(timeoutMs),
    });
    return res.ok;
  } catch {
    return false;
  }
}

function createClusterManager(overrides = {}) {
  const projectRoot = overrides.projectRoot || path.resolve(__dirname, '../../..');
  const classesDir = overrides.classesDir || path.join(projectRoot, 'target', 'classes');
  const javaBin = overrides.javaBin || env.javaBin;
  const spawnFn = overrides.spawnFn || spawn;
  const isPortOpenFn = overrides.isPortOpenFn || defaultIsPortOpen;
  const pingNodeFn = overrides.pingNodeFn || defaultPingStorageNode;
  const checkCoordinatorFn = overrides.checkCoordinatorFn || defaultCheckCoordinatorHealth;
  const startupTimeoutMs = overrides.startupTimeoutMs ?? 12000;
  const stopTimeoutMs = overrides.stopTimeoutMs ?? 8000;
  const pollIntervalMs = overrides.pollIntervalMs ?? 200;

  const stateMap = new Map();
  const locks = new Map();

  for (const id of ALL_TARGET_IDS) {
    stateMap.set(id, {
      child: null,
      pid: null,
      status: 'stopped',
      lastExitCode: null,
      lastError: null,
    });
  }

  function validateTarget(targetId, allowedSet = ALL_TARGET_IDS) {
    if (typeof targetId !== 'string' || !allowedSet.includes(targetId) || !Object.hasOwn(TARGETS, targetId)) {
      throw createHttpError(`Invalid cluster target "${String(targetId)}".`, 400);
    }
    return TARGETS[targetId];
  }

  function withTargetLock(targetId, fn) {
    const prev = locks.get(targetId) || Promise.resolve();
    const next = prev.then(fn, fn);
    const tail = next.catch(() => {});
    locks.set(targetId, tail);
    return next;
  }

  async function isHealthy(target) {
    if (target.id === 'coordinator') {
      return checkCoordinatorFn();
    }
    return pingNodeFn(target.primaryPort);
  }

  async function anyPortOpen(target) {
    const results = await Promise.all(target.ports.map((p) => isPortOpenFn(p)));
    return results.some(Boolean);
  }

  async function allPortsClosed(target) {
    const results = await Promise.all(target.ports.map((p) => isPortOpenFn(p)));
    return results.every((open) => !open);
  }

  function hasLiveChild(state) {
    return Boolean(
      state.child &&
      state.child.exitCode === null &&
      state.child.signalCode === null
    );
  }

  async function getTargetStatus(targetId) {
    const target = validateTarget(targetId);
    const state = stateMap.get(target.id);
    const [healthy, portOpen] = await Promise.all([isHealthy(target), anyPortOpen(target)]);
    const managed = hasLiveChild(state);

    let status;
    if (state.status === 'starting' || state.status === 'stopping') {
      status = state.status;
    } else if (managed) {
      status = healthy || portOpen ? 'running' : 'starting';
    } else if (healthy || portOpen) {
      status = 'running';
    } else {
      status = 'stopped';
    }

    return {
      id: target.id,
      label: target.label,
      role: target.role,
      ports: [...target.ports],
      status,
      healthy,
      managedByBackend: managed,
      pid: managed ? state.pid : null,
      lastExitCode: state.lastExitCode,
      lastError: state.lastError,
    };
  }

  async function getClusterStatus() {
    const items = await Promise.all(ALL_TARGET_IDS.map((id) => getTargetStatus(id)));
    return {
      targets: items,
    };
  }

  async function startTargetInternal(target) {
    const state = stateMap.get(target.id);

    if (hasLiveChild(state)) {
      throw createHttpError(`${target.label} is already running (PID ${state.pid}).`, 409);
    }

    const [healthy, portOpen] = await Promise.all([isHealthy(target), anyPortOpen(target)]);
    if (healthy || portOpen) {
      throw createHttpError(
        `${target.label} is already running externally on port(s) ${target.ports.join(', ')}.`,
        409
      );
    }

    state.status = 'starting';
    state.lastError = null;
    state.lastExitCode = null;

    let stderrTail = '';
    let child;
    try {
      child = spawnFn(javaBin, ['-cp', classesDir, target.mainClass], {
        cwd: projectRoot,
        shell: false,
        detached: true,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (err) {
      state.status = 'stopped';
      state.lastError = err.message;
      throw createHttpError(`Failed to spawn ${target.label}: ${err.message}`, 500);
    }

    if (typeof child.unref === 'function') {
      child.unref();
    }

    state.child = child;
    state.pid = child.pid ?? null;

    child.stderr?.on('data', (chunk) => {
      stderrTail = (stderrTail + chunk.toString('utf8')).slice(-1000);
    });

    let earlyExitMessage = null;
    child.once('error', (err) => {
      earlyExitMessage = err.message;
      state.lastError = err.message;
      state.child = null;
      state.pid = null;
      state.status = 'stopped';
    });

    child.once('exit', (code, signal) => {
      const wasStopping = state.status === 'stopping';
      state.lastExitCode = code;
      state.child = null;
      state.pid = null;
      state.status = 'stopped';
      if (!wasStopping) {
        const detail = stderrTail.trim() || `Exited with code ${code}${signal ? ` (signal ${signal})` : ''}`;
        earlyExitMessage = detail;
        state.lastError = detail;
      }
    });

    const deadline = Date.now() + startupTimeoutMs;
    while (Date.now() < deadline) {
      if (earlyExitMessage !== null) {
        throw createHttpError(`${target.label} failed to start: ${earlyExitMessage}`, 500);
      }
      if (await isHealthy(target)) {
        state.status = 'running';
        state.lastError = null;
        return {
          id: target.id,
          label: target.label,
          status: 'running',
          pid: state.pid,
          managedByBackend: true,
          healthy: true,
        };
      }
      await new Promise((r) => setTimeout(r, pollIntervalMs));
    }

    state.status = 'stopping';
    try {
      child.kill('SIGKILL');
    } catch {
      // ignore kill error on timeout cleanup
    }
    state.child = null;
    state.pid = null;
    state.status = 'stopped';
    state.lastError = `Startup timed out after ${startupTimeoutMs}ms`;
    throw createHttpError(`${target.label} startup timed out after ${startupTimeoutMs}ms.`, 503);
  }

  async function stopTargetInternal(target) {
    const state = stateMap.get(target.id);

    if (!hasLiveChild(state)) {
      const [healthy, portOpen] = await Promise.all([isHealthy(target), anyPortOpen(target)]);
      if (healthy || portOpen) {
        throw createHttpError(
          `${target.label} is running externally and is not managed by the backend. Stop it manually from its host terminal.`,
          409
        );
      }
      state.status = 'stopped';
      return {
        id: target.id,
        label: target.label,
        status: 'stopped',
        alreadyStopped: true,
      };
    }

    const child = state.child;
    const pid = state.pid;
    state.status = 'stopping';

    try {
      child.kill('SIGTERM');
    } catch {
      // fallback below
    }

    const forceTimer = setTimeout(() => {
      if (child.exitCode === null && child.signalCode === null) {
        try {
          child.kill('SIGKILL');
        } catch {
          // ignore
        }
      }
    }, Math.min(2000, Math.floor(stopTimeoutMs / 2)));

    try {
      const deadline = Date.now() + stopTimeoutMs;
      while (Date.now() < deadline) {
        const closed = await allPortsClosed(target);
        const exited = child.exitCode !== null || child.signalCode !== null || state.child === null;
        if (closed && exited) {
          state.child = null;
          state.pid = null;
          state.status = 'stopped';
          return {
            id: target.id,
            label: target.label,
            status: 'stopped',
            stoppedPid: pid,
            portsClosed: true,
          };
        }
        await new Promise((r) => setTimeout(r, pollIntervalMs));
      }
      throw createHttpError(`Timed out waiting for ${target.label} ports (${target.ports.join(', ')}) to close.`, 500);
    } finally {
      clearTimeout(forceTimer);
    }
  }

  async function startNode(nodeId) {
    const target = validateTarget(nodeId, NODE_IDS);
    return withTargetLock(target.id, () => startTargetInternal(target));
  }

  async function stopNode(nodeId) {
    const target = validateTarget(nodeId, NODE_IDS);
    return withTargetLock(target.id, () => stopTargetInternal(target));
  }

  async function restartNode(nodeId) {
    const target = validateTarget(nodeId, NODE_IDS);
    return withTargetLock(target.id, async () => {
      await stopTargetInternal(target);
      return startTargetInternal(target);
    });
  }

  async function startAllNodes() {
    const results = {};
    for (const id of NODE_IDS) {
      try {
        results[id] = await startNode(id);
      } catch (err) {
        results[id] = {
          id,
          error: err.message,
          statusCode: err.statusCode || 500,
        };
      }
    }
    return { results };
  }

  async function stopAllNodes() {
    const results = {};
    for (const id of NODE_IDS) {
      try {
        results[id] = await stopNode(id);
      } catch (err) {
        results[id] = {
          id,
          error: err.message,
          statusCode: err.statusCode || 500,
        };
      }
    }
    return { results };
  }

  async function restartCoordinator() {
    const target = TARGETS.coordinator;
    return withTargetLock(target.id, async () => {
      await stopTargetInternal(target);
      return startTargetInternal(target);
    });
  }

  return {
    TARGETS,
    NODE_IDS,
    ALL_TARGET_IDS,
    getClusterStatus,
    startNode,
    stopNode,
    restartNode,
    startAllNodes,
    stopAllNodes,
    restartCoordinator,
  };
}

const defaultManager = createClusterManager();

module.exports = {
  ...defaultManager,
  createClusterManager,
};
