import { contextBridge, ipcRenderer } from 'electron';
import { IPC } from '../shared/types';

// ── Type-safe IPC bridge exposed to renderer ──────────────
// All renderer → main calls go through this bridge.
// No direct Node.js access in renderer.

const api = {
  // Pairing
  pairing: {
    generateQR: () => ipcRenderer.invoke(IPC.PAIRING_GENERATE_QR),
    getUrl: () => ipcRenderer.invoke(IPC.PAIRING_GET_URL),
    revokeToken: () => ipcRenderer.invoke(IPC.PAIRING_REVOKE_TOKEN),
  },

  // Devices
  devices: {
    list: () => ipcRenderer.invoke(IPC.DEVICES_LIST),
    get: (id: string) => ipcRenderer.invoke(IPC.DEVICES_GET, id),
    revoke: (id: string) => ipcRenderer.invoke(IPC.DEVICES_REVOKE, id),
    rename: (id: string, name: string) => ipcRenderer.invoke(IPC.DEVICES_RENAME, id, name),
    block: (id: string) => ipcRenderer.invoke(IPC.DEVICES_BLOCK, id),
  },

  // Sessions
  sessions: {
    list: () => ipcRenderer.invoke(IPC.SESSIONS_LIST),
    get: (id: string) => ipcRenderer.invoke(IPC.SESSIONS_GET, id),
    pause: (id: string) => ipcRenderer.invoke(IPC.SESSIONS_PAUSE, id),
    resume: (id: string) => ipcRenderer.invoke(IPC.SESSIONS_RESUME, id),
    end: (id: string) => ipcRenderer.invoke(IPC.SESSIONS_END, id),
    rename: (id: string, name: string) => ipcRenderer.invoke(IPC.SESSIONS_RENAME, id, name),
    setSavePath: (id: string, savePath: string) => ipcRenderer.invoke(IPC.SESSIONS_SET_SAVE_PATH, id, savePath),
    setPermissions: (id: string, perms: unknown) => ipcRenderer.invoke(IPC.SESSIONS_SET_PERMISSIONS, id, perms),
    setPassword: (id: string, pw: string, mode: string, remember: boolean) =>
      ipcRenderer.invoke(IPC.SESSIONS_SET_PASSWORD, id, pw, mode, remember),
    removePassword: (id: string) => ipcRenderer.invoke(IPC.SESSIONS_REMOVE_PASSWORD, id),
  },

  // Transfers
  transfers: {
    list: () => ipcRenderer.invoke(IPC.TRANSFERS_LIST),
    get: (id: string) => ipcRenderer.invoke(IPC.TRANSFERS_GET, id),
    pause: (id: string) => ipcRenderer.invoke(IPC.TRANSFERS_PAUSE, id),
    resume: (id: string) => ipcRenderer.invoke(IPC.TRANSFERS_RESUME, id),
    cancel: (id: string) => ipcRenderer.invoke(IPC.TRANSFERS_CANCEL, id),
    retry: (id: string) => ipcRenderer.invoke(IPC.TRANSFERS_RETRY, id),
    send: (sessionId: string, filePaths: string[]) =>
      ipcRenderer.invoke(IPC.TRANSFERS_SEND, sessionId, filePaths),
  },

  // Shared folders
  shared: {
    list: () => ipcRenderer.invoke(IPC.SHARED_LIST),
    add: (path: string, label: string, permissions: string) =>
      ipcRenderer.invoke(IPC.SHARED_ADD, path, label, permissions),
    remove: (id: string) => ipcRenderer.invoke(IPC.SHARED_REMOVE, id),
    update: (id: string, updates: unknown) => ipcRenderer.invoke(IPC.SHARED_UPDATE, id, updates),
  },

  // Settings
  settings: {
    get: () => ipcRenderer.invoke(IPC.SETTINGS_GET),
    set: (settings: unknown) => ipcRenderer.invoke(IPC.SETTINGS_SET, settings),
    reset: () => ipcRenderer.invoke(IPC.SETTINGS_RESET),
    export: () => ipcRenderer.invoke(IPC.SETTINGS_EXPORT),
  },

  // Notifications
  notifications: {
    list: () => ipcRenderer.invoke(IPC.NOTIFICATIONS_LIST),
    markRead: (ids: string[]) => ipcRenderer.invoke(IPC.NOTIFICATIONS_MARK_READ, ids),
    clear: () => ipcRenderer.invoke(IPC.NOTIFICATIONS_CLEAR),
  },

  // System
  system: {
    getLocalIp: () => ipcRenderer.invoke(IPC.SYSTEM_GET_LOCAL_IP),
    openPath: (p: string) => ipcRenderer.invoke(IPC.SYSTEM_OPEN_PATH, p),
    chooseDirectory: () => ipcRenderer.invoke(IPC.SYSTEM_CHOOSE_DIRECTORY),
    getDiskUsage: (p: string) => ipcRenderer.invoke(IPC.SYSTEM_GET_DISK_USAGE, p),
  },

  // Event subscriptions (main → renderer)
  on: {
    deviceConnected: (cb: (data: unknown) => void) => {
      ipcRenderer.on(IPC.EVENT_DEVICE_CONNECTED, (_e, data) => cb(data));
      return () => ipcRenderer.removeAllListeners(IPC.EVENT_DEVICE_CONNECTED);
    },
    deviceDisconnected: (cb: (data: unknown) => void) => {
      ipcRenderer.on(IPC.EVENT_DEVICE_DISCONNECTED, (_e, data) => cb(data));
      return () => ipcRenderer.removeAllListeners(IPC.EVENT_DEVICE_DISCONNECTED);
    },
    transferProgress: (cb: (data: unknown) => void) => {
      ipcRenderer.on(IPC.EVENT_TRANSFER_PROGRESS, (_e, data) => cb(data));
      return () => ipcRenderer.removeAllListeners(IPC.EVENT_TRANSFER_PROGRESS);
    },
    transferState: (cb: (data: unknown) => void) => {
      ipcRenderer.on(IPC.EVENT_TRANSFER_STATE, (_e, data) => cb(data));
      return () => ipcRenderer.removeAllListeners(IPC.EVENT_TRANSFER_STATE);
    },
    sessionState: (cb: (data: unknown) => void) => {
      ipcRenderer.on(IPC.EVENT_SESSION_STATE, (_e, data) => cb(data));
      return () => ipcRenderer.removeAllListeners(IPC.EVENT_SESSION_STATE);
    },
    notification: (cb: (data: unknown) => void) => {
      ipcRenderer.on(IPC.EVENT_NOTIFICATION, (_e, data) => cb(data));
      return () => ipcRenderer.removeAllListeners(IPC.EVENT_NOTIFICATION);
    },
    openPair: (cb: () => void) => {
      ipcRenderer.on('tray:open-pair', () => cb());
      return () => ipcRenderer.removeAllListeners('tray:open-pair');
    },
  },
};

contextBridge.exposeInMainWorld('synclink', api);

export type SynclinkAPI = typeof api;
