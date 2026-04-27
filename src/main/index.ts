import { app, BrowserWindow, Menu } from 'electron';
import path from 'path';
import os from 'os';

import { initDb } from '../core/database/db';
import { settingsRepo } from '../core/database/repositories/settings.repo';
import { sessionManager } from '../core/session/session.manager';
import { queueManager } from '../core/transfer/queue.manager';
import { wsServer } from '../server/websocket/ws-server';
import { startServer } from '../server/app';
import { createTray, destroyTray } from './tray';
import { registerIpcHandlers, removeIpcHandlers } from './ipc/handlers';
import { IPC } from '../shared/types';
import { getLocalIp } from '../server/network';

// ── State ─────────────────────────────────────────────────

let mainWindow: BrowserWindow | null = null;
let isQuitting = false;
let serverStop: (() => void) | null = null;

// ── App setup ─────────────────────────────────────────────

app.setName('SyncLink');

// Single-instance lock
if (!app.requestSingleInstanceLock()) {
  app.quit();
  process.exit(0);
}

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  }
});

// ── Main window ───────────────────────────────────────────

function createMainWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1200,
    height: 760,
    minWidth: 900,
    minHeight: 600,
    title: 'SyncLink',
    backgroundColor: '#0d1117',
    show: false,
    frame: true,
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  // Hide default application menu (we use IPC-based UI)
  Menu.setApplicationMenu(null);

  // Load renderer
  if (process.env.NODE_ENV === 'development') {
    win.loadURL('http://localhost:5173');
    win.webContents.openDevTools({ mode: 'detach' });
  } else {
    win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  }

  win.once('ready-to-show', () => {
    win.show();
  });

  // Minimize to tray on close (if setting enabled)
  win.on('close', (e) => {
    if (!isQuitting) {
      const settings = settingsRepo.get();
      if (settings.minimizeToTray) {
        e.preventDefault();
        win.hide();
      }
    }
  });

  win.on('closed', () => {
    mainWindow = null;
  });

  return win;
}

// ── Wire runtime events → renderer ───────────────────────

function wireRuntimeEvents(win: BrowserWindow): void {
  // WebSocket server events → renderer IPC
  wsServer.on('device:connected', (device, session) => {
    if (win.isDestroyed()) return;
    win.webContents.send(IPC.EVENT_DEVICE_CONNECTED, { device, session });
  });

  wsServer.on('device:disconnected', (device) => {
    if (win.isDestroyed()) return;
    win.webContents.send(IPC.EVENT_DEVICE_DISCONNECTED, { device });
  });

  wsServer.on('transfer:progress', (event) => {
    if (win.isDestroyed()) return;
    win.webContents.send(IPC.EVENT_TRANSFER_PROGRESS, event);
  });

  wsServer.on('transfer:state', (event) => {
    if (win.isDestroyed()) return;
    win.webContents.send(IPC.EVENT_TRANSFER_STATE, event);
  });

  wsServer.on('session:state', (session) => {
    if (win.isDestroyed()) return;
    win.webContents.send(IPC.EVENT_SESSION_STATE, session);
  });

  wsServer.on('notification', (notification) => {
    if (win.isDestroyed()) return;
    win.webContents.send(IPC.EVENT_NOTIFICATION, notification);
  });
}

// ── Bootstrap ─────────────────────────────────────────────

app.whenReady().then(async () => {
  // 1. Database
  initDb();

  // 2. Settings
  const settings = settingsRepo.get();

  // Ensure default save path is set
  if (!settings.defaultSavePath) {
    const defaultPath = path.join(os.homedir(), 'SyncLink');
    settingsRepo.patch({ defaultSavePath: defaultPath });
  }

  // 3. Start local HTTP + WebSocket server
  const { httpServer, stop } = startServer(settings, (port) => {
    const ip = getLocalIp();
    console.log(`[SyncLink] Server running at http://${ip}:${port}`);
  });
  serverStop = stop;

  // 4. Start background services
  sessionManager.start();
  queueManager.start();

  // 5. Create main window
  mainWindow = createMainWindow();

  // 6. IPC handlers
  registerIpcHandlers(mainWindow);

  // 7. Wire events
  wireRuntimeEvents(mainWindow);

  // 8. System tray
  createTray(() => mainWindow);

  // 9. Launch at startup
  if (process.platform !== 'linux') {
    app.setLoginItemSettings({ openAtLogin: settings.launchAtStartup });
  }

  app.on('activate', () => {
    if (!mainWindow) {
      mainWindow = createMainWindow();
    } else {
      mainWindow.show();
    }
  });
});

// ── Shutdown ─────────────────────────────────────────────

app.on('before-quit', () => {
  isQuitting = true;
});

app.on('will-quit', () => {
  removeIpcHandlers();
  sessionManager.stop();
  queueManager.stop();
  serverStop?.();
  destroyTray();
});

app.on('window-all-closed', () => {
  // macOS: keep app running unless user explicitly quits
  if (process.platform !== 'darwin') {
    const settings = settingsRepo.get();
    if (!settings.minimizeToTray) {
      app.quit();
    }
  }
});
