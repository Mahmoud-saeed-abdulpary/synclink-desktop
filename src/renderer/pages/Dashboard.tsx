import React, { useState, useEffect, useCallback } from 'react';
import { ipc } from '../lib/ipc';
import type { Device, Session, Transfer } from '../../shared/types';
import type { PageId, ToastItem } from '../App';

interface Props {
  addToast: (msg: string, type?: ToastItem['type']) => void;
  onNavigate: (page: PageId) => void;
}

function formatBytes(b: number): string {
  if (!b) return '0 B';
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0; let v = b;
  while (v >= 1024 && i < 4) { v /= 1024; i++; }
  return `${v.toFixed(i > 0 ? 1 : 0)} ${u[i]}`;
}

function formatSpeed(bps: number): string { return `${formatBytes(bps)}/s`; }

function timeAgo(ms: number): string {
  const diff = Date.now() - ms;
  if (diff < 60_000) return 'just now';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`;
  return `${Math.floor(diff / 86_400_000)}d ago`;
}

export function Dashboard({ addToast, onNavigate }: Props) {
  const [devices, setDevices] = useState<Device[]>([]);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [transfers, setTransfers] = useState<Transfer[]>([]);
  const [localIp, setLocalIp] = useState('—');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const [devs, sess, txfs, ip] = await Promise.all([
        ipc.devices.list(),
        ipc.sessions.list(),
        ipc.transfers.list(),
        ipc.system.getLocalIp(),
      ]);
      setDevices(devs);
      setSessions(sess);
      setTransfers(txfs);
      setLocalIp(ip);
    } catch {
      addToast('Failed to load dashboard data', 'danger');
    } finally {
      setLoading(false);
    }
  }, [addToast]);

  useEffect(() => {
    load();
    const removeConnected = ipc.on.deviceConnected(() => load());
    const removeDisconnected = ipc.on.deviceDisconnected(() => load());
    const removeProgress = ipc.on.transferProgress(() => load());
    const interval = setInterval(load, 8000);
    return () => {
      removeConnected(); removeDisconnected(); removeProgress();
      clearInterval(interval);
    };
  }, [load]);

  const activeSessions = sessions.filter((s) => s.status === 'active');
  const runningTransfers = transfers.filter((t) => t.status === 'running');
  const recentCompleted = transfers.filter((t) => t.status === 'completed').slice(0, 5);
  const totalBytes = transfers
    .filter((t) => t.status === 'completed')
    .reduce((sum, t) => sum + t.fileSize, 0);

  if (loading) return <div className="muted" style={{ padding: 20 }}>Loading…</div>;

  return (
    <div>
      {/* Summary bar */}
      <div className="summary-bar">
        <div className="sum-item">
          <div className="dot dot-green" />
          <span className="sum-label">Devices</span>
          <span className="sum-val">{devices.length} paired</span>
        </div>
        <div className="sum-divider" />
        <div className="sum-item">
          <span className="sum-label">Active sessions</span>
          <span className="sum-val primary-text">{activeSessions.length}</span>
        </div>
        <div className="sum-divider" />
        <div className="sum-item">
          <span className="sum-label">Running transfers</span>
          <span className="sum-val">{runningTransfers.length}</span>
        </div>
        <div className="sum-divider" />
        <div className="sum-item">
          <span className="sum-label">Total transferred</span>
          <span className="sum-val">{formatBytes(totalBytes)}</span>
        </div>
        <div className="sum-divider" />
        <div className="sum-item">
          <span className="sum-label">Server</span>
          <span className="sum-val mono">{localIp}:3847</span>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
        {/* Connected Devices */}
        <div className="section">
          <div className="section-header">
            <span className="section-title">Connected Devices</span>
            <button className="btn btn-ghost btn-sm" onClick={() => onNavigate('devices')}>View all</button>
          </div>
          {devices.length === 0 ? (
            <div className="empty-state" style={{ padding: '24px' }}>
              <svg viewBox="0 0 36 36" style={{ width: 28, height: 28 }}>
                <rect x="2" y="6" width="20" height="16" rx="2"/>
                <path d="M22 14h8M26 11v6"/>
              </svg>
              <p style={{ fontSize: 12 }}>No devices paired yet</p>
            </div>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Device</th>
                    <th>Status</th>
                    <th>Last seen</th>
                  </tr>
                </thead>
                <tbody>
                  {devices.slice(0, 5).map((d) => {
                    const session = sessions.find((s) => s.deviceId === d.id);
                    const isActive = session?.status === 'active';
                    return (
                      <tr key={d.id}>
                        <td>
                          <div className="row">
                            <div className={`dot ${isActive ? 'dot-green' : 'dot-gray'}`} />
                            <div>
                              <div style={{ fontWeight: 500 }}>{d.name}</div>
                              <div className="td-dim" style={{ fontSize: 11.5 }}>{d.platform}</div>
                            </div>
                          </div>
                        </td>
                        <td>
                          <span className={`badge badge-${session?.status ?? 'disconnected'}`}>
                            {session?.status ?? 'disconnected'}
                          </span>
                        </td>
                        <td className="td-dim">{timeAgo(d.lastSeen)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Active Transfers */}
        <div className="section">
          <div className="section-header">
            <span className="section-title">Active Transfers</span>
            <button className="btn btn-ghost btn-sm" onClick={() => onNavigate('transfers')}>View all</button>
          </div>
          {runningTransfers.length === 0 ? (
            <div className="empty-state" style={{ padding: '24px' }}>
              <svg viewBox="0 0 36 36" style={{ width: 28, height: 28 }}>
                <path d="M4 18h28M22 9l9 9-9 9"/>
              </svg>
              <p style={{ fontSize: 12 }}>No active transfers</p>
            </div>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr><th>File</th><th>Progress</th><th>Speed</th></tr>
                </thead>
                <tbody>
                  {runningTransfers.slice(0, 5).map((t) => (
                    <tr key={t.id}>
                      <td>
                        <div style={{ fontWeight: 500, maxWidth: 160, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {t.fileName}
                        </div>
                        <div className="td-dim" style={{ fontSize: 11.5 }}>
                          {t.direction === 'upload' ? '↑ Upload' : '↓ Download'}
                        </div>
                      </td>
                      <td>
                        <div className="prog-row">
                          <div className="prog-bar">
                            <div className="prog-fill" style={{ width: `${Math.round(t.progressPercent)}%` }} />
                          </div>
                          <span className="prog-pct">{Math.round(t.progressPercent)}%</span>
                        </div>
                      </td>
                      <td className="td-mono">{t.transferSpeed > 0 ? formatSpeed(t.transferSpeed) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Recent completed */}
      {recentCompleted.length > 0 && (
        <div className="section">
          <div className="section-header">
            <span className="section-title">Recent Completed</span>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>File</th><th>Direction</th><th>Size</th><th>Status</th></tr>
              </thead>
              <tbody>
                {recentCompleted.map((t) => (
                  <tr key={t.id}>
                    <td style={{ fontWeight: 500 }}>{t.fileName}</td>
                    <td>
                      <span className="dir-badge">{t.direction === 'upload' ? '↑ PC received' : '↓ PC sent'}</span>
                    </td>
                    <td className="td-mono">{formatBytes(t.fileSize)}</td>
                    <td><span className="badge badge-completed">Completed</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
