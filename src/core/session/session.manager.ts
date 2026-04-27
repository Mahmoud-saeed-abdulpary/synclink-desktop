import { EventEmitter } from 'events';
import { sessionRepo } from '../database/repositories/session.repo';
import { deviceRepo } from '../database/repositories/device.repo';
import { settingsRepo } from '../database/repositories/settings.repo';
import { notificationService } from '../notifications/notification.service';
import type { Session, SessionPermissions, SessionStatus, PasswordMode } from '../../shared/types';
import bcrypt from 'bcryptjs';
import { now } from '../database/db';

const HEARTBEAT_INTERVAL_MS = 15_000;   // 15s
const HEARTBEAT_TIMEOUT_MS  = 45_000;   // 45s — consider disconnected
const TICK_INTERVAL_MS      = 10_000;   // 10s cleanup tick

class SessionManager extends EventEmitter {
  private heartbeatTimers = new Map<string, NodeJS.Timeout>();
  private tickTimer?: NodeJS.Timeout;

  start(): void {
    this.tickTimer = setInterval(() => this.tick(), TICK_INTERVAL_MS);
    console.log('[SessionManager] started');
  }

  stop(): void {
    if (this.tickTimer) clearInterval(this.tickTimer);
    this.heartbeatTimers.forEach((t) => clearInterval(t));
    this.heartbeatTimers.clear();
  }

  // ── Heartbeat ─────────────────────────────────────────

  recordHeartbeat(sessionId: string): void {
    sessionRepo.updateHeartbeat(sessionId);
    const session = sessionRepo.findById(sessionId);
    if (!session) return;

    // If previously disconnected, reconnect
    if (session.connectionState === 'disconnected') {
      sessionRepo.updateConnectionState(sessionId, 'connected');
      sessionRepo.updateStatus(sessionId, 'active');
      this.emit('session:reconnected', session);
    }
  }

  // ── Session commands ──────────────────────────────────

  async pauseSession(sessionId: string): Promise<void> {
    sessionRepo.updateStatus(sessionId, 'paused');
    const session = sessionRepo.findById(sessionId)!;
    this.emit('session:state', session);
  }

  async resumeSession(sessionId: string): Promise<void> {
    sessionRepo.updateStatus(sessionId, 'active');
    const session = sessionRepo.findById(sessionId)!;
    this.emit('session:state', session);
  }

  async endSession(sessionId: string): Promise<void> {
    sessionRepo.updateStatus(sessionId, 'ended');
    sessionRepo.updateConnectionState(sessionId, 'disconnected');
    const session = sessionRepo.findById(sessionId);
    if (session) {
      await notificationService.notify({
        type: 'device_disconnected',
        title: 'Session ended',
        body: `Session "${session.name}" was ended.`,
        sessionId: session.id,
        deviceId: session.deviceId,
        transferId: null,
      });
    }
    this.emit('session:ended', session);
  }

  renameSession(sessionId: string, name: string): Session {
    sessionRepo.updateName(sessionId, name);
    return sessionRepo.findById(sessionId)!;
  }

  setSavePath(sessionId: string, savePath: string): Session {
    sessionRepo.updateSavePath(sessionId, savePath);
    return sessionRepo.findById(sessionId)!;
  }

  setPermissions(sessionId: string, permissions: SessionPermissions): Session {
    sessionRepo.updatePermissions(sessionId, permissions);
    const session = sessionRepo.findById(sessionId)!;
    this.emit('session:permissions', session);
    return session;
  }

  async setPassword(
    sessionId: string,
    password: string,
    mode: PasswordMode,
    remember: boolean,
  ): Promise<void> {
    const hash = await bcrypt.hash(password, 12);
    sessionRepo.updatePassword(sessionId, true, hash, mode, remember);
  }

  removePassword(sessionId: string): void {
    sessionRepo.updatePassword(sessionId, false, null, 'none', false);
  }

  async verifyPassword(sessionId: string, password: string): Promise<boolean> {
    const session = sessionRepo.findById(sessionId);
    if (!session || !session.passwordEnabled || !session.passwordHash) return true;
    return bcrypt.compare(password, session.passwordHash);
  }

  markConnected(sessionId: string): void {
    sessionRepo.updateConnectionState(sessionId, 'connected');
    sessionRepo.updateStatus(sessionId, 'active');
    const session = sessionRepo.findById(sessionId);
    if (session) {
      this.emit('session:connected', session);
      const device = deviceRepo.findById(session.deviceId);
      void notificationService.notify({
        type: 'device_connected',
        title: 'Device connected',
        body: `${device?.name ?? 'A device'} connected to SyncLink.`,
        sessionId: session.id,
        deviceId: session.deviceId,
        transferId: null,
      });
    }
  }

  markDisconnected(sessionId: string): void {
    sessionRepo.updateConnectionState(sessionId, 'disconnected');
    const session = sessionRepo.findById(sessionId);
    if (session && session.status === 'active') {
      sessionRepo.updateStatus(sessionId, 'disconnected');
    }
    if (session) this.emit('session:disconnected', session);
  }

  // ── Cleanup tick ──────────────────────────────────────

  private tick(): void {
    const sessions = sessionRepo.findActive();
    const settings = settingsRepo.get();
    const staleCutoff = now() - HEARTBEAT_TIMEOUT_MS;

    for (const session of sessions) {
      // Heartbeat timeout → mark disconnected
      if (session.heartbeatAt && session.heartbeatAt < staleCutoff) {
        this.markDisconnected(session.id);
      }

      // Session expiration timeout
      if (session.expiresAt && now() > session.expiresAt) {
        void this.endSession(session.id);
        void notificationService.notify({
          type: 'session_expired',
          title: 'Session expired',
          body: `Session "${session.name}" has expired.`,
          sessionId: session.id,
          deviceId: session.deviceId,
          transferId: null,
        });
      }

      // Configurable inactivity timeout
      if (settings.sessionTimeoutMinutes && session.lastSyncAt) {
        const timeoutMs = settings.sessionTimeoutMinutes * 60 * 1000;
        if (now() - session.lastSyncAt > timeoutMs) {
          void this.endSession(session.id);
        }
      }
    }
  }

  // ── Getters ───────────────────────────────────────────

  getAll(): Session[] {
    return sessionRepo.findAll();
  }

  getById(id: string): Session | null {
    return sessionRepo.findById(id);
  }

  getByDeviceId(deviceId: string): Session | null {
    return sessionRepo.findByDeviceId(deviceId);
  }
}

export const sessionManager = new SessionManager();
