import React, { useState, useEffect, useCallback } from 'react';
import { ipc } from '../lib/ipc';
import type { Device, Session } from '../../shared/types';
import type { ToastItem } from '../App';

interface Props {
  addToast: (msg: string, type?: ToastItem['type']) => void;
}

function timeAgo(ms: number): string {
  const diff = Date.now() - ms;
  if (diff < 60_000) return 'just now';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`;
  return `${Math.floor(diff / 86_400_000)}d ago`;
}

export function DevicesPage({ addToast }: Props) {
  const [devices, setDevices] = useState<Device[]>([]);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [loading, setLoading] = useState(true);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameVal, setRenameVal] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [devs, sess] = await Promise.all([ipc.devices.list(), ipc.sessions.list()]);
      setDevices(devs);
      setSessions(sess);
    } catch {
      addToast('Failed to load devices', 'danger');
    } finally {
      setLoading(false);
    }
  }, [addToast]);

  useEffect(() => {
    load();
    const removeC = ipc.on.deviceConnected(() => load());
    const removeD = ipc.on.deviceDisconnected(() => load());
    return () => { removeC(); removeD(); };
  }, [load]);

  const handleRevoke = async (id: string, name: string) => {
    if (!confirm(`Revoke trust for "${name}"? They will need to re-pair.`)) return;
    await ipc.devices.revoke(id);
    addToast(`${name} revoked`, 'warning');
    load();
  };

  const handleBlock = async (id: string, name: string) => {
    if (!confirm(`Block "${name}"? They will be permanently denied.`)) return;
    await ipc.devices.block(id);
    addToast(`${name} blocked`, 'danger');
    load();
  };

  const startRename = (d: Device) => {
    setRenamingId(d.id);
    setRenameVal(d.name);
  };

  const commitRename = async (id: string) => {
    if (!renameVal.trim()) return;
    await ipc.devices.rename(id, renameVal.trim());
    addToast('Device renamed', 'success');
    setRenamingId(null);
    load();
  };

  const sessionFor = (deviceId: string) =>
    sessions.find((s) => s.deviceId === deviceId);

  if (loading) return <div className="muted" style={{ padding: 20 }}>Loading devices…</div>;

  return (
    <div>
      <div className="section">
        <div className="section-header">
          <span className="section-title">Paired Devices</span>
          <span className="muted" style={{ fontSize: 12 }}>{devices.length} total</span>
        </div>

        {devices.length === 0 ? (
          <div className="empty-state">
            <svg viewBox="0 0 36 36">
              <rect x="2" y="6" width="20" height="16" rx="2"/>
              <path d="M22 14h8M26 11v6"/><path d="M8 22v4M14 22v4"/>
            </svg>
            <p>No devices paired. Use "Pair device" to add one.</p>
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Device</th>
                  <th>Type</th>
                  <th>Trust</th>
                  <th>Session</th>
                  <th>IP</th>
                  <th>Last seen</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {devices.map((d) => {
                  const session = sessionFor(d.id);
                  const isActive = session?.status === 'active';
                  const isExpanded = expandedId === d.id;
                  return (
                    <React.Fragment key={d.id}>
                      <tr>
                        <td>
                          <div className="row">
                            <div className={`dot ${isActive ? 'dot-green' : 'dot-gray'}`} />
                            <div>
                              {renamingId === d.id ? (
                                <div className="row" style={{ gap: 6 }}>
                                  <input
                                    className="inp"
                                    style={{ width: 140, padding: '2px 7px' }}
                                    value={renameVal}
                                    onChange={(e) => setRenameVal(e.target.value)}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') commitRename(d.id);
                                      if (e.key === 'Escape') setRenamingId(null);
                                    }}
                                    autoFocus
                                  />
                                  <button className="btn btn-primary btn-sm" onClick={() => commitRename(d.id)}>Save</button>
                                  <button className="btn btn-ghost btn-sm" onClick={() => setRenamingId(null)}>✕</button>
                                </div>
                              ) : (
                                <>
                                  <div style={{ fontWeight: 500 }}>{d.name}</div>
                                  <div className="td-dim" style={{ fontSize: 11.5 }}>{d.platform} · {d.type}</div>
                                </>
                              )}
                            </div>
                          </div>
                        </td>
                        <td><span className="tag">{d.type}</span></td>
                        <td>
                          <span className={`badge badge-${d.trustStatus === 'trusted' ? 'trusted' : d.trustStatus === 'revoked' ? 'failed' : 'paused'}`}>
                            {d.trustStatus}
                          </span>
                        </td>
                        <td>
                          {session ? (
                            <span className={`badge badge-${session.status}`}>{session.status}</span>
                          ) : (
                            <span className="subtle">—</span>
                          )}
                        </td>
                        <td className="td-mono">{d.ipAddress || '—'}</td>
                        <td className="td-dim">{timeAgo(d.lastSeen)}</td>
                        <td>
                          <div className="td-actions">
                            <button
                              className="btn btn-ghost btn-sm"
                              onClick={() => setExpandedId(isExpanded ? null : d.id)}
                            >
                              {isExpanded ? 'Hide' : 'Details'}
                            </button>
                            <button className="btn btn-sm" onClick={() => startRename(d)}>Rename</button>
                            {d.trustStatus === 'trusted' && (
                              <button className="btn btn-danger btn-sm" onClick={() => handleRevoke(d.id, d.name)}>
                                Revoke
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>

                      {/* Expanded detail row */}
                      {isExpanded && session && (
                        <tr>
                          <td colSpan={7} style={{ padding: 0 }}>
                            <DeviceDetailPanel device={d} session={session} addToast={addToast} onRefresh={load} />
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

// ── Detail panel ────────────────────────────────────────

interface DetailPanelProps {
  device: Device;
  session: Session;
  addToast: (msg: string, type?: ToastItem['type']) => void;
  onRefresh: () => void;
}

function DeviceDetailPanel({ device, session, addToast, onRefresh }: DetailPanelProps) {
  const cells = [
    { label: 'Session ID', value: session.id, mono: true },
    { label: 'Save path', value: session.savePath || '(default)', mono: true },
    { label: 'Password', value: session.passwordEnabled ? `Enabled (${session.passwordMode})` : 'Disabled' },
    { label: 'Direction', value: session.permissions.direction.replace(/_/g, ' ') },
    { label: 'Auth token', value: `${device.authToken.slice(0, 20)}…`, mono: true },
    { label: 'Created', value: new Date(session.createdAt).toLocaleString() },
  ];

  const handleEndSession = async () => {
    await ipc.sessions.end(session.id);
    addToast('Session ended', 'warning');
    onRefresh();
  };

  return (
    <div style={{ background: 'var(--bg)', borderTop: '1px solid var(--border)', padding: '12px 16px' }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 0, border: '1px solid var(--border)', borderRadius: 'var(--radius)', overflow: 'hidden', marginBottom: 10 }}>
        {cells.map((c, i) => (
          <div key={i} style={{ padding: '9px 13px', borderRight: (i + 1) % 3 !== 0 ? '1px solid var(--border)' : 'none', borderBottom: i < 3 ? '1px solid var(--border)' : 'none' }}>
            <div style={{ fontSize: 11, color: 'var(--muted)', marginBottom: 3 }}>{c.label}</div>
            <div style={{ fontSize: 12.5, fontFamily: c.mono ? 'var(--mono)' : 'inherit', color: 'var(--text)' }}>{c.value}</div>
          </div>
        ))}
      </div>
      <div className="row">
        <button className="btn btn-danger btn-sm" onClick={handleEndSession}>End session</button>
      </div>
    </div>
  );
}
