import { v4 as uuid } from 'uuid';
import { getDb, now } from '../database/db';
import { settingsRepo } from '../database/repositories/settings.repo';
import type { AppNotification, NotificationType } from '../../shared/types';
import { EventEmitter } from 'events';

interface NotifyInput {
  type: NotificationType;
  title: string;
  body: string;
  deviceId?: string | null;
  transferId?: string | null;
  sessionId?: string | null;
}

class NotificationService extends EventEmitter {
  async notify(input: NotifyInput): Promise<void> {
    const settings = settingsRepo.get();

    const notification: AppNotification = {
      id: uuid(),
      type: input.type,
      title: input.title,
      body: input.body,
      deviceId: input.deviceId ?? null,
      transferId: input.transferId ?? null,
      sessionId: input.sessionId ?? null,
      read: false,
      createdAt: now(),
    };

    // Persist
    getDb().prepare(`
      INSERT INTO notifications (id, type, title, body, device_id, transfer_id, session_id, read, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)
    `).run(
      notification.id,
      notification.type,
      notification.title,
      notification.body,
      notification.deviceId,
      notification.transferId,
      notification.sessionId,
      notification.createdAt,
    );

    // Emit to renderer via IPC (main will forward)
    this.emit('notification', notification);

    // Desktop OS notification — check settings flags
    if (this.shouldShowDesktopNotification(input.type, settings)) {
      await this.sendDesktopNotification(input.title, input.body, settings.soundAlerts);
    }
  }

  private shouldShowDesktopNotification(type: NotificationType, settings: ReturnType<typeof settingsRepo.get>): boolean {
    switch (type) {
      case 'transfer_completed': return settings.notifyTransferComplete;
      case 'transfer_failed': return settings.notifyTransferFailed;
      case 'transfer_paused': return settings.notifyTransferPaused;
      case 'transfer_resumed': return settings.notifyTransferPaused;
      case 'transfer_started': return false; // too noisy
      case 'device_connected': return settings.notifyDeviceConnected;
      case 'device_disconnected': return settings.notifyDeviceDisconnected;
      case 'session_expired': return settings.notifySessionExpired;
      case 'approval_required': return settings.notifyApprovalRequired;
      default: return true;
    }
  }

  private async sendDesktopNotification(title: string, body: string, _sound: boolean): Promise<void> {
    try {
      // Dynamic import to avoid issues in renderer context
      const notifier = await import('node-notifier');
      notifier.default.notify({
        title: `SyncLink — ${title}`,
        message: body,
        icon: '',    // set to app icon path
        wait: false,
      });
    } catch {
      // node-notifier is optional — gracefully degrade
    }
  }

  getAll(limit = 100): AppNotification[] {
    const rows = getDb()
      .prepare('SELECT * FROM notifications ORDER BY created_at DESC LIMIT ?')
      .all(limit) as Array<{
        id: string; type: string; title: string; body: string;
        device_id: string | null; transfer_id: string | null; session_id: string | null;
        read: number; created_at: number;
      }>;

    return rows.map((r) => ({
      id: r.id,
      type: r.type as NotificationType,
      title: r.title,
      body: r.body,
      deviceId: r.device_id,
      transferId: r.transfer_id,
      sessionId: r.session_id,
      read: r.read === 1,
      createdAt: r.created_at,
    }));
  }

  markRead(ids: string[]): void {
    const stmt = getDb().prepare('UPDATE notifications SET read = 1 WHERE id = ?');
    const run = getDb().transaction(() => {
      for (const id of ids) stmt.run(id);
    });
    run();
  }

  clearAll(): void {
    getDb().prepare('DELETE FROM notifications').run();
  }
}

export const notificationService = new NotificationService();
