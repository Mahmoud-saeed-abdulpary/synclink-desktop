import Database from 'better-sqlite3';
import path from 'path';
import fs from 'fs';
import { app } from 'electron';

let _db: Database.Database | null = null;

export function getDbPath(): string {
  const userDataPath = app ? app.getPath('userData') : path.join(process.cwd(), '.synclink-data');
  return path.join(userDataPath, 'synclink.db');
}

export function getDb(): Database.Database {
  if (!_db) {
    throw new Error('Database not initialized. Call initDb() first.');
  }
  return _db;
}

export function initDb(customPath?: string): Database.Database {
  const dbPath = customPath ?? getDbPath();
  const dir = path.dirname(dbPath);

  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  _db = new Database(dbPath, {
    verbose: process.env.DEBUG_DB === 'true' ? console.log : undefined,
  });

  // Performance pragmas
  _db.pragma('journal_mode = WAL');
  _db.pragma('synchronous = NORMAL');
  _db.pragma('foreign_keys = ON');
  _db.pragma('temp_store = MEMORY');
  _db.pragma('cache_size = -16000'); // 16MB cache

  applySchema(_db);
  return _db;
}

export function closeDb(): void {
  if (_db) {
    _db.close();
    _db = null;
  }
}

function applySchema(db: Database.Database): void {
  db.exec(SCHEMA_SQL);
  runMigrations(db);
}

// ── Schema ────────────────────────────────────────────────

const SCHEMA_SQL = `
-- Schema version tracking
CREATE TABLE IF NOT EXISTS schema_migrations (
  version     INTEGER PRIMARY KEY,
  applied_at  INTEGER NOT NULL DEFAULT (unixepoch('now') * 1000)
);

-- Devices: every paired browser/mobile device
CREATE TABLE IF NOT EXISTS devices (
  id            TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  type          TEXT NOT NULL DEFAULT 'unknown',
  platform      TEXT NOT NULL DEFAULT '',
  user_agent    TEXT NOT NULL DEFAULT '',
  ip_address    TEXT NOT NULL DEFAULT '',
  auth_token    TEXT NOT NULL UNIQUE,
  trust_status  TEXT NOT NULL DEFAULT 'pending',
  last_seen     INTEGER NOT NULL DEFAULT 0,
  created_at    INTEGER NOT NULL DEFAULT (unixepoch('now') * 1000),
  session_id    TEXT REFERENCES sessions(id) ON DELETE SET NULL,
  avatar        TEXT
);

-- Sessions: per-device isolated sessions
CREATE TABLE IF NOT EXISTS sessions (
  id                  TEXT PRIMARY KEY,
  device_id           TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  name                TEXT NOT NULL,
  status              TEXT NOT NULL DEFAULT 'disconnected',
  save_path           TEXT NOT NULL DEFAULT '',
  permissions         TEXT NOT NULL DEFAULT '{}',   -- JSON: SessionPermissions
  password_enabled    INTEGER NOT NULL DEFAULT 0,
  password_hash       TEXT,
  password_mode       TEXT NOT NULL DEFAULT 'none',
  remember_password   INTEGER NOT NULL DEFAULT 0,
  connection_state    TEXT NOT NULL DEFAULT 'disconnected',
  last_sync_at        INTEGER,
  expires_at          INTEGER,
  heartbeat_at        INTEGER,
  created_at          INTEGER NOT NULL DEFAULT (unixepoch('now') * 1000),
  updated_at          INTEGER NOT NULL DEFAULT (unixepoch('now') * 1000)
);

-- Pairing tokens: short-lived tokens for device pairing
CREATE TABLE IF NOT EXISTS pairing_tokens (
  token       TEXT PRIMARY KEY,
  expires_at  INTEGER NOT NULL,
  used        INTEGER NOT NULL DEFAULT 0,
  created_at  INTEGER NOT NULL DEFAULT (unixepoch('now') * 1000)
);

-- Transfers: all transfer jobs
CREATE TABLE IF NOT EXISTS transfers (
  id                        TEXT PRIMARY KEY,
  session_id                TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  device_id                 TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  direction                 TEXT NOT NULL,        -- 'upload' | 'download'
  file_name                 TEXT NOT NULL,
  file_path                 TEXT NOT NULL,
  file_size                 INTEGER NOT NULL DEFAULT 0,
  file_hash                 TEXT,
  mime_type                 TEXT NOT NULL DEFAULT '',
  status                    TEXT NOT NULL DEFAULT 'queued',
  priority                  INTEGER NOT NULL DEFAULT 0,
  chunk_size                INTEGER NOT NULL DEFAULT 1048576,
  total_chunks              INTEGER NOT NULL DEFAULT 0,
  completed_chunks          INTEGER NOT NULL DEFAULT 0,
  chunk_map                 TEXT NOT NULL DEFAULT '{}',   -- JSON: ChunkMap
  bytes_transferred         INTEGER NOT NULL DEFAULT 0,
  transfer_speed            INTEGER NOT NULL DEFAULT 0,
  estimated_time_remaining  INTEGER NOT NULL DEFAULT 0,
  progress_percent          REAL NOT NULL DEFAULT 0,
  error_message             TEXT,
  started_at                INTEGER,
  completed_at              INTEGER,
  created_at                INTEGER NOT NULL DEFAULT (unixepoch('now') * 1000),
  updated_at                INTEGER NOT NULL DEFAULT (unixepoch('now') * 1000)
);

-- Shared folders: PC folders exposed to mobile devices
CREATE TABLE IF NOT EXISTS shared_folders (
  id          TEXT PRIMARY KEY,
  path        TEXT NOT NULL UNIQUE,
  label       TEXT NOT NULL,
  permissions TEXT NOT NULL DEFAULT 'browse',
  session_ids TEXT NOT NULL DEFAULT '[]',   -- JSON: string[]
  created_at  INTEGER NOT NULL DEFAULT (unixepoch('now') * 1000)
);

-- Notifications log
CREATE TABLE IF NOT EXISTS notifications (
  id          TEXT PRIMARY KEY,
  type        TEXT NOT NULL,
  title       TEXT NOT NULL,
  body        TEXT NOT NULL,
  device_id   TEXT REFERENCES devices(id) ON DELETE SET NULL,
  transfer_id TEXT REFERENCES transfers(id) ON DELETE SET NULL,
  session_id  TEXT REFERENCES sessions(id) ON DELETE SET NULL,
  read        INTEGER NOT NULL DEFAULT 0,
  created_at  INTEGER NOT NULL DEFAULT (unixepoch('now') * 1000)
);

-- App settings (single row, always id=1)
CREATE TABLE IF NOT EXISTS settings (
  id    INTEGER PRIMARY KEY DEFAULT 1,
  data  TEXT NOT NULL DEFAULT '{}'  -- JSON: AppSettings
);

-- Audit / system logs
CREATE TABLE IF NOT EXISTS logs (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  level       TEXT NOT NULL DEFAULT 'info',
  category    TEXT NOT NULL DEFAULT 'system',
  message     TEXT NOT NULL,
  metadata    TEXT,    -- JSON
  created_at  INTEGER NOT NULL DEFAULT (unixepoch('now') * 1000)
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_devices_trust_status    ON devices(trust_status);
CREATE INDEX IF NOT EXISTS idx_devices_last_seen       ON devices(last_seen);
CREATE INDEX IF NOT EXISTS idx_sessions_device_id      ON sessions(device_id);
CREATE INDEX IF NOT EXISTS idx_sessions_status         ON sessions(status);
CREATE INDEX IF NOT EXISTS idx_transfers_session_id    ON transfers(session_id);
CREATE INDEX IF NOT EXISTS idx_transfers_status        ON transfers(status);
CREATE INDEX IF NOT EXISTS idx_transfers_created_at    ON transfers(created_at);
CREATE INDEX IF NOT EXISTS idx_notifications_read      ON notifications(read);
CREATE INDEX IF NOT EXISTS idx_notifications_created   ON notifications(created_at);
CREATE INDEX IF NOT EXISTS idx_logs_category           ON logs(category);
CREATE INDEX IF NOT EXISTS idx_logs_created_at         ON logs(created_at);
CREATE INDEX IF NOT EXISTS idx_pairing_tokens_expires  ON pairing_tokens(expires_at);
`;

// ── Migrations ───────────────────────────────────────────

interface Migration {
  version: number;
  up: (db: Database.Database) => void;
}

const MIGRATIONS: Migration[] = [
  // v1 — baseline (schema already applied above)
  {
    version: 1,
    up: (_db) => {
      // Initial schema is handled by SCHEMA_SQL, nothing extra needed
    },
  },
];

function runMigrations(db: Database.Database): void {
  const applied = db
    .prepare('SELECT version FROM schema_migrations')
    .all() as { version: number }[];
  const appliedVersions = new Set(applied.map((r) => r.version));

  const insertMigration = db.prepare(
    'INSERT INTO schema_migrations (version) VALUES (?)'
  );

  for (const migration of MIGRATIONS) {
    if (!appliedVersions.has(migration.version)) {
      const run = db.transaction(() => {
        migration.up(db);
        insertMigration.run(migration.version);
      });
      run();
      console.log(`[DB] Migration v${migration.version} applied`);
    }
  }
}

// ── Helpers ──────────────────────────────────────────────

export function now(): number {
  return Date.now();
}

export function dbLogger(level: string, category: string, message: string, metadata?: unknown): void {
  try {
    const db = getDb();
    db.prepare(
      'INSERT INTO logs (level, category, message, metadata) VALUES (?, ?, ?, ?)'
    ).run(level, category, message, metadata ? JSON.stringify(metadata) : null);
  } catch {
    // fail silently — logging should never crash
  }
}
