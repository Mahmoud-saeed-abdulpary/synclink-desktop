import React, { useState, useEffect, useCallback } from 'react';
import { ipc } from '../lib/ipc';
import type { SharedFolder, FolderPermission } from '../../shared/types';
import type { ToastItem } from '../App';

interface Props {
  addToast: (msg: string, type?: ToastItem['type']) => void;
}

const PERM_LABELS: Record<FolderPermission, string> = {
  browse: 'Browse only',
  upload: 'Upload only',
  download: 'Download only',
  full: 'Full access',
};

const PERM_ICONS: Record<FolderPermission, string> = {
  browse: '👁',
  upload: '📤',
  download: '📥',
  full: '🔄',
};

export function SharedFilesPage({ addToast }: Props) {
  const [folders, setFolders] = useState<SharedFolder[]>([]);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [newLabel, setNewLabel] = useState('');
  const [newPerms, setNewPerms] = useState<FolderPermission>('full');

  const load = useCallback(async () => {
    try {
      const data = await ipc.shared.list();
      setFolders(data);
    } catch {
      addToast('Failed to load shared folders', 'danger');
    } finally {
      setLoading(false);
    }
  }, [addToast]);

  useEffect(() => { load(); }, [load]);

  const handleAdd = async () => {
    const dir = await ipc.system.chooseDirectory();
    if (!dir) return;
    const label = newLabel.trim() || dir.split('/').pop() || dir;
    try {
      await ipc.shared.add(dir, label, newPerms);
      addToast('Folder added', 'success');
      setNewLabel('');
      load();
    } catch (e: unknown) {
      addToast((e as Error).message || 'Failed to add folder', 'danger');
    }
  };

  const handleRemove = async (id: string, path: string) => {
    if (!confirm(`Remove "${path}" from shared folders?`)) return;
    await ipc.shared.remove(id);
    addToast('Folder removed', 'info');
    load();
  };

  const handleUpdatePerms = async (id: string, permissions: FolderPermission) => {
    await ipc.shared.update(id, { permissions });
    addToast('Permissions updated', 'success');
    load();
  };

  const openInExplorer = (path: string) => {
    ipc.system.openPath(path);
  };

  if (loading) return <div className="muted" style={{ padding: 20 }}>Loading…</div>;

  return (
    <div>
      {/* Add folder row */}
      <div className="panel" style={{ marginBottom: 18 }}>
        <div className="panel-head">Add shared folder</div>
        <div style={{ padding: '12px 15px', display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <input
            className="inp"
            style={{ flex: 1, minWidth: 180 }}
            placeholder="Label (optional)"
            value={newLabel}
            onChange={(e) => setNewLabel(e.target.value)}
          />
          <select
            className="sel"
            value={newPerms}
            onChange={(e) => setNewPerms(e.target.value as FolderPermission)}
          >
            {(Object.keys(PERM_LABELS) as FolderPermission[]).map((p) => (
              <option key={p} value={p}>{PERM_LABELS[p]}</option>
            ))}
          </select>
          <button className="btn btn-primary btn-sm" onClick={handleAdd}>
            <svg viewBox="0 0 13 13"><path d="M6.5 1v12M1 6.5h12"/></svg>
            Choose folder…
          </button>
        </div>
      </div>

      <div className="section">
        <div className="section-header">
          <span className="section-title">Shared Folders</span>
          <span className="muted" style={{ fontSize: 12 }}>{folders.length} folders</span>
        </div>

        {folders.length === 0 ? (
          <div className="empty-state">
            <svg viewBox="0 0 36 36">
              <path d="M4 8a2 2 0 012-2h7l4 4h13a2 2 0 012 2v14a2 2 0 01-2 2H6a2 2 0 01-2-2V8z"/>
            </svg>
            <p>No folders shared. Add one above to let mobile devices browse files.</p>
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Folder</th>
                  <th>Path</th>
                  <th>Permissions</th>
                  <th>Sessions</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {folders.map((f) => (
                  <tr key={f.id}>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <span style={{ fontSize: 18 }}>📁</span>
                        <span style={{ fontWeight: 500 }}>{f.label}</span>
                      </div>
                    </td>
                    <td className="td-mono" style={{ maxWidth: 260, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {f.path}
                    </td>
                    <td>
                      <select
                        className="sel"
                        value={f.permissions}
                        onChange={(e) => handleUpdatePerms(f.id, e.target.value as FolderPermission)}
                      >
                        {(Object.keys(PERM_LABELS) as FolderPermission[]).map((p) => (
                          <option key={p} value={p}>{PERM_ICONS[p]} {PERM_LABELS[p]}</option>
                        ))}
                      </select>
                    </td>
                    <td className="td-dim">
                      {f.sessionIds.length === 0 ? 'All sessions' : `${f.sessionIds.length} session(s)`}
                    </td>
                    <td>
                      <div className="td-actions">
                        <button className="btn btn-ghost btn-sm" onClick={() => openInExplorer(f.path)}>
                          Open
                        </button>
                        <button className="btn btn-danger btn-sm" onClick={() => handleRemove(f.id, f.path)}>
                          Remove
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="info-note">
        Shared folders are browseable by connected devices according to their session permissions.
        Files outside shared folders are never exposed.
      </div>
    </div>
  );
}
