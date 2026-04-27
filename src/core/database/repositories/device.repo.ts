import { getDb, now } from '../db';
import type { Device, TrustStatus } from '../../../shared/types';

// ── Row ↔ Domain mapping ─────────────────────────────────

interface DeviceRow {
  id: string;
  name: string;
  type: string;
  platform: string;
  user_agent: string;
  ip_address: string;
  auth_token: string;
  trust_status: string;
  last_seen: number;
  created_at: number;
  session_id: string | null;
  avatar: string | null;
}

function rowToDevice(row: DeviceRow): Device {
  return {
    id: row.id,
    name: row.name,
    type: row.type as Device['type'],
    platform: row.platform,
    userAgent: row.user_agent,
    ipAddress: row.ip_address,
    authToken: row.auth_token,
    trustStatus: row.trust_status as TrustStatus,
    lastSeen: row.last_seen,
    createdAt: row.created_at,
    sessionId: row.session_id,
    avatar: row.avatar,
  };
}

// ── DeviceRepository ─────────────────────────────────────

export class DeviceRepository {
  findAll(): Device[] {
    const rows = getDb()
      .prepare('SELECT * FROM devices ORDER BY last_seen DESC')
      .all() as DeviceRow[];
    return rows.map(rowToDevice);
  }

  findById(id: string): Device | null {
    const row = getDb()
      .prepare('SELECT * FROM devices WHERE id = ?')
      .get(id) as DeviceRow | undefined;
    return row ? rowToDevice(row) : null;
  }

  findByAuthToken(token: string): Device | null {
    const row = getDb()
      .prepare('SELECT * FROM devices WHERE auth_token = ?')
      .get(token) as DeviceRow | undefined;
    return row ? rowToDevice(row) : null;
  }

  findTrusted(): Device[] {
    const rows = getDb()
      .prepare("SELECT * FROM devices WHERE trust_status = 'trusted' ORDER BY last_seen DESC")
      .all() as DeviceRow[];
    return rows.map(rowToDevice);
  }

  insert(device: Device): Device {
    getDb().prepare(`
      INSERT INTO devices (
        id, name, type, platform, user_agent, ip_address,
        auth_token, trust_status, last_seen, created_at, session_id, avatar
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      device.id,
      device.name,
      device.type,
      device.platform,
      device.userAgent,
      device.ipAddress,
      device.authToken,
      device.trustStatus,
      device.lastSeen,
      device.createdAt,
      device.sessionId,
      device.avatar,
    );
    return device;
  }

  updateLastSeen(id: string, ipAddress?: string): void {
    getDb().prepare(`
      UPDATE devices SET last_seen = ?, ip_address = COALESCE(?, ip_address)
      WHERE id = ?
    `).run(now(), ipAddress ?? null, id);
  }

  updateTrustStatus(id: string, status: TrustStatus): void {
    getDb().prepare('UPDATE devices SET trust_status = ? WHERE id = ?')
      .run(status, id);
  }

  updateName(id: string, name: string): void {
    getDb().prepare('UPDATE devices SET name = ? WHERE id = ?').run(name, id);
  }

  updateSessionId(id: string, sessionId: string | null): void {
    getDb().prepare('UPDATE devices SET session_id = ? WHERE id = ?')
      .run(sessionId, id);
  }

  delete(id: string): void {
    getDb().prepare('DELETE FROM devices WHERE id = ?').run(id);
  }

  count(): number {
    const row = getDb().prepare('SELECT COUNT(*) as n FROM devices').get() as { n: number };
    return row.n;
  }
}

export const deviceRepo = new DeviceRepository();
