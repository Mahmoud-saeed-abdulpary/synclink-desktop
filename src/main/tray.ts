import { Tray, Menu, app, nativeImage, BrowserWindow } from 'electron';
import path from 'path';
import { transferRepo } from '../core/database/repositories/transfer.repo';
import { sessionRepo } from '../core/database/repositories/session.repo';

let tray: Tray | null = null;

export function createTray(getMainWindow: () => BrowserWindow | null): Tray {
  const iconPath = path.join(__dirname, '..', '..', 'assets', 'icons', 'tray-icon.png');

  let icon: Electron.NativeImage;
  try {
    icon = nativeImage.createFromPath(iconPath);
    if (icon.isEmpty()) {
      icon = nativeImage.createEmpty();
    }
  } catch {
    icon = nativeImage.createEmpty();
  }

  tray = new Tray(icon);
  tray.setToolTip('SyncLink');

  updateTrayMenu(tray, getMainWindow);

  // Update menu every 5s to reflect live transfer status
  setInterval(() => {
    if (tray) updateTrayMenu(tray, getMainWindow);
  }, 5_000);

  tray.on('click', () => {
    const win = getMainWindow();
    if (!win) return;
    if (win.isVisible()) {
      win.focus();
    } else {
      win.show();
      win.focus();
    }
  });

  return tray;
}

function updateTrayMenu(tray: Tray, getMainWindow: () => BrowserWindow | null): void {
  const running = transferRepo.findRunning();
  const activeSessions = sessionRepo.findActive();

  const transferLabel =
    running.length > 0
      ? `${running.length} transfer${running.length > 1 ? 's' : ''} running`
      : 'No active transfers';

  const sessionLabel =
    activeSessions.length > 0
      ? `${activeSessions.length} device${activeSessions.length > 1 ? 's' : ''} connected`
      : 'No devices connected';

  const contextMenu = Menu.buildFromTemplate([
    {
      label: 'SyncLink',
      enabled: false,
    },
    { type: 'separator' },
    {
      label: sessionLabel,
      enabled: false,
    },
    {
      label: transferLabel,
      enabled: false,
    },
    { type: 'separator' },
    {
      label: 'Open SyncLink',
      click: () => {
        const win = getMainWindow();
        if (win) {
          win.show();
          win.focus();
        }
      },
    },
    {
      label: 'Pair new device',
      click: () => {
        const win = getMainWindow();
        if (win) {
          win.show();
          win.focus();
          win.webContents.send('tray:open-pair');
        }
      },
    },
    { type: 'separator' },
    {
      label: 'Quit SyncLink',
      click: () => {
        app.quit();
      },
    },
  ]);

  tray.setContextMenu(contextMenu);
}

export function destroyTray(): void {
  if (tray) {
    tray.destroy();
    tray = null;
  }
}
