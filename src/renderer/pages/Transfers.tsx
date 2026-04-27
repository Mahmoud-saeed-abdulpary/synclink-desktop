import React, { useState, useEffect, useCallback } from 'react';
import { ipc } from '../lib/ipc';
import type { Transfer } from '../../shared/types';
import type { ToastItem } from '../App';

interface Props {
  addToast: (msg: string, type?: ToastItem['type']) => void;
}

function formatBytes(b: number): string {
  if (!b) return '0 B';
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0; let v = b;
  while (v >= 1024 && i < 4) { v /= 1024; i++; }
  return `${v.toFixed(i > 0 ? 1 : 0)} ${u[i]}`;
}

function formatSpeed(bps: number): string {
  return `${formatBytes(bps)}/s`;
}

function formatEta(s: number): string {
  if (s <= 0) return '—';
  if (s < 60) return `${Math.round(s)}s`;
  if (s < 3600) return `${Math.round(s / 60)}m`;
  return `${(s / 3600).toFixed(1)}h`;
}

const STATUS_BADGE: Record<string, string> = {
  queued: 'badge-queued',
  running: 'badge-running',
  paused: 'badge-paused',
  failed: 'badge-failed',
  completed: 'badge-completed',
  cancelled: 'badge-queued',
  interrupted: 'badge-interrupted',
  resuming: 'badge-resuming',
};

const FILL_CLASS: Record<string, string> = {
  running: '',
  resuming: '',
  paused: 'prog-fill-warning',
  failed: 'prog-fill-danger',
  interrupted: 'prog-fill-warning',
  completed: 'prog-fill-success',
};

export function TransfersPage({ addToast }: Props) {
  const [transfers, setTransfers] = useState<Transfer[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const data = await ipc.transfers.list();
      setTransfers(data);
    } catch {
      addToast('Failed to load transfers', 'danger');
    } finally {
      setLoading(false);
    }
  }, [addToast]);

  useEffect(() => {
    load();

    // Live progress updates
    const removeProgress = ipc.on.transferProgress((event: any) => {
      setTransfers((prev) =>
        prev.map((t) =>
          t.id === event.transferId
            ? {
                ...t,
                progressPercent: event.progressPercent,
                bytesTransferred: event.bytesTransferred,
                transferSpeed: event.transferSpeed,
                estimatedTimeRemaining: event.estimatedTimeRemaining,
                status: event.status,
                completedChunks: event.completedChunks,
              }
            : t,
        ),
      );
    });

    const removeState = ipc.on.transferState((event: any) => {
      setTransfers((prev) =>
        prev.map((t) =>
          t.id === event.transferId ? { ...t, status: event.status } : t,
        ),
      );
    });

    // Refresh every 5s
    const interval = setInterval(load, 5000);

    return () => {
      removeProgress();
      removeState();
      clearInterval(interval);
    };
  }, [load]);

  const handlePause = async (id: string) => {
    await ipc.transfers.pause(id);
    addToast('Transfer paused', 'warning');
    setTransfers((prev) => prev.map((t) => t.id === id ? { ...t, status: 'paused' } : t));
  };

  const handleResume = async (id: string) => {
    await ipc.transfers.resume(id);
    addToast('Transfer resuming', 'info');
    setTransfers((prev) => prev.map((t) => t.id === id ? { ...t, status: 'resuming' } : t));
  };

  const handleCancel = async (id: string) => {
    await ipc.transfers.cancel(id);
    addToast('Transfer cancelled', 'info');
    setTransfers((prev) => prev.map((t) => t.id === id ? { ...t, status: 'cancelled' } : t));
  };

  const handleRetry = async (id: string) => {
    await ipc.transfers.retry(id);
    addToast('Retrying transfer', 'info');
  };

  const running = transfers.filter((t) => t.status === 'running').length;
  const queued = transfers.filter((t) => t.status === 'queued').length;
  const active = transfers.filter((t) =>
    ['queued', 'running', 'paused', 'resuming', 'interrupted'].includes(t.status),
  );
  const done = transfers.filter((t) =>
    ['completed', 'cancelled', 'failed'].includes(t.status),
  );

  if (loading) {
    return <div className="muted" style={{ padding: 20 }}>Loading transfers…</div>;
  }

  return (
    <div>
      <div className="summary-bar">
        <div className="sum-item">
          <span className="sum-label">Running</span>
          <span className="sum-val primary-text">{running}</span>
        </div>
        <div className="sum-divider" />
        <div className="sum-item">
          <span className="sum-label">Queued</span>
          <span className="sum-val">{queued}</span>
        </div>
        <div className="sum-divider" />
        <div className="sum-item">
          <span className="sum-label">Total</span>
          <span className="sum-val">{transfers.length}</span>
        </div>
      </div>

      {active.length > 0 && (
        <div className="section">
          <div className="section-header">
            <span className="section-title">Active</span>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>File</th>
                  <th>Direction</th>
                  <th>Size</th>
                  <th>Progress</th>
                  <th>Speed</th>
                  <th>ETA</th>
                  <th>Chunks</th>
                  <th>Status</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {active.map((t) => (
                  <TransferRow
                    key={t.id}
                    transfer={t}
                    onPause={handlePause}
                    onResume={handleResume}
                    onCancel={handleCancel}
                    onRetry={handleRetry}
                  />
                ))}
              </tbody>
            </table>
          </div>
          <p className="info-note">
            Each transfer is isolated — pausing or cancelling one does not affect others or active sessions.
          </p>
        </div>
      )}

      {done.length > 0 && (
        <div className="section">
          <div className="section-header">
            <span className="section-title">Completed</span>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>File</th>
                  <th>Direction</th>
                  <th>Size</th>
                  <th>Status</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {done.map((t) => (
                  <TransferRow
                    key={t.id}
                    transfer={t}
                    onPause={handlePause}
                    onResume={handleResume}
                    onCancel={handleCancel}
                    onRetry={handleRetry}
                  />
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {transfers.length === 0 && (
        <div className="empty-state">
          <svg viewBox="0 0 36 36">
            <path d="M4 18h28M22 9l9 9-9 9" />
            <path d="M14 27V9" />
          </svg>
          <p>No transfers yet</p>
        </div>
      )}
    </div>
  );
}

interface RowProps {
  transfer: Transfer;
  onPause: (id: string) => void;
  onResume: (id: string) => void;
  onCancel: (id: string) => void;
  onRetry: (id: string) => void;
}

function TransferRow({ transfer: t, onPause, onResume, onCancel, onRetry }: RowProps) {
  const pct = Math.round(t.progressPercent);
  const isActive = ['queued', 'running', 'resuming'].includes(t.status);
  const isInterrupted = ['paused', 'interrupted', 'failed'].includes(t.status);
  const isDone = ['completed', 'cancelled'].includes(t.status);

  return (
    <tr>
      <td>
        <div style={{ fontWeight: 500, maxWidth: 200, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {t.fileName}
        </div>
        <div className="td-mono">{t.id.slice(0, 12)}…</div>
      </td>
      <td>
        <span className="dir-badge">{t.direction === 'upload' ? '↑ Upload' : '↓ Download'}</span>
      </td>
      <td className="td-mono">{formatBytes(t.fileSize)}</td>
      <td>
        {!isDone ? (
          <div className="prog-row">
            <div className="prog-bar">
              <div
                className={`prog-fill ${FILL_CLASS[t.status] ?? ''}`}
                style={{ width: `${pct}%` }}
              />
            </div>
            <span className="prog-pct">{pct}%</span>
          </div>
        ) : t.status === 'completed' ? (
          <div className="prog-row">
            <div className="prog-bar">
              <div className="prog-fill prog-fill-success" style={{ width: '100%' }} />
            </div>
            <span className="prog-pct">100%</span>
          </div>
        ) : '—'}
      </td>
      <td className="td-mono">
        {t.transferSpeed > 0 ? formatSpeed(t.transferSpeed) : '—'}
      </td>
      <td className="td-mono">
        {t.estimatedTimeRemaining > 0 ? formatEta(t.estimatedTimeRemaining) : '—'}
      </td>
      <td className="td-mono">{t.completedChunks}/{t.totalChunks}</td>
      <td>
        <span className={`badge ${STATUS_BADGE[t.status] ?? 'badge-queued'}`}>
          {t.status}
        </span>
      </td>
      <td>
        <div className="td-actions">
          {isActive && (
            <button className="btn btn-ghost btn-sm" onClick={() => onPause(t.id)}>Pause</button>
          )}
          {isInterrupted && (
            <button className="btn btn-sm" onClick={() => onResume(t.id)}>Resume</button>
          )}
          {t.status === 'failed' && (
            <button className="btn btn-sm" onClick={() => onRetry(t.id)}>Retry</button>
          )}
          {!isDone && (
            <button className="btn btn-danger btn-sm" onClick={() => onCancel(t.id)}>Cancel</button>
          )}
        </div>
      </td>
    </tr>
  );
}
