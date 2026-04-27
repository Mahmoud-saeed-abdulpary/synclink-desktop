import { getDb, now } from '../db';
import type { Session, SessionPermissions, SessionStatus, PasswordMode, ConnectionState, DEFAULT_PERMISSIONS } from '../../../shared/types';
import { DEFAULT_PERMISSIONS as DEF_PERM } from '../../../shared/types';

interface SessionRow {
  id: string;
  device_id: string;
  name: string;
  status: string;
  save_path: string;
  permissions: string;
  password_enabled: number;
  password_hash: string | null;
  password_mode: string;
  remember_password: number;
  connection_state: string;
  last_sync_at: number | null;
  expires_at: number | null;
  heartbeat_at: number | null;
  created_at: number;
  updated_at: number;
}

function rowToSession(row: SessionRow): Session {
  let permissions: SessionPermissions;
  try {
    permissions = JSON.parse(row.permissions);
  } catch {
    permissions = { ...DEF_PERM };
  }

  return {
    id: row.id,
    deviceId: row.device_id,
    name: row.name,
    status: row.status as SessionStatus,
    savePath: row.save_path,
    permissions,
    passwordEnabled: row.password_enabled === 1,
    passwordHash: row.password_hash,
    passwordMode: row.password_mode as PasswordMode,
    rememberPassword: row.remember_password === 1,
    connectionState: row.connection_state as ConnectionState,
    lastSyncAt: row.last_sync_at,
    expiresAt: row.expires_at,
    heartbeatAt: row.heartbeat_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export class SessionRepository {
  findAll(): Session[] {
    const rows = getDb()
      .prepare('SELECT * FROM sessions ORDER BY updated_at DESC')
      .all() as SessionRow[];
    return rows.map(rowToSession);
  }

  findById(id: string): Session | null {
    const row = getDb()
      .prepare('SELECT * FROM sessions WHERE id = ?')
      .get(id) as SessionRow | undefined;
    return row ? rowToSession(row) : null;
  }

  findByDeviceId(deviceId: string): Session | null {
    const row = getDb()
      .prepare('SELECT * FROM sessions WHERE device_id = ? ORDER BY updated_at DESC LIMIT 1')
      .get(deviceId) as SessionRow | undefined;
    return row ? rowToSession(row) : null;
  }

  findActive(): Session[] {
    const rows = getDb()
      .prepare("SELECT * FROM sessions WHERE status = 'active' ORDER BY updated_at DESC")
      .all() as SessionRow[];
    return rows.map(rowToSession);
  }

  insert(session: Session): Session {
    getDb().prepare(`
      INSERT INTO sessions (
        id, device_id, name, status, save_path, permissions,
        password_enabled, password_hash, password_mode, remember_password,
        connection_state, last_sync_at, expires_at, heartbeat_at,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      session.id,
      session.deviceId,
      session.name,
      session.status,
      session.savePath,
      JSON.stringify(session.permissions),
      session.passwordEnabled ? 1 : 0,
      session.passwordHash,
      session.passwordMode,
      session.rememberPassword ? 1 : 0,
      session.connectionState,
      session.lastSyncAt,
      session.expiresAt,
      session.heartbeatAt,
      session.createdAt,
      session.updatedAt,
    );
    return session;
  }

  updateStatus(id: string, status: SessionStatus): void {
    getDb().prepare(
      'UPDATE sessions SET status = ?, updated_at = ? WHERE id = ?'
    ).run(status, now(), id);
  }

  updateConnectionState(id: string, state: ConnectionState): void {
    getDb().prepare(
      'UPDATE sessions SET connection_state = ?, updated_at = ? WHERE id = ?'
    ).run(state, now(), id);
  }

  updateHeartbeat(id: string): void {
    const t = now();
    getDb().prepare(
      'UPDATE sessions SET heartbeat_at = ?, last_sync_at = ? WHERE id = ?'
    ).run(t, t, id);
  }

  updateName(id: string, name: string): void {
    getDb().prepare(
      'UPDATE sessions SET name = ?, updated_at = ? WHERE id = ?'
    ).run(name, now(), id);
  }

  updateSavePath(id: string, savePath: string): void {
    getDb().prepare(
      'UPDATE sessions SET save_path = ?, updated_at = ? WHERE id = ?'
    ).run(savePath, now(), id);
  }

  updatePermissions(id: string, permissions: SessionPermissions): void {
    getDb().prepare(
      'UPDATE sessions SET permissions = ?, updated_at = ? WHERE id = ?'
    ).run(JSON.stringify(permissions), now(), id);
  }

  updatePassword(
    id: string,
    enabled: boolean,
    hash: string | null,
    mode: PasswordMode,
    remember: boolean,
  ): void {
    getDb().prepare(`
      UPDATE sessions
      SET password_enabled = ?, password_hash = ?, password_mode = ?,
          remember_password = ?, updated_at = ?
      WHERE id = ?
    `).run(enabled ? 1 : 0, hash, mode, remember ? 1 : 0, now(), id);
  }

  delete(id: string): void {
    getDb().prepare('DELETE FROM sessions WHERE id = ?').run(id);
  }
}

export const sessionRepo = new SessionRepository();
