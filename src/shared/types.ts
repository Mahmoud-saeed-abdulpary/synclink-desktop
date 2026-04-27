// ─────────────────────────────────────────────────────────
// SyncLink Shared Types
// Used by: main process, server, renderer (via IPC/API)
// ─────────────────────────────────────────────────────────

// ── Device ──────────────────────────────────────────────

export type DeviceType = 'mobile' | 'tablet' | 'desktop' | 'unknown';

export interface Device {
  id: string;
  name: string;
  type: DeviceType;
  platform: string;     // iOS / Android / Windows / macOS
  userAgent: string;
  ipAddress: string;
  authToken: string;
  trustStatus: TrustStatus;
  lastSeen: number;     // unix ms
  createdAt: number;
  sessionId: string | null;
  avatar: string | null;
}

export type TrustStatus = 'trusted' | 'pending' | 'revoked' | 'blocked';

// ── Pairing ──────────────────────────────────────────────

export interface PairingToken {
  token: string;
  expiresAt: number;
  used: boolean;
  createdAt: number;
}

export interface PairingQRData {
  url: string;
  token: string;
  host: string;
  port: number;
  expiresAt: number;
  qrDataUrl: string;    // base64 PNG
}

// ── Session ──────────────────────────────────────────────

export type SessionStatus = 'active' | 'paused' | 'disconnected' | 'ended' | 'blocked';

export interface Session {
  id: string;
  deviceId: string;
  name: string;
  status: SessionStatus;
  savePath: string;
  permissions: SessionPermissions;
  passwordEnabled: boolean;
  passwordHash: string | null;
  passwordMode: PasswordMode;
  rememberPassword: boolean;
  connectionState: ConnectionState;
  lastSyncAt: number | null;
  expiresAt: number | null;
  heartbeatAt: number | null;
  createdAt: number;
  updatedAt: number;
}

export type PasswordMode = 'none' | 'once' | 'always';
export type ConnectionState = 'connected' | 'disconnected' | 'reconnecting';

// ── Permissions ──────────────────────────────────────────

export type DirectionMode = 'bidirectional' | 'mobile_to_pc' | 'pc_to_mobile' | 'restricted';

export interface SessionPermissions {
  direction: DirectionMode;
  allowRemoteBrowsing: boolean;
  allowUploadToPC: boolean;
  allowDownloadFromPC: boolean;
  allowDelete: boolean;
  allowRename: boolean;
  allowOverwrite: boolean;
  requireApprovalBeforeReceive: boolean;
  allowFolderBrowsing: boolean;
  allowMediaPreview: boolean;
}

export const DEFAULT_PERMISSIONS: SessionPermissions = {
  direction: 'bidirectional',
  allowRemoteBrowsing: true,
  allowUploadToPC: true,
  allowDownloadFromPC: true,
  allowDelete: false,
  allowRename: false,
  allowOverwrite: true,
  requireApprovalBeforeReceive: false,
  allowFolderBrowsing: true,
  allowMediaPreview: true,
};

// ── Transfer ──────────────────────────────────────────────

export type TransferStatus =
  | 'queued'
  | 'running'
  | 'paused'
  | 'failed'
  | 'completed'
  | 'cancelled'
  | 'interrupted'
  | 'resuming';

export type TransferDirection = 'upload' | 'download'; // relative to PC

export interface Transfer {
  id: string;
  sessionId: string;
  deviceId: string;
  direction: TransferDirection;
  fileName: string;
  filePath: string;        // absolute path on PC
  fileSize: number;        // bytes
  fileHash: string | null; // sha256 of full file
  mimeType: string;
  status: TransferStatus;
  priority: number;        // 0 = normal, higher = higher priority
  chunkSize: number;       // bytes per chunk
  totalChunks: number;
  completedChunks: number;
  chunkMap: string;        // JSON: Record<number, ChunkState>
  bytesTransferred: number;
  transferSpeed: number;   // bytes/s
  estimatedTimeRemaining: number; // seconds
  progressPercent: number;
  errorMessage: string | null;
  startedAt: number | null;
  completedAt: number | null;
  createdAt: number;
  updatedAt: number;
}

export type ChunkState = 'pending' | 'uploading' | 'done' | 'failed';

export interface ChunkMap {
  [chunkIndex: number]: ChunkState;
}

export interface TransferJob {
  transferId: string;
  chunkIndex: number;
  chunkSize: number;
  offset: number;        // byte offset in file
  data: Buffer;
  checksum: string;      // sha256 of chunk data
}

// ── Shared Folders ──────────────────────────────────────

export interface SharedFolder {
  id: string;
  path: string;
  label: string;
  permissions: FolderPermission;
  sessionIds: string[];   // empty = all sessions
  createdAt: number;
}

export type FolderPermission = 'browse' | 'upload' | 'download' | 'full';

// ── Notifications ────────────────────────────────────────

export type NotificationType =
  | 'transfer_started'
  | 'transfer_completed'
  | 'transfer_failed'
  | 'transfer_paused'
  | 'transfer_resumed'
  | 'device_connected'
  | 'device_disconnected'
  | 'session_expired'
  | 'approval_required';

export interface AppNotification {
  id: string;
  type: NotificationType;
  title: string;
  body: string;
  deviceId: string | null;
  transferId: string | null;
  sessionId: string | null;
  read: boolean;
  createdAt: number;
}

// ── Settings ────────────────────────────────────────────

export interface AppSettings {
  // General
  theme: 'dark' | 'light' | 'system';
  language: string;
  launchAtStartup: boolean;
  minimizeToTray: boolean;

  // Server
  serverPort: number;
  serverHost: string;

  // Transfers
  maxParallelTransfers: number;
  chunkSizeBytes: number;
  bandwidthLimitBytesPerSec: number | null; // null = unlimited
  checksumVerification: boolean;
  autoResume: boolean;

  // Storage
  defaultSavePath: string;
  autoSortByType: boolean;
  overwriteMode: 'ask' | 'overwrite' | 'suffix';

  // Notifications
  notifyTransferComplete: boolean;
  notifyTransferFailed: boolean;
  notifyTransferPaused: boolean;
  notifyDeviceConnected: boolean;
  notifyDeviceDisconnected: boolean;
  notifySessionExpired: boolean;
  notifyApprovalRequired: boolean;
  soundAlerts: boolean;

  // Security
  encryptionEnabled: boolean;
  pinLockEnabled: boolean;
  pinHash: string | null;
  autoLockMinutes: number | null;
  defaultPasswordMode: PasswordMode;
  requirePasswordBeforeFileAccess: boolean;
  requirePairingPassword: boolean;
  pairingPasswordHash: string | null;
  sessionTimeoutMinutes: number | null;

  // Advanced
  debugLogsEnabled: boolean;
}

export const DEFAULT_SETTINGS: AppSettings = {
  theme: 'dark',
  language: 'en',
  launchAtStartup: false,
  minimizeToTray: true,
  serverPort: 3847,
  serverHost: '0.0.0.0',
  maxParallelTransfers: 3,
  chunkSizeBytes: 1024 * 1024,        // 1 MB
  bandwidthLimitBytesPerSec: null,
  checksumVerification: true,
  autoResume: true,
  defaultSavePath: '',
  autoSortByType: false,
  overwriteMode: 'ask',
  notifyTransferComplete: true,
  notifyTransferFailed: true,
  notifyTransferPaused: false,
  notifyDeviceConnected: true,
  notifyDeviceDisconnected: false,
  notifySessionExpired: true,
  notifyApprovalRequired: true,
  soundAlerts: true,
  encryptionEnabled: true,
  pinLockEnabled: false,
  pinHash: null,
  autoLockMinutes: null,
  defaultPasswordMode: 'none',
  requirePasswordBeforeFileAccess: false,
  requirePairingPassword: false,
  pairingPasswordHash: null,
  sessionTimeoutMinutes: null,
  debugLogsEnabled: false,
};

// ── WebSocket Messages ───────────────────────────────────

export type WSMessageType =
  | 'session:heartbeat'
  | 'session:state'
  | 'transfer:progress'
  | 'transfer:state'
  | 'transfer:chunk_ack'
  | 'transfer:approval_request'
  | 'transfer:approval_response'
  | 'device:info'
  | 'error';

export interface WSMessage<T = unknown> {
  type: WSMessageType;
  payload: T;
  sessionId: string;
  timestamp: number;
}

// ── IPC Channels ────────────────────────────────────────

export const IPC = {
  // Pairing
  PAIRING_GENERATE_QR: 'pairing:generate-qr',
  PAIRING_GET_URL: 'pairing:get-url',
  PAIRING_REVOKE_TOKEN: 'pairing:revoke-token',

  // Devices
  DEVICES_LIST: 'devices:list',
  DEVICES_GET: 'devices:get',
  DEVICES_REVOKE: 'devices:revoke',
  DEVICES_RENAME: 'devices:rename',
  DEVICES_BLOCK: 'devices:block',

  // Sessions
  SESSIONS_LIST: 'sessions:list',
  SESSIONS_GET: 'sessions:get',
  SESSIONS_PAUSE: 'sessions:pause',
  SESSIONS_RESUME: 'sessions:resume',
  SESSIONS_END: 'sessions:end',
  SESSIONS_RENAME: 'sessions:rename',
  SESSIONS_SET_SAVE_PATH: 'sessions:set-save-path',
  SESSIONS_SET_PERMISSIONS: 'sessions:set-permissions',
  SESSIONS_SET_PASSWORD: 'sessions:set-password',
  SESSIONS_REMOVE_PASSWORD: 'sessions:remove-password',

  // Transfers
  TRANSFERS_LIST: 'transfers:list',
  TRANSFERS_GET: 'transfers:get',
  TRANSFERS_PAUSE: 'transfers:pause',
  TRANSFERS_RESUME: 'transfers:resume',
  TRANSFERS_CANCEL: 'transfers:cancel',
  TRANSFERS_RETRY: 'transfers:retry',
  TRANSFERS_SEND: 'transfers:send',
  TRANSFERS_APPROVE: 'transfers:approve',
  TRANSFERS_DENY: 'transfers:deny',

  // Shared Folders
  SHARED_LIST: 'shared:list',
  SHARED_ADD: 'shared:add',
  SHARED_REMOVE: 'shared:remove',
  SHARED_UPDATE: 'shared:update',

  // Settings
  SETTINGS_GET: 'settings:get',
  SETTINGS_SET: 'settings:set',
  SETTINGS_RESET: 'settings:reset',
  SETTINGS_EXPORT: 'settings:export',

  // Notifications
  NOTIFICATIONS_LIST: 'notifications:list',
  NOTIFICATIONS_MARK_READ: 'notifications:mark-read',
  NOTIFICATIONS_CLEAR: 'notifications:clear',

  // System
  SYSTEM_GET_LOCAL_IP: 'system:get-local-ip',
  SYSTEM_OPEN_PATH: 'system:open-path',
  SYSTEM_CHOOSE_DIRECTORY: 'system:choose-directory',
  SYSTEM_GET_DISK_USAGE: 'system:get-disk-usage',

  // Events (main → renderer)
  EVENT_DEVICE_CONNECTED: 'event:device-connected',
  EVENT_DEVICE_DISCONNECTED: 'event:device-disconnected',
  EVENT_TRANSFER_PROGRESS: 'event:transfer-progress',
  EVENT_TRANSFER_STATE: 'event:transfer-state',
  EVENT_SESSION_STATE: 'event:session-state',
  EVENT_NOTIFICATION: 'event:notification',
  EVENT_APPROVAL_REQUEST: 'event:approval-request',
} as const;

// ── API Response types ──────────────────────────────────

export interface ApiResponse<T = unknown> {
  success: boolean;
  data?: T;
  error?: string;
  code?: string;
}

export function ok<T>(data: T): ApiResponse<T> {
  return { success: true, data };
}

export function err(error: string, code?: string): ApiResponse<never> {
  return { success: false, error, code };
}
