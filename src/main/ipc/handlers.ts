import { ipcMain, dialog, shell, app } from 'electron';
import type { BrowserWindow } from 'electron';
import os from 'os';
import fs from 'fs';
import path from 'path';

import { IPC } from '../../shared/types';
import type { AppSettings, SessionPermissions, PasswordMode } from '../../shared/types';

import { qrService } from '../../core/pairing/qr.service';
import { deviceRepo } from '../../core/database/repositories/device.repo';
import { sessionManager } from '../../core/session/session.manager';
import { transferEngine } from '../../core/transfer/transfer.engine';
import { queueManager } from '../../core/transfer/queue.manager';
import { sharedFilesService } from '../../core/shared-files/shared-files.service';
import { notificationService } from '../../core/notifications/notification.service';
import { settingsRepo } from '../../core/database/repositories/settings.repo';
import { getLocalIp } from '../../server/network';

export function registerIpcHandlers(win: BrowserWindow): void {

  // ── Pairing ─────────────────────────────────────────────
  ipcMain.handle(IPC.PAIRING_GENERATE_QR, async () => {
    const settings = settingsRepo.get();
    const qr = await qrService.generatePairingQR(settings);
    return qr;
  });

  ipcMain.handle(IPC.PAIRING_GET_URL, () => {
    const settings = settingsRepo.get();
    const ip = getLocalIp();
    return `http://${ip}:${settings.serverPort}/connect`;
  });

  ipcMain.handle(IPC.PAIRING_REVOKE_TOKEN, () => {
    qrService.revokeAllTokens();
    return { ok: true };
  });

  // ── Devices ─────────────────────────────────────────────
  ipcMain.handle(IPC.DEVICES_LIST, () => {
    return deviceRepo.findAll();
  });

  ipcMain.handle(IPC.DEVICES_GET, (_e, id: string) => {
    return deviceRepo.findById(id);
  });

  ipcMain.handle(IPC.DEVICES_REVOKE, (_e, id: string) => {
    deviceRepo.updateTrustStatus(id, 'revoked');
    const session = sessionManager.getByDeviceId(id);
    if (session) void sessionManager.endSession(session.id);
    return { ok: true };
  });

  ipcMain.handle(IPC.DEVICES_RENAME, (_e, id: string, name: string) => {
    deviceRepo.updateName(id, name.trim());
    return deviceRepo.findById(id);
  });

  ipcMain.handle(IPC.DEVICES_BLOCK, (_e, id: string) => {
    deviceRepo.updateTrustStatus(id, 'blocked');
    return { ok: true };
  });

  // ── Sessions ────────────────────────────────────────────
  ipcMain.handle(IPC.SESSIONS_LIST, () => {
    return sessionManager.getAll();
  });

  ipcMain.handle(IPC.SESSIONS_GET, (_e, id: string) => {
    return sessionManager.getById(id);
  });

  ipcMain.handle(IPC.SESSIONS_PAUSE, (_e, id: string) => {
    return sessionManager.pauseSession(id);
  });

  ipcMain.handle(IPC.SESSIONS_RESUME, (_e, id: string) => {
    return sessionManager.resumeSession(id);
  });

  ipcMain.handle(IPC.SESSIONS_END, (_e, id: string) => {
    return sessionManager.endSession(id);
  });

  ipcMain.handle(IPC.SESSIONS_RENAME, (_e, id: string, name: string) => {
    return sessionManager.renameSession(id, name);
  });

  ipcMain.handle(IPC.SESSIONS_SET_SAVE_PATH, (_e, id: string, savePath: string) => {
    return sessionManager.setSavePath(id, savePath);
  });

  ipcMain.handle(IPC.SESSIONS_SET_PERMISSIONS, (_e, id: string, permissions: SessionPermissions) => {
    return sessionManager.setPermissions(id, permissions);
  });

  ipcMain.handle(
    IPC.SESSIONS_SET_PASSWORD,
    (_e, id: string, password: string, mode: PasswordMode, remember: boolean) => {
      return sessionManager.setPassword(id, password, mode, remember);
    },
  );

  ipcMain.handle(IPC.SESSIONS_REMOVE_PASSWORD, (_e, id: string) => {
    sessionManager.removePassword(id);
    return { ok: true };
  });

  // ── Transfers ───────────────────────────────────────────
  ipcMain.handle(IPC.TRANSFERS_LIST, () => {
    return transferEngine.getAll();
  });

  ipcMain.handle(IPC.TRANSFERS_GET, (_e, id: string) => {
    return transferEngine.getById(id);
  });

  ipcMain.handle(IPC.TRANSFERS_PAUSE, (_e, id: string) => {
    queueManager.pause(id);
    return { ok: true };
  });

  ipcMain.handle(IPC.TRANSFERS_RESUME, (_e, id: string) => {
    queueManager.resume(id);
    return { ok: true };
  });

  ipcMain.handle(IPC.TRANSFERS_CANCEL, (_e, id: string) => {
    queueManager.cancel(id);
    return { ok: true };
  });

  ipcMain.handle(IPC.TRANSFERS_RETRY, (_e, id: string) => {
    queueManager.resume(id);
    return { ok: true };
  });

  ipcMain.handle(IPC.TRANSFERS_SEND, async (_e, sessionId: string, filePaths: string[]) => {
    const session = sessionManager.getById(sessionId);
    if (!session) throw new Error('Session not found');

    const created = [];
    for (const filePath of filePaths) {
      const stat = fs.statSync(filePath);
      const transfer = transferEngine.createTransfer({
        sessionId,
        deviceId: session.deviceId,
        direction: 'download',
        fileName: path.basename(filePath),
        filePath,
        fileSize: stat.size,
        mimeType: 'application/octet-stream',
      });
      created.push(transfer);
    }
    return created;
  });

  // ── Shared Folders ──────────────────────────────────────
  ipcMain.handle(IPC.SHARED_LIST, () => {
    return sharedFilesService.listFolders();
  });

  ipcMain.handle(
    IPC.SHARED_ADD,
    (_e, folderPath: string, label: string, permissions: 'browse' | 'upload' | 'download' | 'full') => {
      return sharedFilesService.addFolder(folderPath, label, permissions);
    },
  );

  ipcMain.handle(IPC.SHARED_REMOVE, (_e, id: string) => {
    sharedFilesService.removeFolder(id);
    return { ok: true };
  });

  ipcMain.handle(IPC.SHARED_UPDATE, (_e, id: string, updates: Parameters<typeof sharedFilesService.updateFolder>[1]) => {
    sharedFilesService.updateFolder(id, updates);
    return { ok: true };
  });

  // ── Settings ────────────────────────────────────────────
  ipcMain.handle(IPC.SETTINGS_GET, () => {
    return settingsRepo.get();
  });

  ipcMain.handle(IPC.SETTINGS_SET, (_e, settings: AppSettings) => {
    settingsRepo.set(settings);
    // Apply launch-at-startup
    if (process.platform !== 'linux') {
      app.setLoginItemSettings({ openAtLogin: settings.launchAtStartup });
    }
    return settingsRepo.get();
  });

  ipcMain.handle(IPC.SETTINGS_RESET, () => {
    return settingsRepo.reset();
  });

  ipcMain.handle(IPC.SETTINGS_EXPORT, async () => {
    const settings = settingsRepo.get();
    const { filePath: savePath } = await dialog.showSaveDialog(win, {
      title: 'Export SyncLink config',
      defaultPath: `synclink-config-${Date.now()}.json`,
      filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    if (savePath) {
      fs.writeFileSync(savePath, JSON.stringify(settings, null, 2), 'utf-8');
      return { saved: true, path: savePath };
    }
    return { saved: false };
  });

  // ── Notifications ───────────────────────────────────────
  ipcMain.handle(IPC.NOTIFICATIONS_LIST, () => {
    return notificationService.getAll();
  });

  ipcMain.handle(IPC.NOTIFICATIONS_MARK_READ, (_e, ids: string[]) => {
    notificationService.markRead(ids);
    return { ok: true };
  });

  ipcMain.handle(IPC.NOTIFICATIONS_CLEAR, () => {
    notificationService.clearAll();
    return { ok: true };
  });

  // ── System ──────────────────────────────────────────────
  ipcMain.handle(IPC.SYSTEM_GET_LOCAL_IP, () => {
    return getLocalIp();
  });

  ipcMain.handle(IPC.SYSTEM_OPEN_PATH, (_e, filePath: string) => {
    shell.openPath(filePath);
    return { ok: true };
  });

  ipcMain.handle(IPC.SYSTEM_CHOOSE_DIRECTORY, async () => {
    const { filePaths } = await dialog.showOpenDialog(win, {
      title: 'Select folder',
      properties: ['openDirectory', 'createDirectory'],
    });
    return filePaths[0] ?? null;
  });

  ipcMain.handle(IPC.SYSTEM_GET_DISK_USAGE, async (_e, dirPath: string) => {
    try {
      const stat = fs.statfsSync ? fs.statfsSync(dirPath) : null;
      if (stat) {
        return {
          total: stat.blocks * stat.bsize,
          free: stat.bfree * stat.bsize,
        };
      }
    } catch {
      // statfs not available on all platforms
    }
    return { total: 0, free: 0 };
  });
}

export function removeIpcHandlers(): void {
  Object.values(IPC).forEach((channel) => {
    ipcMain.removeAllListeners(channel);
  });
}
