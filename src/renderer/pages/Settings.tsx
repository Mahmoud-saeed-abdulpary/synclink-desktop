import React, { useState, useEffect, useCallback } from 'react';
import { ipc } from '../lib/ipc';
import type { AppSettings } from '../../shared/types';
import { DEFAULT_SETTINGS } from '../../shared/types';
import type { ToastItem } from '../App';

interface Props {
  addToast: (msg: string, type?: ToastItem['type']) => void;
}

type SettingsTab = 'general' | 'devices' | 'transfers' | 'storage' | 'notifications' | 'security' | 'advanced';

const TABS: { id: SettingsTab; label: string }[] = [
  { id: 'general', label: 'General' },
  { id: 'devices', label: 'Devices' },
  { id: 'transfers', label: 'Transfers' },
  { id: 'storage', label: 'Storage' },
  { id: 'notifications', label: 'Notifications' },
  { id: 'security', label: 'Security' },
  { id: 'advanced', label: 'Advanced' },
];

export function SettingsPage({ addToast }: Props) {
  const [tab, setTab] = useState<SettingsTab>('general');
  const [settings, setSettings] = useState<AppSettings>({ ...DEFAULT_SETTINGS });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await ipc.settings.get();
      setSettings(data);
    } catch {
      addToast('Failed to load settings', 'danger');
    } finally {
      setLoading(false);
    }
  }, [addToast]);

  useEffect(() => { load(); }, [load]);

  const patch = (updates: Partial<AppSettings>) => {
    setSettings((s) => ({ ...s, ...updates }));
  };

  const save = async () => {
    setSaving(true);
    try {
      const saved = await ipc.settings.set(settings);
      setSettings(saved);
      addToast('Settings saved', 'success');
    } catch {
      addToast('Failed to save settings', 'danger');
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async () => {
    if (!confirm('Reset all settings to defaults?')) return;
    const defaults = await ipc.settings.reset();
    setSettings(defaults);
    addToast('Settings reset to defaults', 'info');
  };

  const handleExport = async () => {
    const result = await ipc.settings.export();
    if ((result as any).saved) addToast('Config exported', 'success');
  };

  const chooseSavePath = async () => {
    const dir = await ipc.system.chooseDirectory();
    if (dir) patch({ defaultSavePath: dir });
  };

  if (loading) return <div className="muted" style={{ padding: 20 }}>Loading settings…</div>;

  return (
    <div style={{ display: 'flex', gap: 0, minHeight: '100%' }}>
      {/* Side nav */}
      <div style={{ width: 160, borderRight: '1px solid var(--border)', flexShrink: 0, paddingTop: 4 }}>
        {TABS.map((t) => (
          <div
            key={t.id}
            onClick={() => setTab(t.id)}
            style={{
              padding: '7px 14px',
              fontSize: 13,
              cursor: 'pointer',
              color: tab === t.id ? 'var(--text)' : 'var(--muted)',
              background: tab === t.id ? 'var(--primary-bg)' : 'transparent',
              borderLeft: `2px solid ${tab === t.id ? 'var(--primary)' : 'transparent'}`,
              transition: 'color 100ms',
            }}
          >
            {t.label}
          </div>
        ))}
      </div>

      {/* Content */}
      <div style={{ flex: 1, padding: '0 20px 20px', overflowY: 'auto' }}>
        {tab === 'general' && (
          <SettingsSection title="General">
            <SettingRow label="Theme" desc="App appearance">
              <select className="sel" value={settings.theme} onChange={(e) => patch({ theme: e.target.value as AppSettings['theme'] })}>
                <option value="dark">Dark</option>
                <option value="light">Light</option>
                <option value="system">System</option>
              </select>
            </SettingRow>
            <SettingRow label="Language">
              <select className="sel" value={settings.language} onChange={(e) => patch({ language: e.target.value })}>
                <option value="en">English</option>
                <option value="ar">Arabic</option>
                <option value="fr">French</option>
              </select>
            </SettingRow>
            <SettingRow label="Launch at startup" desc="Start SyncLink when system boots">
              <Toggle on={settings.launchAtStartup} onToggle={() => patch({ launchAtStartup: !settings.launchAtStartup })} />
            </SettingRow>
            <SettingRow label="Minimize to tray on close" desc="Keep transfers running in background">
              <Toggle on={settings.minimizeToTray} onToggle={() => patch({ minimizeToTray: !settings.minimizeToTray })} />
            </SettingRow>
          </SettingsSection>
        )}

        {tab === 'devices' && (
          <SettingsSection title="Devices">
            <SettingRow label="Session timeout" desc="Auto-end sessions after inactivity">
              <select className="sel" value={settings.sessionTimeoutMinutes ?? ''} onChange={(e) => patch({ sessionTimeoutMinutes: e.target.value ? Number(e.target.value) : null })}>
                <option value="">Never</option>
                <option value="30">30 minutes</option>
                <option value="60">1 hour</option>
                <option value="240">4 hours</option>
                <option value="1440">24 hours</option>
              </select>
            </SettingRow>
            <SettingRow label="Require pairing password" desc="Devices must enter a code before pairing">
              <Toggle on={settings.requirePairingPassword} onToggle={() => patch({ requirePairingPassword: !settings.requirePairingPassword })} />
            </SettingRow>
            <SettingRow label="Default password mode" desc="Applied to newly created sessions">
              <select className="sel" value={settings.defaultPasswordMode} onChange={(e) => patch({ defaultPasswordMode: e.target.value as AppSettings['defaultPasswordMode'] })}>
                <option value="none">Passwordless</option>
                <option value="once">Required once</option>
                <option value="always">Required always</option>
              </select>
            </SettingRow>
          </SettingsSection>
        )}

        {tab === 'transfers' && (
          <SettingsSection title="Transfer Engine">
            <SettingRow label="Max parallel transfers">
              <select className="sel" value={settings.maxParallelTransfers} onChange={(e) => patch({ maxParallelTransfers: Number(e.target.value) })}>
                {[1, 2, 3, 5, 10].map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </SettingRow>
            <SettingRow label="Chunk size" desc="Size of each resumable chunk">
              <select className="sel" value={settings.chunkSizeBytes} onChange={(e) => patch({ chunkSizeBytes: Number(e.target.value) })}>
                <option value={512 * 1024}>512 KB</option>
                <option value={1024 * 1024}>1 MB</option>
                <option value={4 * 1024 * 1024}>4 MB</option>
                <option value={8 * 1024 * 1024}>8 MB</option>
              </select>
            </SettingRow>
            <SettingRow label="Bandwidth limit">
              <select className="sel" value={settings.bandwidthLimitBytesPerSec ?? ''} onChange={(e) => patch({ bandwidthLimitBytesPerSec: e.target.value ? Number(e.target.value) : null })}>
                <option value="">Unlimited</option>
                <option value={10 * 1024 * 1024}>10 MB/s</option>
                <option value={5 * 1024 * 1024}>5 MB/s</option>
                <option value={2 * 1024 * 1024}>2 MB/s</option>
                <option value={1024 * 1024}>1 MB/s</option>
              </select>
            </SettingRow>
            <SettingRow label="Checksum verification" desc="Verify file integrity after transfer">
              <Toggle on={settings.checksumVerification} onToggle={() => patch({ checksumVerification: !settings.checksumVerification })} />
            </SettingRow>
            <SettingRow label="Auto-resume interrupted transfers">
              <Toggle on={settings.autoResume} onToggle={() => patch({ autoResume: !settings.autoResume })} />
            </SettingRow>
          </SettingsSection>
        )}

        {tab === 'storage' && (
          <SettingsSection title="Storage">
            <SettingRow label="Default save path" desc="Used when no per-session path is set">
              <div className="row">
                <span className="mono muted" style={{ maxWidth: 220, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {settings.defaultSavePath || '(not set)'}
                </span>
                <button className="btn btn-ghost btn-sm" onClick={chooseSavePath}>Change…</button>
              </div>
            </SettingRow>
            <SettingRow label="Auto-sort by file type" desc="Images, Videos, Documents subfolders">
              <Toggle on={settings.autoSortByType} onToggle={() => patch({ autoSortByType: !settings.autoSortByType })} />
            </SettingRow>
            <SettingRow label="Overwrite existing files">
              <select className="sel" value={settings.overwriteMode} onChange={(e) => patch({ overwriteMode: e.target.value as AppSettings['overwriteMode'] })}>
                <option value="ask">Ask each time</option>
                <option value="overwrite">Always overwrite</option>
                <option value="suffix">Always add suffix</option>
              </select>
            </SettingRow>
          </SettingsSection>
        )}

        {tab === 'notifications' && (
          <SettingsSection title="Notifications">
            {([
              ['notifyTransferComplete', 'Transfer completed'],
              ['notifyTransferFailed', 'Transfer failed'],
              ['notifyTransferPaused', 'Transfer paused / resumed'],
              ['notifyDeviceConnected', 'Device connected'],
              ['notifyDeviceDisconnected', 'Device disconnected'],
              ['notifySessionExpired', 'Session expired'],
              ['notifyApprovalRequired', 'Approval required'],
              ['soundAlerts', 'Sound alerts'],
            ] as [keyof AppSettings, string][]).map(([key, label]) => (
              <SettingRow key={key} label={label}>
                <Toggle on={!!settings[key]} onToggle={() => patch({ [key]: !settings[key] })} />
              </SettingRow>
            ))}
          </SettingsSection>
        )}

        {tab === 'security' && (
          <SettingsSection title="Security">
            <SettingRow label="Encrypt transfers (TLS)" desc="Encrypt all local network traffic">
              <Toggle on={settings.encryptionEnabled} onToggle={() => patch({ encryptionEnabled: !settings.encryptionEnabled })} />
            </SettingRow>
            <SettingRow label="App PIN lock" desc="Require PIN to open SyncLink">
              <Toggle on={settings.pinLockEnabled} onToggle={() => patch({ pinLockEnabled: !settings.pinLockEnabled })} />
            </SettingRow>
            <SettingRow label="Auto-lock after">
              <select className="sel" value={settings.autoLockMinutes ?? ''} onChange={(e) => patch({ autoLockMinutes: e.target.value ? Number(e.target.value) : null })}>
                <option value="">Never</option>
                <option value="5">5 minutes</option>
                <option value="15">15 minutes</option>
                <option value="30">30 minutes</option>
              </select>
            </SettingRow>
            <SettingRow label="Require password before file access">
              <Toggle on={settings.requirePasswordBeforeFileAccess} onToggle={() => patch({ requirePasswordBeforeFileAccess: !settings.requirePasswordBeforeFileAccess })} />
            </SettingRow>
          </SettingsSection>
        )}

        {tab === 'advanced' && (
          <SettingsSection title="Advanced">
            <SettingRow label="Server port" desc="Local HTTP + WebSocket server port">
              <input
                type="number"
                className="inp"
                style={{ width: 100 }}
                value={settings.serverPort}
                onChange={(e) => patch({ serverPort: Number(e.target.value) })}
                min={1024}
                max={65535}
              />
            </SettingRow>
            <SettingRow label="Debug logs" desc="Log detailed events to disk">
              <Toggle on={settings.debugLogsEnabled} onToggle={() => patch({ debugLogsEnabled: !settings.debugLogsEnabled })} />
            </SettingRow>
            <SettingRow label="Export configuration" desc="Save all settings as JSON">
              <button className="btn btn-sm" onClick={handleExport}>Export…</button>
            </SettingRow>
            <SettingRow label={<span className="danger-text">Reset all data</span>} desc="Removes all devices, sessions, and transfers">
              <button className="btn btn-danger btn-sm" onClick={handleReset}>Reset</button>
            </SettingRow>
          </SettingsSection>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 16 }}>
          <button className="btn btn-primary" onClick={save} disabled={saving}>
            {saving ? 'Saving…' : 'Save settings'}
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Sub-components ────────────────────────────────────────

function SettingsSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div style={{ paddingTop: 16 }}>
      <div style={{ fontSize: 13, fontWeight: 500, marginBottom: 10 }}>{title}</div>
      <div className="panel">
        {children}
      </div>
    </div>
  );
}

function SettingRow({ label, desc, children }: { label: React.ReactNode; desc?: string; children: React.ReactNode }) {
  return (
    <div className="setting-row">
      <div>
        <div className="setting-label">{label}</div>
        {desc && <div className="setting-desc">{desc}</div>}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
        {children}
      </div>
    </div>
  );
}

function Toggle({ on, onToggle }: { on: boolean; onToggle: () => void }) {
  return (
    <div
      onClick={onToggle}
      style={{
        width: 34, height: 19,
        background: on ? 'var(--primary)' : 'var(--surface3)',
        border: `1px solid ${on ? 'var(--primary)' : 'var(--border2)'}`,
        borderRadius: 10, position: 'relative', cursor: 'pointer',
        flexShrink: 0, transition: 'background 150ms, border-color 150ms',
      }}
    >
      <div style={{
        position: 'absolute', width: 13, height: 13, background: '#fff',
        borderRadius: '50%', top: 2, left: on ? 17 : 2, transition: 'left 150ms',
      }} />
    </div>
  );
}
