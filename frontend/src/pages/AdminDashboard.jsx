import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  Database,
  HardDrive,
  Play,
  RefreshCw,
  RotateCw,
  Server,
  Square,
  Terminal,
} from 'lucide-react';
import Layout from '../components/Layout';
import { adminApi } from '../api/client';
import { formatDate } from '../utils/format';

const REFRESH_INTERVAL_MS = 4000;

function formatProcessStatus(status) {
  switch (status) {
    case 'running':
      return { label: 'Running', badge: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
    case 'stopped':
      return { label: 'Stopped', badge: 'bg-slate-100 text-slate-700 border-slate-300' };
    case 'starting':
      return { label: 'Starting', badge: 'bg-amber-50 text-amber-800 border-amber-200' };
    case 'stopping':
      return { label: 'Stopping', badge: 'bg-amber-50 text-amber-800 border-amber-200' };
    default:
      return { label: 'Unknown', badge: 'bg-slate-100 text-slate-600 border-slate-200' };
  }
}

export default function AdminDashboard() {
  const [clusterStatus, setClusterStatus] = useState(null);
  const [queues, setQueues] = useState(null);
  const [nodeStatus, setNodeStatus] = useState(null);
  const [nodeFiles, setNodeFiles] = useState(null);
  const [stats, setStats] = useState(null);

  const [loading, setLoading] = useState(true);
  const [errors, setErrors] = useState([]);
  const [retrying, setRetrying] = useState(false);
  const [retryFeedback, setRetryFeedback] = useState(null);
  const [lastUpdated, setLastUpdated] = useState(null);

  const [clusterBusy, setClusterBusy] = useState(false);
  const [clusterFeedback, setClusterFeedback] = useState(null);
  const [pendingConfirm, setPendingConfirm] = useState(null);

  const inFlightRef = useRef(false);
  const fetchSeqRef = useRef(0);

  const fetchMonitoringData = useCallback(async ({ force = false } = {}) => {
    if (inFlightRef.current && !force) {
      return;
    }
    inFlightRef.current = true;
    const seq = ++fetchSeqRef.current;

    try {
      const [clusterRes, queuesRes, statusRes, filesRes, statsRes] = await Promise.allSettled([
        adminApi.getClusterStatus(),
        adminApi.getQueues(),
        adminApi.getNodesStatus(),
        adminApi.getNodesFiles(),
        adminApi.getStatistics(),
      ]);

      if (seq !== fetchSeqRef.current) {
        return;
      }

      const nextErrors = [];

      if (clusterRes.status === 'fulfilled') {
        setClusterStatus(clusterRes.value);
      } else {
        setClusterStatus(null);
        nextErrors.push(clusterRes.reason?.userMessage || 'Cluster process status unavailable.');
      }

      if (queuesRes.status === 'fulfilled') {
        setQueues(queuesRes.value);
      } else {
        setQueues(null);
        if (queuesRes.reason?.response?.status !== 503) {
          nextErrors.push(queuesRes.reason?.userMessage || 'Recovery queues unavailable.');
        }
      }

      if (statusRes.status === 'fulfilled') {
        setNodeStatus(statusRes.value);
      } else {
        setNodeStatus(null);
        nextErrors.push(statusRes.reason?.userMessage || 'Node status unavailable.');
      }

      if (filesRes.status === 'fulfilled') {
        setNodeFiles(filesRes.value);
      } else {
        setNodeFiles(null);
        nextErrors.push(filesRes.reason?.userMessage || 'Node file inventory unavailable.');
      }

      if (statsRes.status === 'fulfilled') {
        setStats(statsRes.value);
      } else {
        setStats(null);
        nextErrors.push(statsRes.reason?.userMessage || 'System statistics unavailable.');
      }

      setErrors(nextErrors);
      setLastUpdated(new Date());
      setLoading(false);
    } finally {
      inFlightRef.current = false;
    }
  }, []);

  useEffect(() => {
    fetchMonitoringData({ force: true });
    const timer = setInterval(() => {
      fetchMonitoringData();
    }, REFRESH_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [fetchMonitoringData]);

  async function runClusterAction(actionFn, successFormatter) {
    setClusterBusy(true);
    setClusterFeedback(null);
    setPendingConfirm(null);
    try {
      const result = await actionFn();
      setClusterFeedback({
        ok: true,
        message: successFormatter(result),
      });
    } catch (err) {
      setClusterFeedback({
        ok: false,
        message: err.userMessage || 'Cluster operation failed.',
      });
    } finally {
      setClusterBusy(false);
      await fetchMonitoringData({ force: true });
    }
  }

  function requestConfirmation(config) {
    setClusterFeedback(null);
    setPendingConfirm(config);
  }

  async function handleRetryBackups() {
    setRetrying(true);
    setRetryFeedback(null);
    try {
      const result = await adminApi.retryBackups();
      setRetryFeedback({
        ok: true,
        message: `Backup retry complete: ${result.completed} completed, ${result.remaining} remaining (Node 4 ${
          result.backupNodeOnline ? 'online' : 'offline'
        }).`,
      });
      await fetchMonitoringData({ force: true });
    } catch (err) {
      setRetryFeedback({
        ok: false,
        message: err.userMessage || 'Backup retry failed.',
      });
    } finally {
      setRetrying(false);
    }
  }

  const dbStats = stats?.database;
  const summary = nodeFiles?.summary;
  const coordinatorTarget = clusterStatus?.targets?.find((t) => t.id === 'coordinator');
  const coordinatorExternal = coordinatorTarget?.status === 'running' && !coordinatorTarget?.managedByBackend;

  return (
    <Layout
      title="Distributed Storage & Cluster Management"
      subtitle="Control local Java DFS processes, monitor node health, inspect recovery queues, and audit downloads."
    >
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <div className="text-xs text-slate-500">
          Auto-refreshes every 4s
          {lastUpdated ? ` • Last updated ${lastUpdated.toLocaleTimeString()}` : ''}
        </div>
        <button
          type="button"
          onClick={() => fetchMonitoringData({ force: true })}
          disabled={loading || clusterBusy}
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh Now</span>
        </button>
      </div>

      {errors.length > 0 && (
        <div
          role="alert"
          className="mb-6 p-4 rounded-xl bg-red-50 border border-red-200 text-red-800 text-sm space-y-1"
        >
          <div className="font-semibold flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>One or more monitoring feeds are unavailable</span>
          </div>
          <ul className="list-disc list-inside text-xs text-red-700">
            {errors.map((errMsg, idx) => (
              <li key={idx}>{errMsg}</li>
            ))}
          </ul>
        </div>
      )}

      {/* DFS Cluster Process Management */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 mb-8">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 mb-5">
          <div>
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <Terminal className="h-4 w-4 text-slate-600" />
              <span>DFS Cluster Process Management</span>
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              Manage backend-spawned Java DFS processes. Externally started processes are monitored read-only.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={clusterBusy}
              onClick={() =>
                runClusterAction(
                  () => adminApi.startAllNodes(),
                  (res) => {
                    const entries = Object.values(res.results || {});
                    const started = entries.filter((r) => r.status === 'running').length;
                    const skipped = entries.filter((r) => r.error).length;
                    return `Start All Nodes completed: ${started} started, ${skipped} already running or skipped.`;
                  }
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800 disabled:opacity-50"
            >
              <Play className="h-3.5 w-3.5" />
              <span>Start All Nodes</span>
            </button>

            <button
              type="button"
              disabled={clusterBusy}
              onClick={() =>
                requestConfirmation({
                  title: 'Stop All Storage Nodes (Nodes 1–4)',
                  message:
                    'Stopping all storage nodes (ports 6001–6004) will temporarily interrupt all file uploads and downloads until nodes are restarted.',
                  onConfirm: () =>
                    runClusterAction(
                      () => adminApi.stopAllNodes(),
                      (res) => {
                        const entries = Object.values(res.results || {});
                        const stopped = entries.filter((r) => r.status === 'stopped').length;
                        const blocked = entries.filter((r) => r.error).length;
                        return `Stop All Nodes completed: ${stopped} stopped${blocked ? `, ${blocked} externally managed (not stopped)` : ''}.`;
                      }
                    ),
                })
              }
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-red-600 text-white text-xs font-semibold hover:bg-red-700 disabled:opacity-50"
            >
              <Square className="h-3.5 w-3.5" />
              <span>Stop All Nodes</span>
            </button>

            <button
              type="button"
              disabled={clusterBusy || coordinatorExternal}
              title={
                coordinatorExternal
                  ? 'Coordinator is externally managed and cannot be restarted by the backend.'
                  : 'Restart Java Coordinator (TCP 6000 / HTTP 6080)'
              }
              onClick={() =>
                requestConfirmation({
                  title: 'Restart Coordinator (TCP 6000 / HTTP 6080)',
                  message:
                    'Restarting the Coordinator will temporarily interrupt file uploads, downloads, and DFS API availability until the Coordinator finishes restarting.',
                  onConfirm: () =>
                    runClusterAction(
                      () => adminApi.restartCoordinator(),
                      (res) => `Coordinator is running (PID ${res.pid}).`
                    ),
                })
              }
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 disabled:opacity-50"
            >
              <RotateCw className={`h-3.5 w-3.5 ${clusterBusy ? 'animate-spin' : ''}`} />
              <span>Restart Coordinator</span>
            </button>
          </div>
        </div>

        {pendingConfirm && (
          <div
            role="alertdialog"
            aria-label={pendingConfirm.title}
            className="mb-5 p-4 rounded-xl bg-amber-50 border border-amber-300 text-amber-900"
          >
            <div className="text-sm font-semibold">{pendingConfirm.title}</div>
            <p className="text-xs mt-1 text-amber-800">{pendingConfirm.message}</p>
            <div className="mt-3 flex items-center gap-2">
              <button
                type="button"
                disabled={clusterBusy}
                onClick={pendingConfirm.onConfirm}
                className="px-3 py-1.5 rounded-lg bg-red-600 text-white text-xs font-semibold hover:bg-red-700 disabled:opacity-50"
              >
                Confirm Action
              </button>
              <button
                type="button"
                disabled={clusterBusy}
                onClick={() => setPendingConfirm(null)}
                className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {clusterFeedback && (
          <div
            role="status"
            className={`mb-5 p-3 rounded-lg text-sm border flex items-start gap-2 ${
              clusterFeedback.ok
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-red-50 border-red-200 text-red-700'
            }`}
          >
            {clusterFeedback.ok ? (
              <CheckCircle2 className="h-4 w-4 mt-0.5 shrink-0" />
            ) : (
              <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
            )}
            <span>{clusterFeedback.message}</span>
          </div>
        )}

        {!clusterStatus?.targets ? (
          <div className="text-sm text-slate-500 py-4">
            {loading ? 'Loading cluster process status...' : 'Cluster process status unavailable.'}
          </div>
        ) : (
          <>
            {/* Mobile cards for Cluster Process Management */}
            <div className="space-y-3 md:hidden">
              {clusterStatus.targets.map((target) => {
                const statusStyle = formatProcessStatus(target.status);
                const isRunning = target.status === 'running';
                const isStopped = target.status === 'stopped';
                const isExternalRunning = isRunning && !target.managedByBackend;
                const isStorageNode = target.role !== 'coordinator';

                return (
                  <div key={target.id} className="border border-slate-200 rounded-xl p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-sm font-semibold text-slate-900">{target.label}</div>
                        <div className="text-xs text-slate-500 capitalize">
                          {target.role} • Ports {target.ports.join(', ')}
                        </div>
                      </div>
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border ${statusStyle.badge}`}
                      >
                        {statusStyle.label}
                      </span>
                    </div>
                    <div className="text-xs text-slate-600 flex flex-wrap gap-x-3 gap-y-1">
                      <span className={target.healthy ? 'text-emerald-700 font-medium' : 'text-red-600 font-medium'}>
                        {target.healthy ? 'Healthy' : 'Unreachable'}
                      </span>
                      <span>
                        {target.managedByBackend
                          ? 'Backend-managed'
                          : isRunning
                          ? 'Externally managed'
                          : 'Not running'}
                      </span>
                      <span>{target.pid ? `PID ${target.pid}` : 'PID —'}</span>
                    </div>
                    {target.lastError && (
                      <div className="text-xs text-red-600 break-words">{target.lastError}</div>
                    )}
                    <div className="flex flex-wrap gap-2 pt-1">
                      {isStorageNode ? (
                        <>
                          <button
                            type="button"
                            disabled={clusterBusy || !isStopped}
                            onClick={() =>
                              runClusterAction(
                                () => adminApi.startNode(target.id),
                                (res) => `${res.label} started (PID ${res.pid}).`
                              )
                            }
                            className="px-3 py-1.5 rounded border border-emerald-300 bg-emerald-50 text-emerald-800 text-xs font-medium disabled:opacity-40"
                          >
                            Start
                          </button>
                          <button
                            type="button"
                            disabled={clusterBusy || !isRunning || isExternalRunning}
                            onClick={() =>
                              requestConfirmation({
                                title: `Stop ${target.label} (Port ${target.ports.join(', ')})`,
                                message: `Stopping ${target.label} may temporarily interrupt file availability or backup replication.`,
                                onConfirm: () =>
                                  runClusterAction(
                                    () => adminApi.stopNode(target.id),
                                    (res) => `${res.label} stopped.`
                                  ),
                              })
                            }
                            className="px-3 py-1.5 rounded border border-red-300 bg-red-50 text-red-700 text-xs font-medium disabled:opacity-40"
                          >
                            Stop
                          </button>
                          <button
                            type="button"
                            disabled={clusterBusy || isExternalRunning}
                            onClick={() =>
                              requestConfirmation({
                                title: `Restart ${target.label} (Port ${target.ports.join(', ')})`,
                                message: `Restarting ${target.label} will temporarily interrupt access to this node until it passes its health check.`,
                                onConfirm: () =>
                                  runClusterAction(
                                    () => adminApi.restartNode(target.id),
                                    (res) => `${res.label} restarted (PID ${res.pid}).`
                                  ),
                              })
                            }
                            className="px-3 py-1.5 rounded border border-slate-300 bg-white text-slate-700 text-xs font-medium disabled:opacity-40"
                          >
                            Restart
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          disabled={clusterBusy || isExternalRunning}
                          onClick={() =>
                            requestConfirmation({
                              title: 'Restart Coordinator (TCP 6000 / HTTP 6080)',
                              message:
                                'Restarting the Coordinator will temporarily interrupt file uploads, downloads, and DFS API availability until it becomes healthy.',
                              onConfirm: () =>
                                runClusterAction(
                                  () => adminApi.restartCoordinator(),
                                  (res) => `Coordinator running (PID ${res.pid}).`
                                ),
                            })
                          }
                          className="px-3 py-1.5 rounded border border-slate-300 bg-white text-slate-700 text-xs font-medium disabled:opacity-40"
                        >
                          Restart Coordinator
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop table for Cluster Process Management */}
            <div className="hidden md:block overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50">
                <tr>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-slate-600 uppercase">Target</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-slate-600 uppercase">Ports</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-slate-600 uppercase">Process Status</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-slate-600 uppercase">Health</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-slate-600 uppercase">Management</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-slate-600 uppercase">PID / Diagnostics</th>
                  <th className="px-4 py-3 text-right text-xs font-semibold text-slate-600 uppercase">Controls</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 bg-white">
                {clusterStatus.targets.map((target) => {
                  const statusStyle = formatProcessStatus(target.status);
                  const isRunning = target.status === 'running';
                  const isStopped = target.status === 'stopped';
                  const isExternalRunning = isRunning && !target.managedByBackend;
                  const isStorageNode = target.role !== 'coordinator';

                  return (
                    <tr key={target.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3 font-semibold text-slate-900">
                        {target.label}
                        <div className="text-xs font-normal text-slate-500 capitalize">{target.role}</div>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-700">
                        {target.ports.join(', ')}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium border ${statusStyle.badge}`}
                        >
                          {statusStyle.label}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`text-xs font-medium ${
                            target.healthy ? 'text-emerald-700' : 'text-red-600'
                          }`}
                        >
                          {target.healthy ? 'Healthy' : 'Unreachable'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-700">
                        {target.managedByBackend
                          ? 'Backend-managed'
                          : isRunning
                          ? 'Externally managed'
                          : 'Not running'}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">
                        <div>{target.pid ? `PID ${target.pid}` : 'PID —'}</div>
                        {target.lastExitCode !== null && target.lastExitCode !== undefined && (
                          <div className="text-slate-500">Last exit: {target.lastExitCode}</div>
                        )}
                        {target.lastError && (
                          <div className="text-red-600 max-w-xs truncate" title={target.lastError}>
                            {target.lastError}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        {isStorageNode ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={clusterBusy || !isStopped}
                              onClick={() =>
                                runClusterAction(
                                  () => adminApi.startNode(target.id),
                                  (res) => `${res.label} started (PID ${res.pid}).`
                                )
                              }
                              className="px-2.5 py-1 rounded border border-emerald-300 bg-emerald-50 text-emerald-800 text-xs font-medium hover:bg-emerald-100 disabled:opacity-40 disabled:cursor-not-allowed"
                            >
                              Start
                            </button>
                            <button
                              type="button"
                              disabled={clusterBusy || !isRunning || isExternalRunning}
                              title={
                                isExternalRunning
                                  ? 'Externally managed processes cannot be stopped from the web UI.'
                                  : undefined
                              }
                              onClick={() =>
                                requestConfirmation({
                                  title: `Stop ${target.label} (Port ${target.ports.join(', ')})`,
                                  message: `Stopping ${target.label} may temporarily interrupt file availability or backup replication.`,
                                  onConfirm: () =>
                                    runClusterAction(
                                      () => adminApi.stopNode(target.id),
                                      (res) => `${res.label} stopped.`
                                    ),
                                })
                              }
                              className="px-2.5 py-1 rounded border border-red-300 bg-red-50 text-red-700 text-xs font-medium hover:bg-red-100 disabled:opacity-40 disabled:cursor-not-allowed"
                            >
                              Stop
                            </button>
                            <button
                              type="button"
                              disabled={clusterBusy || isExternalRunning}
                              title={
                                isExternalRunning
                                  ? 'Externally managed processes cannot be restarted from the web UI.'
                                  : undefined
                              }
                              onClick={() =>
                                requestConfirmation({
                                  title: `Restart ${target.label} (Port ${target.ports.join(', ')})`,
                                  message: `Restarting ${target.label} will temporarily interrupt access to this node until it passes its health check.`,
                                  onConfirm: () =>
                                    runClusterAction(
                                      () => adminApi.restartNode(target.id),
                                      (res) => `${res.label} restarted (PID ${res.pid}).`
                                    ),
                                })
                              }
                              className="px-2.5 py-1 rounded border border-slate-300 bg-white text-slate-700 text-xs font-medium hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed"
                            >
                              Restart
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={clusterBusy || isExternalRunning}
                            title={
                              isExternalRunning
                                ? 'Externally managed Coordinator cannot be restarted from the web UI.'
                                : undefined
                            }
                            onClick={() =>
                              requestConfirmation({
                                title: 'Restart Coordinator (TCP 6000 / HTTP 6080)',
                                message:
                                  'Restarting the Coordinator will temporarily interrupt file uploads, downloads, and DFS API availability until it becomes healthy.',
                                onConfirm: () =>
                                  runClusterAction(
                                    () => adminApi.restartCoordinator(),
                                    (res) => `Coordinator running (PID ${res.pid}).`
                                  ),
                              })
                            }
                            className="px-2.5 py-1 rounded border border-slate-300 bg-white text-slate-700 text-xs font-medium hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            Restart
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            </div>
          </>
        )}
      </section>

      {/* Recovery Queues */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-4 mb-8">
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">Pending Backups Queue (Node 4)</h2>
            <span className="text-xs font-medium text-slate-600">
              {queues ? `${queues.pendingBackups.length} item(s)` : 'Unavailable'}
            </span>
          </div>
          {!queues ? (
            <div className="p-5 text-sm text-slate-500">
              {loading ? 'Loading pending backups queue...' : 'Queue unavailable while Coordinator is offline.'}
            </div>
          ) : queues.pendingBackups.length === 0 ? (
            <div className="p-5 text-sm text-slate-500">No pending backups queued.</div>
          ) : (
            <ul className="divide-y divide-slate-100 max-h-60 overflow-y-auto">
              {queues.pendingBackups.map((item, idx) => (
                <li key={`${item.storageKey}-${idx}`} className="px-5 py-3 text-sm">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-slate-900 truncate">{item.originalFilename}</span>
                    <span className="text-xs font-medium px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 shrink-0">
                      Node {item.node}
                    </span>
                  </div>
                  <div className="text-xs font-mono text-slate-500 truncate mt-0.5">{item.storageKey}</div>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">Pending Primary Recoveries Queue</h2>
            <span className="text-xs font-medium text-slate-600">
              {queues ? `${queues.pendingPrimaryRestores.length} item(s)` : 'Unavailable'}
            </span>
          </div>
          {!queues ? (
            <div className="p-5 text-sm text-slate-500">
              {loading ? 'Loading primary recovery queue...' : 'Queue unavailable while Coordinator is offline.'}
            </div>
          ) : queues.pendingPrimaryRestores.length === 0 ? (
            <div className="p-5 text-sm text-slate-500">No pending primary recoveries queued.</div>
          ) : (
            <ul className="divide-y divide-slate-100 max-h-60 overflow-y-auto">
              {queues.pendingPrimaryRestores.map((item, idx) => (
                <li key={`${item.storageKey}-${idx}`} className="px-5 py-3 text-sm">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-slate-900 truncate">{item.originalFilename}</span>
                    <span className="text-xs font-medium px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 shrink-0">
                      Target Node {item.node}
                    </span>
                  </div>
                  <div className="text-xs font-mono text-slate-500 truncate mt-0.5">{item.storageKey}</div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      {/* Platform Statistics */}
      <section className="mb-8">
        <h2 className="text-base font-semibold text-slate-900 mb-3 flex items-center gap-2">
          <Database className="h-4 w-4 text-slate-600" />
          <span>Platform Statistics</span>
        </h2>
        {!dbStats ? (
          <div className="bg-white border border-slate-200 rounded-xl p-6 text-sm text-slate-500">
            {loading ? 'Loading statistics...' : 'Statistics unavailable.'}
          </div>
        ) : (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="text-xs font-medium text-slate-500 uppercase">Registered Users</div>
              <div className="mt-2 text-2xl font-bold text-slate-900">
                {dbStats.totalTeachers + dbStats.totalStudents + dbStats.totalAdmins}
              </div>
              <div className="mt-1 text-xs text-slate-500">
                {dbStats.totalTeachers} teachers • {dbStats.totalStudents} students
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="text-xs font-medium text-slate-500 uppercase">Uploaded Files</div>
              <div className="mt-2 text-2xl font-bold text-slate-900">
                {dbStats.totalUploadedFiles}
              </div>
              <div className="mt-1 text-xs text-slate-500">
                {summary ? `${summary.originalFiles} primary • ${summary.backupCopies} backups` : 'DFS summary unavailable'}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="text-xs font-medium text-slate-500 uppercase">Total Downloads</div>
              <div className="mt-2 text-2xl font-bold text-slate-900">
                {dbStats.totalDownloads}
              </div>
              <div className="mt-1 text-xs text-slate-500">
                {dbStats.originalDownloads} original • {dbStats.backupDownloads} backup
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="text-xs font-medium text-slate-500 uppercase">Pending Backups</div>
              <div className="mt-2 text-2xl font-bold text-slate-900">
                {summary ? summary.pendingBackups : '—'}
              </div>
              <div className="mt-1 text-xs text-slate-500">
                {summary ? `${summary.totalStoredCopies} total stored copies` : 'DFS inventory unavailable'}
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Node Monitoring */}
      <section className="mb-8">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
            <Server className="h-4 w-4 text-slate-600" />
            <span>Storage Nodes Status (PING / PONG)</span>
          </h2>
          {nodeStatus?.coordinator && (
            <span className="text-xs text-slate-600">
              Coordinator: TCP {nodeStatus.coordinator.tcpPort} / HTTP {nodeStatus.coordinator.httpPort}
            </span>
          )}
        </div>

        {!nodeStatus?.nodes ? (
          <div className="bg-white border border-slate-200 rounded-xl p-6 text-sm text-slate-500">
            {loading ? 'Checking storage nodes...' : 'Node status unavailable. Ensure Java DFS Coordinator is running on port 6080.'}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {nodeStatus.nodes.map((node) => (
              <div
                key={node.node}
                className="bg-white border border-slate-200 rounded-xl p-5 flex items-start justify-between"
              >
                <div>
                  <div className="text-sm font-semibold text-slate-900">
                    Node {node.node} {node.role === 'backup' ? '(Backup)' : '(Primary)'}
                  </div>
                  <div className="text-xs text-slate-500 mt-1">Port {node.port}</div>
                </div>
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border ${
                    node.online
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : 'bg-red-50 text-red-700 border-red-200'
                  }`}
                >
                  <span
                    className={`h-2 w-2 rounded-full ${node.online ? 'bg-emerald-500' : 'bg-red-500'}`}
                  />
                  {node.online ? 'Online' : 'Offline'}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Backup Monitoring & Retry */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 mb-8">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <Activity className="h-4 w-4 text-slate-600" />
              <span>Backup Replication Control</span>
            </h2>
            <p className="text-sm text-slate-600 mt-1">
              {summary
                ? `${summary.pendingBackups} pending backup(s) queued for Node 4 replication.`
                : 'Backup queue status unavailable while Java DFS is offline.'}
            </p>
          </div>
          <button
            type="button"
            onClick={handleRetryBackups}
            disabled={retrying}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 disabled:opacity-60 shrink-0"
          >
            <RotateCw className={`h-4 w-4 ${retrying ? 'animate-spin' : ''}`} />
            <span>{retrying ? 'Retrying...' : 'Retry Pending Backups'}</span>
          </button>
        </div>

        {retryFeedback && (
          <div
            className={`mt-4 p-3 rounded-lg text-sm border flex items-start gap-2 ${
              retryFeedback.ok
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-red-50 border-red-200 text-red-700'
            }`}
          >
            {retryFeedback.ok ? (
              <CheckCircle2 className="h-4 w-4 mt-0.5 shrink-0" />
            ) : (
              <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
            )}
            <span>{retryFeedback.message}</span>
          </div>
        )}
      </section>

      {/* File Distribution Across Nodes */}
      <section className="mb-8">
        <h2 className="text-base font-semibold text-slate-900 mb-3 flex items-center gap-2">
          <HardDrive className="h-4 w-4 text-slate-600" />
          <span>Distributed File Inventory</span>
        </h2>

        {!nodeFiles?.nodes ? (
          <div className="bg-white border border-slate-200 rounded-xl p-6 text-sm text-slate-500">
            {loading ? 'Loading node file inventory...' : 'Node file inventory unavailable.'}
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {nodeFiles.nodes.map((node) => (
              <div key={node.node} className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
                  <div className="text-sm font-semibold text-slate-900">
                    Node {node.node} — {node.role === 'backup' ? 'Backup Storage' : 'Primary Storage'}
                  </div>
                  <span className="text-xs font-medium text-slate-600">
                    {node.online ? `${node.fileCount} file(s)` : 'Offline'}
                  </span>
                </div>
                {!node.online ? (
                  <div className="p-5 text-sm text-red-600">Node is currently unreachable.</div>
                ) : node.files.length === 0 ? (
                  <div className="p-5 text-sm text-slate-500">No files stored on this node.</div>
                ) : (
                  <ul className="divide-y divide-slate-100 max-h-64 overflow-y-auto">
                    {node.files.map((f, i) => (
                      <li key={`${f.storageKey}-${i}`} className="px-5 py-3 flex items-center justify-between gap-3 text-sm">
                        <div className="min-w-0">
                          <div className="font-medium text-slate-900 truncate">{f.originalFilename}</div>
                          <div className="text-xs text-slate-500 font-mono truncate">
                            {f.type === 'backup' ? `Backup of Node ${f.originNode}` : 'Primary Copy'}
                          </div>
                        </div>
                        <span
                          className={`shrink-0 px-2 py-0.5 rounded-full text-xs font-medium border ${
                            f.type === 'backup'
                              ? 'bg-amber-50 text-amber-800 border-amber-200'
                              : 'bg-indigo-50 text-indigo-700 border-indigo-200'
                          }`}
                        >
                          {f.type === 'backup' ? 'Backup' : 'Primary'}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Recent Downloads Audit */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200">
          <h2 className="text-base font-semibold text-slate-900">Recent Download Audit Log</h2>
        </div>
        {!dbStats?.recentDownloads ? (
          <div className="p-6 text-sm text-slate-500">
            {loading ? 'Loading recent downloads...' : 'Download audit log unavailable.'}
          </div>
        ) : dbStats.recentDownloads.length === 0 ? (
          <div className="p-6 text-sm text-slate-500">No downloads recorded yet.</div>
        ) : (
          <>
            {/* Mobile cards for Recent Downloads */}
            <div className="divide-y divide-slate-200 md:hidden">
              {dbStats.recentDownloads.map((log) => (
                <div key={log.id} className="p-4 space-y-1.5 text-sm">
                  <div className="font-medium text-slate-900 break-words">{log.original_filename}</div>
                  <div className="text-xs text-slate-600">
                    {log.student_name} ({log.student_email})
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <span
                      className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border ${
                        log.served_from === 'backup'
                          ? 'bg-amber-50 text-amber-800 border-amber-200'
                          : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      }`}
                    >
                      {log.served_from === 'backup' ? 'Backup' : 'Original'} (Node {log.served_node})
                    </span>
                    <span className="text-xs text-slate-500">{formatDate(log.downloaded_at)}</span>
                  </div>
                </div>
              ))}
            </div>

            {/* Desktop table for Recent Downloads */}
            <div className="hidden md:block overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50">
                <tr>
                  <th className="px-6 py-3 text-left text-xs font-semibold text-slate-600 uppercase">Student</th>
                  <th className="px-6 py-3 text-left text-xs font-semibold text-slate-600 uppercase">Document</th>
                  <th className="px-6 py-3 text-left text-xs font-semibold text-slate-600 uppercase">Code</th>
                  <th className="px-6 py-3 text-left text-xs font-semibold text-slate-600 uppercase">Served From</th>
                  <th className="px-6 py-3 text-left text-xs font-semibold text-slate-600 uppercase">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 bg-white">
                {dbStats.recentDownloads.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50">
                    <td className="px-6 py-3 text-slate-900">
                      <div className="font-medium">{log.student_name}</div>
                      <div className="text-xs text-slate-500">{log.student_email}</div>
                    </td>
                    <td className="px-6 py-3 text-slate-800">{log.original_filename}</td>
                    <td className="px-6 py-3 font-mono text-xs text-slate-700">{log.sharing_code}</td>
                    <td className="px-6 py-3">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border ${
                          log.served_from === 'backup'
                            ? 'bg-amber-50 text-amber-800 border-amber-200'
                            : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        }`}
                      >
                        {log.served_from === 'backup' ? 'Backup' : 'Original'} (Node {log.served_node})
                      </span>
                    </td>
                    <td className="px-6 py-3 text-slate-500 whitespace-nowrap">
                      {formatDate(log.downloaded_at)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          </>
        )}
      </section>
    </Layout>
  );
}
