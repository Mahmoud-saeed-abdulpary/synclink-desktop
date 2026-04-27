import { EventEmitter } from 'events';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { v4 as uuid } from 'uuid';
import { transferRepo } from '../database/repositories/transfer.repo';
import { sessionRepo } from '../database/repositories/session.repo';
import { settingsRepo } from '../database/repositories/settings.repo';
import { permissionEngine } from '../permissions/permission.engine';
import { notificationService } from '../notifications/notification.service';
import { now } from '../database/db';
import type { Transfer, TransferStatus, ChunkMap } from '../../shared/types';

// ── Types ─────────────────────────────────────────────────

export interface CreateTransferOptions {
  sessionId: string;
  deviceId: string;
  direction: Transfer['direction'];
  fileName: string;
  filePath: string;    // target path on PC (for uploads) or source path (for downloads)
  fileSize: number;
  mimeType: string;
  priority?: number;
}

export interface ChunkUploadOptions {
  transferId: string;
  chunkIndex: number;
  totalChunks: number;
  chunkData: Buffer;
  checksum: string;   // sha256 of chunk
}

export interface TransferProgressEvent {
  transferId: string;
  sessionId: string;
  progressPercent: number;
  bytesTransferred: number;
  transferSpeed: number;
  estimatedTimeRemaining: number;
  status: TransferStatus;
  completedChunks: number;
  totalChunks: number;
}

// ── Engine ────────────────────────────────────────────────

class TransferEngine extends EventEmitter {
  // Speed tracking: transferId → { timestamp, bytes }[]
  private speedTracker = new Map<string, { ts: number; bytes: number }[]>();

  // ── Create ────────────────────────────────────────────

  createTransfer(opts: CreateTransferOptions): Transfer {
    const settings = settingsRepo.get();

    // Permission check
    if (opts.direction === 'upload') {
      permissionEngine.assert(opts.sessionId, 'upload');
    } else {
      permissionEngine.assert(opts.sessionId, 'download');
    }

    const chunkSize = settings.chunkSizeBytes;
    const totalChunks = opts.fileSize > 0
      ? Math.ceil(opts.fileSize / chunkSize)
      : 1;

    // Build initial chunk map — all pending
    const chunkMap: ChunkMap = {};
    for (let i = 0; i < totalChunks; i++) {
      chunkMap[i] = 'pending';
    }

    const transfer: Transfer = {
      id: uuid(),
      sessionId: opts.sessionId,
      deviceId: opts.deviceId,
      direction: opts.direction,
      fileName: opts.fileName,
      filePath: opts.filePath,
      fileSize: opts.fileSize,
      fileHash: null,
      mimeType: opts.mimeType,
      status: 'queued',
      priority: opts.priority ?? 0,
      chunkSize,
      totalChunks,
      completedChunks: 0,
      chunkMap: JSON.stringify(chunkMap),
      bytesTransferred: 0,
      transferSpeed: 0,
      estimatedTimeRemaining: 0,
      progressPercent: 0,
      errorMessage: null,
      startedAt: null,
      completedAt: null,
      createdAt: now(),
      updatedAt: now(),
    };

    transferRepo.insert(transfer);
    this.emit('transfer:created', transfer);
    void notificationService.notify({
      type: 'transfer_started',
      title: 'Transfer started',
      body: `${opts.fileName} — ${opts.direction === 'upload' ? 'uploading' : 'downloading'}`,
      transferId: transfer.id,
      sessionId: opts.sessionId,
      deviceId: opts.deviceId,
    });

    return transfer;
  }

  // ── Chunk Upload (mobile → PC) ────────────────────────

  async receiveChunk(opts: ChunkUploadOptions): Promise<{ next: number | null }> {
    const transfer = transferRepo.findById(opts.transferId);
    if (!transfer) throw new Error('Transfer not found');

    if (transfer.status === 'cancelled') throw new Error('Transfer was cancelled');
    if (transfer.status === 'paused') throw new Error('Transfer is paused');
    if (transfer.status === 'ended' as unknown) throw new Error('Transfer has ended');

    // Validate chunk checksum
    const actualChecksum = crypto
      .createHash('sha256')
      .update(opts.chunkData)
      .digest('hex');

    if (actualChecksum !== opts.checksum) {
      throw new Error(`Chunk ${opts.chunkIndex} checksum mismatch`);
    }

    // Mark running on first chunk
    if (transfer.status === 'queued' || transfer.status === 'resuming') {
      transferRepo.markStarted(transfer.id);
    }

    // Write chunk to disk
    await this.writeChunk(transfer, opts.chunkIndex, opts.chunkData);

    // Update chunk map
    const chunkMap: ChunkMap = JSON.parse(transfer.chunkMap);
    chunkMap[opts.chunkIndex] = 'done';

    const completedChunks = Object.values(chunkMap).filter((s) => s === 'done').length;
    const bytesTransferred = Math.min(
      completedChunks * transfer.chunkSize,
      transfer.fileSize,
    );
    const progressPercent = transfer.totalChunks > 0
      ? (completedChunks / transfer.totalChunks) * 100
      : 100;

    // Speed calculation (sliding window 5s)
    const speed = this.updateSpeed(transfer.id, bytesTransferred - transfer.bytesTransferred);
    const remaining = speed > 0
      ? Math.ceil((transfer.fileSize - bytesTransferred) / speed)
      : 0;

    transferRepo.updateProgress(
      transfer.id,
      completedChunks,
      bytesTransferred,
      progressPercent,
      speed,
      remaining,
      JSON.stringify(chunkMap),
    );

    const progressEvent: TransferProgressEvent = {
      transferId: transfer.id,
      sessionId: transfer.sessionId,
      progressPercent,
      bytesTransferred,
      transferSpeed: speed,
      estimatedTimeRemaining: remaining,
      status: 'running',
      completedChunks,
      totalChunks: transfer.totalChunks,
    };
    this.emit('transfer:progress', progressEvent);

    // Check completion
    const allDone = completedChunks >= transfer.totalChunks;
    if (allDone) {
      await this.finalizeTransfer(transfer.id, transfer);
      return { next: null };
    }

    // Return next missing chunk index
    const nextChunk = this.findNextPendingChunk(chunkMap, opts.chunkIndex + 1);
    return { next: nextChunk };
  }

  // ── Resume ────────────────────────────────────────────

  getResumePoint(transferId: string): number {
    const transfer = transferRepo.findById(transferId);
    if (!transfer) throw new Error('Transfer not found');

    const chunkMap: ChunkMap = JSON.parse(transfer.chunkMap);
    transferRepo.updateStatus(transferId, 'resuming');

    // Find first pending chunk
    return this.findNextPendingChunk(chunkMap, 0) ?? 0;
  }

  // ── Controls ──────────────────────────────────────────

  pauseTransfer(transferId: string): void {
    const transfer = transferRepo.findById(transferId);
    if (!transfer) throw new Error('Transfer not found');
    if (!['running', 'queued', 'resuming'].includes(transfer.status)) return;

    transferRepo.updateStatus(transferId, 'paused');
    this.emit('transfer:state', { transferId, status: 'paused' });
    this.speedTracker.delete(transferId);

    void notificationService.notify({
      type: 'transfer_paused',
      title: 'Transfer paused',
      body: transfer.fileName,
      transferId,
      sessionId: transfer.sessionId,
      deviceId: transfer.deviceId,
    });
  }

  resumeTransfer(transferId: string): void {
    const transfer = transferRepo.findById(transferId);
    if (!transfer) throw new Error('Transfer not found');
    if (!['paused', 'interrupted', 'failed'].includes(transfer.status)) return;

    transferRepo.updateStatus(transferId, 'resuming');
    this.emit('transfer:state', { transferId, status: 'resuming' });

    void notificationService.notify({
      type: 'transfer_resumed',
      title: 'Transfer resumed',
      body: transfer.fileName,
      transferId,
      sessionId: transfer.sessionId,
      deviceId: transfer.deviceId,
    });
  }

  cancelTransfer(transferId: string): void {
    const transfer = transferRepo.findById(transferId);
    if (!transfer) return;

    // CRITICAL: cancel ONLY this transfer — no side effects on others
    transferRepo.updateStatus(transferId, 'cancelled');
    this.speedTracker.delete(transferId);
    this.emit('transfer:state', { transferId, status: 'cancelled' });

    // Clean up partial file
    this.cleanupPartialFile(transfer);
  }

  markInterrupted(transferId: string): void {
    const transfer = transferRepo.findById(transferId);
    if (!transfer) return;
    if (['completed', 'cancelled'].includes(transfer.status)) return;

    transferRepo.updateStatus(transferId, 'interrupted');
    this.speedTracker.delete(transferId);
  }

  // ── Download (PC → mobile) chunk read ─────────────────

  readChunk(
    transferId: string,
    chunkIndex: number,
  ): { data: Buffer; checksum: string; isLast: boolean } {
    const transfer = transferRepo.findById(transferId);
    if (!transfer) throw new Error('Transfer not found');

    permissionEngine.assert(transfer.sessionId, 'download');

    const offset = chunkIndex * transfer.chunkSize;
    const length = Math.min(transfer.chunkSize, transfer.fileSize - offset);

    const fd = fs.openSync(transfer.filePath, 'r');
    const data = Buffer.allocUnsafe(length);
    fs.readSync(fd, data, 0, length, offset);
    fs.closeSync(fd);

    const checksum = crypto.createHash('sha256').update(data).digest('hex');
    const isLast = chunkIndex === transfer.totalChunks - 1;

    // Update progress
    const chunkMap: ChunkMap = JSON.parse(transfer.chunkMap);
    chunkMap[chunkIndex] = 'done';
    const completedChunks = Object.values(chunkMap).filter((s) => s === 'done').length;
    const bytesTransferred = Math.min(completedChunks * transfer.chunkSize, transfer.fileSize);
    const progressPercent = (completedChunks / transfer.totalChunks) * 100;
    const speed = this.updateSpeed(transferId, length);
    const remaining = speed > 0 ? Math.ceil((transfer.fileSize - bytesTransferred) / speed) : 0;

    transferRepo.updateProgress(
      transferId,
      completedChunks,
      bytesTransferred,
      progressPercent,
      speed,
      remaining,
      JSON.stringify(chunkMap),
    );

    if (isLast) {
      const fileHash = this.hashFile(transfer.filePath);
      transferRepo.markCompleted(transferId, fileHash);
      this.emit('transfer:completed', { transferId });
      void notificationService.notify({
        type: 'transfer_completed',
        title: 'Transfer completed',
        body: `${transfer.fileName} sent to device`,
        transferId,
        sessionId: transfer.sessionId,
        deviceId: transfer.deviceId,
      });
    }

    return { data, checksum, isLast };
  }

  // ── Internals ─────────────────────────────────────────

  private async writeChunk(
    transfer: Transfer,
    chunkIndex: number,
    data: Buffer,
  ): Promise<void> {
    // Ensure save directory exists
    const dir = path.dirname(transfer.filePath);
    await fs.promises.mkdir(dir, { recursive: true });

    // Write chunk at correct offset
    const offset = chunkIndex * transfer.chunkSize;
    const fd = await fs.promises.open(transfer.filePath, 'r+').catch(async () => {
      // File doesn't exist yet — create it with correct size
      const handle = await fs.promises.open(transfer.filePath, 'w');
      await handle.truncate(transfer.fileSize);
      await handle.close();
      return fs.promises.open(transfer.filePath, 'r+');
    });

    await fd.write(data, 0, data.length, offset);
    await fd.close();
  }

  private async finalizeTransfer(transferId: string, transfer: Transfer): Promise<void> {
    const settings = settingsRepo.get();
    let fileHash: string | null = null;

    if (settings.checksumVerification) {
      fileHash = this.hashFile(transfer.filePath);
    }

    transferRepo.markCompleted(transferId, fileHash);
    this.speedTracker.delete(transferId);
    this.emit('transfer:completed', { transferId, fileHash });

    void notificationService.notify({
      type: 'transfer_completed',
      title: 'Transfer complete',
      body: `${transfer.fileName} received successfully`,
      transferId,
      sessionId: transfer.sessionId,
      deviceId: transfer.deviceId,
    });
  }

  private hashFile(filePath: string): string {
    const hash = crypto.createHash('sha256');
    const data = fs.readFileSync(filePath);
    hash.update(data);
    return hash.digest('hex');
  }

  private cleanupPartialFile(transfer: Transfer): void {
    if (transfer.direction === 'upload' && fs.existsSync(transfer.filePath)) {
      // Only delete if incomplete
      if (transfer.progressPercent < 100) {
        try {
          fs.unlinkSync(transfer.filePath);
        } catch {
          // best-effort
        }
      }
    }
  }

  private findNextPendingChunk(chunkMap: ChunkMap, startFrom: number): number | null {
    const indices = Object.keys(chunkMap).map(Number).sort((a, b) => a - b);
    for (const i of indices) {
      if (i >= startFrom && chunkMap[i] === 'pending') return i;
    }
    return null;
  }

  private updateSpeed(transferId: string, bytesJustTransferred: number): number {
    const WINDOW_MS = 5000;
    const entries = this.speedTracker.get(transferId) ?? [];
    entries.push({ ts: now(), bytes: bytesJustTransferred });

    // Keep only entries within window
    const cutoff = now() - WINDOW_MS;
    const recent = entries.filter((e) => e.ts > cutoff);
    this.speedTracker.set(transferId, recent);

    const totalBytes = recent.reduce((sum, e) => sum + e.bytes, 0);
    const windowMs = recent.length > 1 ? recent[recent.length - 1].ts - recent[0].ts : WINDOW_MS;
    return windowMs > 0 ? Math.round((totalBytes / windowMs) * 1000) : 0;
  }

  // ── Queries ───────────────────────────────────────────

  getAll(): Transfer[] {
    return transferRepo.findAll();
  }

  getById(id: string): Transfer | null {
    return transferRepo.findById(id);
  }

  getActive(): Transfer[] {
    return transferRepo.findActive();
  }
}

export const transferEngine = new TransferEngine();
