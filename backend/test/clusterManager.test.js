const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const http = require('node:http');
const jwt = require('jsonwebtoken');

process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgresql://placeholder';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'cluster-unit-test-secret';

const env = require('../src/config/env');
const app = require('../src/app');
const { createClusterManager } = require('../src/services/clusterManager');

function makeToken(role) {
  return jwt.sign(
    { sub: 1, email: `${role}@test.local`, fullName: role, role },
    env.jwtSecret,
    { expiresIn: '1h' }
  );
}

function makeFakeChild(pid = 12345, { autoExitCode = null, onKill } = {}) {
  const child = new EventEmitter();
  child.pid = pid;
  child.exitCode = null;
  child.signalCode = null;
  child.killed = false;
  child.unrefCalled = false;
  child.stderr = new EventEmitter();
  child.unref = () => {
    child.unrefCalled = true;
  };
  child.kill = (sig) => {
    child.killed = true;
    if (onKill) {
      onKill(sig, child);
    } else {
      child.exitCode = 0;
      setImmediate(() => child.emit('exit', 0, sig));
    }
  };
  if (autoExitCode !== null) {
    setImmediate(() => {
      child.stderr.emit('data', Buffer.from('Simulated startup error'));
      child.exitCode = autoExitCode;
      child.emit('exit', autoExitCode, null);
    });
  }
  return child;
}

test('Admin cluster & queue routes enforce 401 and 403', async () => {
  const server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  try {
    const routes = [
      ['GET', '/api/admin/cluster/status'],
      ['POST', '/api/admin/cluster/nodes/node1/start'],
      ['POST', '/api/admin/cluster/nodes/node1/stop'],
      ['POST', '/api/admin/cluster/nodes/node1/restart'],
      ['POST', '/api/admin/cluster/nodes/start-all'],
      ['POST', '/api/admin/cluster/nodes/stop-all'],
      ['POST', '/api/admin/cluster/coordinator/restart'],
      ['GET', '/api/admin/queues'],
    ];

    const teacherToken = makeToken('teacher');
    const studentToken = makeToken('student');

    for (const [method, route] of routes) {
      const unauth = await fetch(`${base}${route}`, { method });
      assert.equal(unauth.status, 401, `Expected 401 for ${method} ${route}`);

      const asTeacher = await fetch(`${base}${route}`, {
        method,
        headers: { Authorization: `Bearer ${teacherToken}` },
      });
      assert.equal(asTeacher.status, 403, `Expected 403 for teacher ${method} ${route}`);

      const asStudent = await fetch(`${base}${route}`, {
        method,
        headers: { Authorization: `Bearer ${studentToken}` },
      });
      assert.equal(asStudent.status, 403, `Expected 403 for student ${method} ${route}`);
    }
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test('clusterManager rejects invalid node IDs and prevents duplicate starts & external kills', async () => {
  const openPorts = new Set([6002]); // node2 is running externally
  let spawnCount = 0;

  const cm = createClusterManager({
    isPortOpenFn: async (port) => openPorts.has(port),
    pingNodeFn: async (port) => openPorts.has(port),
    checkCoordinatorFn: async () => openPorts.has(6080),
    spawnFn: (_bin, _args, opts) => {
      spawnCount++;
      assert.equal(opts.shell, false);
      assert.equal(opts.detached, true);
      const c = makeFakeChild(1000 + spawnCount, {
        onKill: (_sig, child) => {
          openPorts.delete(6001);
          child.exitCode = 0;
          setImmediate(() => child.emit('exit', 0, null));
        },
      });
      openPorts.add(6001);
      return c;
    },
    pollIntervalMs: 10,
    startupTimeoutMs: 500,
    stopTimeoutMs: 500,
  });

  // Invalid node IDs
  await assert.rejects(() => cm.startNode('node5'), (e) => e.statusCode === 400);
  await assert.rejects(() => cm.stopNode('coordinator'), (e) => e.statusCode === 400);
  await assert.rejects(() => cm.restartNode('node1;whoami'), (e) => e.statusCode === 400);

  // External process cannot be started again or stopped
  await assert.rejects(() => cm.startNode('node2'), (e) => e.statusCode === 409);
  assert.equal(spawnCount, 0);
  await assert.rejects(() => cm.stopNode('node2'), (e) => e.statusCode === 409);
  assert.equal(openPorts.has(6002), true);

  // Managed start, duplicate start prevention, restart, and stop
  const started = await cm.startNode('node1');
  assert.equal(started.pid, 1001);
  assert.equal(started.managedByBackend, true);
  await assert.rejects(() => cm.startNode('node1'), (e) => e.statusCode === 409);

  const restarted = await cm.restartNode('node1');
  assert.equal(restarted.pid, 1002);

  const stopped = await cm.stopNode('node1');
  assert.equal(stopped.portsClosed, true);
});

test('clusterManager handles start-all, stop-all, coordinator restart, failed startup, timeout, and concurrent ops', async () => {
  const openPorts = new Set();
  const portByClass = {
    'com.dfs.storage.Node1Server': [6001],
    'com.dfs.storage.Node2Server': [6002],
    'com.dfs.storage.Node3Server': [6003],
    'com.dfs.storage.Node4Server': [6004],
    'com.dfs.server.CoordinatorServer': [6000, 6080],
  };

  let failNextClass = null;
  let hangNextClass = null;
  let pidCounter = 2000;

  const cm = createClusterManager({
    isPortOpenFn: async (port) => openPorts.has(port),
    pingNodeFn: async (port) => openPorts.has(port),
    checkCoordinatorFn: async () => openPorts.has(6080),
    spawnFn: (_bin, args) => {
      const mainClass = args[2];
      const ports = portByClass[mainClass];
      if (failNextClass === mainClass) {
        failNextClass = null;
        return makeFakeChild(++pidCounter, { autoExitCode: 1 });
      }
      if (hangNextClass === mainClass) {
        hangNextClass = null;
        return makeFakeChild(++pidCounter); // never opens port -> timeout
      }
      for (const p of ports) openPorts.add(p);
      return makeFakeChild(++pidCounter, {
        onKill: (_sig, child) => {
          for (const p of ports) openPorts.delete(p);
          child.exitCode = 0;
          setImmediate(() => child.emit('exit', 0, null));
        },
      });
    },
    pollIntervalMs: 10,
    startupTimeoutMs: 120,
    stopTimeoutMs: 300,
  });

  // Start-all & Stop-all
  const startAll = await cm.startAllNodes();
  assert.ok(['node1', 'node2', 'node3', 'node4'].every((id) => startAll.results[id].status === 'running'));

  // Concurrent start + stop on node1 serialized cleanly
  const [cStop, cStart] = await Promise.all([cm.stopNode('node1'), cm.startNode('node1')]);
  assert.equal(cStop.status, 'stopped');
  assert.equal(cStart.status, 'running');

  const stopAll = await cm.stopAllNodes();
  assert.ok(['node1', 'node2', 'node3', 'node4'].every((id) => stopAll.results[id].status === 'stopped'));

  // Coordinator restart when stopped (starts cleanly) & when running
  const coordRes = await cm.restartCoordinator();
  assert.equal(coordRes.status, 'running');
  assert.equal(openPorts.has(6000), true);
  assert.equal(openPorts.has(6080), true);

  // Failed startup (early exit)
  failNextClass = 'com.dfs.storage.Node3Server';
  await assert.rejects(() => cm.startNode('node3'), (e) => e.statusCode === 500 && /Simulated startup error/.test(e.message));

  // Startup timeout
  hangNextClass = 'com.dfs.storage.Node4Server';
  await assert.rejects(() => cm.startNode('node4'), (e) => e.statusCode === 503 && /timed out/.test(e.message));
});
