import React, { useState, useEffect, useCallback } from 'react';
import { ipc } from '../lib/ipc';
import type { Session, SessionPermissions, DirectionMode, PasswordMode } from '../../shared/types';
import type { ToastItem } from '../App';

interface Props {
  addToast: (msg: string, type?: ToastItem['type']) => void;
}

const DIRECTION_LABELS: Record<DirectionMode, string> = {
  bidirectional: '↔ Bidirectional',
  mobile_to_pc: '↑ Mobile → PC',
  pc_to_mobile: '↓ PC → Mobile',
  restricted: '🔒 Restricted',
};

export function SessionsPage({ addToast }: Props) {
  const [sessions, setSessions] = useState<Session[]>([]);
  const [loading, setLoading] = useState(true);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<Record<string, 'permissions' | 'password' | 'storage'>>({});

  const load = useCallback(async () => {
    try {
      const data = await ipc.sessions.list();
      setSessions(data);
    } catch {
      addToast('Failed to load sessions', 'danger');
    } finally {
      setLoading(false);
    }
  }, [addToast]);

  useEffect(() => {
    load();
    const removeS = ipc.on.sessionState(() => load());
    return () => removeS();
  }, [load]);

  const handlePause = async (id: string) => {
    await ipc.sessions.pause(id);
    addToast('Session paused', 'warning');
    load();
  };

  const handleResume = async (id: string) => {
    await ipc.sessions.resume(id);
    addToast('Session resumed', 'success');
    load();
  };

  const handleEnd = async (id: string, name: string) => {
    if (!confirm(`End session "${name}"?`)) return;
    await ipc.sessions.end(id);
    addToast('Session ended', 'warning');
    load();
  };

  const tabFor = (id: string) => activeTab[id] ?? 'permissions';
  const setTab = (id: string, tab: typeof activeTab[string]) =>
    setActiveTab((prev) => ({ ...prev, [id]: tab }));

  if (loading) return <div className="muted" style={{ padding: 20 }}>Loading sessions…</div>;

  return (
    <div>
      <div className="section">
        <div className="section-header">
          <span className="section-title">Sessions</span>
          <span className="muted" style={{ fontSize: 12 }}>
            {sessions.filter((s) => s.status === 'active').length} active · {sessions.length} total
          </span>
        </div>

        {sessions.length === 0 ? (
          <div className="empty-state">
            <svg viewBox="0 0 36 36"><path d="M4 8h28M4 18h20M4 28h24"/><circle cx="28" cy="18" r="5"/></svg>
            <p>No sessions. Pair a device to create one.</p>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
            {sessions.map((s) => {
              const isExpanded = expandedId === s.id;
              return (
                <div key={s.id} className="panel" style={{ marginBottom: 8 }}>
                  {/* Session header row */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '11px 15px' }}>
                    <div className={`dot ${s.status === 'active' ? 'dot-green' : s.status === 'paused' ? 'dot-yellow' : 'dot-gray'}`} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 500, fontSize: 13 }}>{s.name}</div>
                      <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 1, fontFamily: 'var(--mono)' }}>
                        {s.id.slice(0, 16)}…
                      </div>
                    </div>
                    <span className={`badge badge-${s.status}`}>{s.status}</span>
                    <span className="dir-badge">{DIRECTION_LABELS[s.permissions.direction]}</span>
                    {s.passwordEnabled && (
                      <span className="badge" style={{ color: 'var(--warning)', background: 'rgba(210,153,34,.1)', borderColor: 'rgba(210,153,34,.25)' }}>
                        🔒 Password
                      </span>
                    )}
                    <div className="row" style={{ gap: 5, flexShrink: 0 }}>
                      {s.status === 'active' && (
                        <button className="btn btn-ghost btn-sm" onClick={() => handlePause(s.id)}>Pause</button>
                      )}
                      {s.status === 'paused' && (
                        <button className="btn btn-sm" onClick={() => handleResume(s.id)}>Resume</button>
                      )}
                      <button
                        className="btn btn-sm"
                        onClick={() => setExpandedId(isExpanded ? null : s.id)}
                      >
                        {isExpanded ? 'Close' : 'Manage'}
                      </button>
                      <button className="btn btn-danger btn-sm" onClick={() => handleEnd(s.id, s.name)}>End</button>
                    </div>
                  </div>

                  {/* Expanded panel */}
                  {isExpanded && (
                    <div style={{ borderTop: '1px solid var(--border)' }}>
                      {/* Tabs */}
                      <div style={{ display: 'flex', borderBottom: '1px solid var(--border)', background: 'var(--bg)' }}>
                        {(['permissions', 'password', 'storage'] as const).map((tab) => (
                          <button
                            key={tab}
                            onClick={() => setTab(s.id, tab)}
                            style={{
                              padding: '8px 16px',
                              border: 'none',
                              borderBottom: tabFor(s.id) === tab ? '2px solid var(--primary)' : '2px solid transparent',
                              background: 'none',
                              color: tabFor(s.id) === tab ? 'var(--text)' : 'var(--muted)',
                              fontSize: 12.5,
                              cursor: 'pointer',
                              fontFamily: 'var(--font)',
                              textTransform: 'capitalize',
                            }}
                          >
                            {tab}
                          </button>
                        ))}
                      </div>

                      {tabFor(s.id) === 'permissions' && (
                        <PermissionsTab session={s} addToast={addToast} onRefresh={load} />
                      )}
                      {tabFor(s.id) === 'password' && (
                        <PasswordTab session={s} addToast={addToast} onRefresh={load} />
                      )}
                      {tabFor(s.id) === 'storage' && (
                        <StorageTab session={s} addToast={addToast} onRefresh={load} />
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

// ── Permissions Tab ──────────────────────────────────────

function PermissionsTab({ session, addToast, onRefresh }: { session: Session; addToast: (m: string, t?: ToastItem['type']) => void; onRefresh: () => void }) {
  const [perms, setPerms] = useState<SessionPermissions>({ ...session.permissions });
  const [saving, setSaving] = useState(false);

  const toggle = (key: keyof SessionPermissions) => {
    if (key === 'direction') return;
    setPerms((p) => ({ ...p, [key]: !p[key] }));
  };

  const save = async () => {
    setSaving(true);
    await ipc.sessions.setPermissions(session.id, perms);
    addToast('Permissions saved', 'success');
    onRefresh();
    setSaving(false);
  };

  const boolPerms: { key: keyof SessionPermissions; label: string }[] = [
    { key: 'allowRemoteBrowsing', label: 'Allow remote file browsing' },
    { key: 'allowUploadToPC', label: 'Allow upload to PC' },
    { key: 'allowDownloadFromPC', label: 'Allow download from PC' },
    { key: 'allowDelete', label: 'Allow delete requests' },
    { key: 'allowRename', label: 'Allow rename requests' },
    { key: 'allowOverwrite', label: 'Allow overwrite existing files' },
    { key: 'requireApprovalBeforeReceive', label: 'Require approval before receive' },
    { key: 'allowFolderBrowsing', label: 'Allow folder browsing' },
    { key: 'allowMediaPreview', label: 'Allow media preview' },
  ];

  return (
    <div style={{ padding: 16 }}>
      <div style={{ marginBottom: 14 }}>
        <div className="setting-label" style={{ marginBottom: 8 }}>Transfer direction</div>
        <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
          {(['bidirectional', 'mobile_to_pc', 'pc_to_mobile', 'restricted'] as DirectionMode[]).map((d) => (
            <label key={d} style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 12.5, cursor: 'pointer' }}>
              <input
                type="radio"
                name={`dir-${session.id}`}
                checked={perms.direction === d}
                onChange={() => setPerms((p) => ({ ...p, direction: d }))}
              />
              {DIRECTION_LABELS[d]}
            </label>
          ))}
        </div>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', border: '1px solid var(--border)', borderRadius: 'var(--radius)', overflow: 'hidden' }}>
        {boolPerms.map((p, i) => (
          <div
            key={p.key}
            className="row"
            style={{
              padding: '9px 13px',
              borderBottom: i < boolPerms.length - 2 ? '1px solid var(--border)' : 'none',
              borderRight: i % 2 === 0 ? '1px solid var(--border)' : 'none',
              gap: 8, cursor: 'pointer',
            }}
            onClick={() => toggle(p.key)}
          >
            <Checkbox checked={!!perms[p.key]} />
            <span style={{ fontSize: 12.5 }}>{p.label}</span>
          </div>
        ))}
      </div>
      <div style={{ marginTop: 12, display: 'flex', justifyContent: 'flex-end' }}>
        <button className="btn btn-primary btn-sm" onClick={save} disabled={saving}>
          {saving ? 'Saving…' : 'Save permissions'}
        </button>
      </div>
    </div>
  );
}

// ── Password Tab ─────────────────────────────────────────

function PasswordTab({ session, addToast, onRefresh }: { session: Session; addToast: (m: string, t?: ToastItem['type']) => void; onRefresh: () => void }) {
  const [enabled, setEnabled] = useState(session.passwordEnabled);
  const [password, setPassword] = useState('');
  const [mode, setMode] = useState<PasswordMode>(session.passwordMode);
  const [remember, setRemember] = useState(session.rememberPassword);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setSaving(true);
    if (enabled && password) {
      await ipc.sessions.setPassword(session.id, password, mode, remember);
      addToast('Session password set', 'success');
    } else if (!enabled) {
      await ipc.sessions.removePassword(session.id);
      addToast('Password removed', 'info');
    }
    onRefresh();
    setSaving(false);
  };

  return (
    <div style={{ padding: 16 }}>
      <div className="setting-row" style={{ padding: '8px 0', borderBottom: 'none' }}>
        <div>
          <div className="setting-label">Enable session password</div>
          <div className="setting-desc">Require password to access this session</div>
        </div>
        <div className="toggle" style={{ cursor: 'pointer' }} onClick={() => setEnabled((e) => !e)}>
          <div className={`toggle ${enabled ? 'on' : ''}`} onClick={() => setEnabled((e) => !e)} />
        </div>
      </div>

      {enabled && (
        <>
          <div style={{ marginTop: 14 }}>
            <div className="label" style={{ display: 'block', fontSize: 12.5, color: 'var(--muted)', marginBottom: 5 }}>
              {session.passwordEnabled ? 'New password (leave blank to keep current)' : 'Set password'}
            </div>
            <input
              type="password"
              className="inp"
              placeholder="Enter password…"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>

          <div style={{ marginTop: 14 }}>
            <div className="setting-label" style={{ marginBottom: 8 }}>Password mode</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {([
                ['none', 'Passwordless (trusted device connects directly)'],
                ['once', 'Required once (first connection only)'],
                ['always', 'Required every connection'],
              ] as [PasswordMode, string][]).map(([val, label]) => (
                <label key={val} style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 12.5, cursor: 'pointer' }}>
                  <input type="radio" name={`mode-${session.id}`} checked={mode === val} onChange={() => setMode(val)} />
                  {label}
                </label>
              ))}
            </div>
          </div>

          <div className="row" style={{ marginTop: 12, cursor: 'pointer' }} onClick={() => setRemember((r) => !r)}>
            <Checkbox checked={remember} />
            <span style={{ fontSize: 12.5 }}>Remember password on trusted device</span>
          </div>
        </>
      )}

      <div style={{ marginTop: 14, display: 'flex', justifyContent: 'flex-end' }}>
        <button className="btn btn-primary btn-sm" onClick={save} disabled={saving}>
          {saving ? 'Saving…' : 'Save'}
        </button>
      </div>
    </div>
  );
}

// ── Storage Tab ──────────────────────────────────────────

function StorageTab({ session, addToast, onRefresh }: { session: Session; addToast: (m: string, t?: ToastItem['type']) => void; onRefresh: () => void }) {
  const [path, setPath] = useState(session.savePath);
  const [saving, setSaving] = useState(false);

  const browse = async () => {
    const dir = await ipc.system.chooseDirectory();
    if (dir) setPath(dir);
  };

  const save = async () => {
    if (!path.trim()) return;
    setSaving(true);
    await ipc.sessions.setSavePath(session.id, path.trim());
    addToast('Save path updated', 'success');
    onRefresh();
    setSaving(false);
  };

  return (
    <div style={{ padding: 16 }}>
      <div className="setting-label" style={{ marginBottom: 6 }}>Upload save path</div>
      <div style={{ display: 'flex', gap: 8 }}>
        <input className="inp" value={path} onChange={(e) => setPath(e.target.value)} placeholder="/path/to/save" />
        <button className="btn btn-sm" onClick={browse} style={{ flexShrink: 0 }}>Browse…</button>
        <button className="btn btn-primary btn-sm" onClick={save} disabled={saving} style={{ flexShrink: 0 }}>
          {saving ? 'Saving…' : 'Save'}
        </button>
      </div>
      <div className="info-note" style={{ marginTop: 8 }}>
        Files uploaded from this device's mobile browser will be saved here.
      </div>
    </div>
  );
}

// ── Shared ────────────────────────────────────────────────

function Checkbox({ checked }: { checked: boolean }) {
  return (
    <div className={`chk ${checked ? 'on' : ''}`} style={{ flexShrink: 0 }}>
      {checked && (
        <svg viewBox="0 0 8 7" style={{ width: 8, height: 7, stroke: '#0d1117', strokeWidth: 1.8, fill: 'none' }}>
          <path d="M1 3.5L3 5.5L7 1.5" />
        </svg>
      )}
    </div>
  );
}
