import { EventEmitter } from 'events';
import { transferRepo } from '../database/repositories/transfer.repo';
import { settingsRepo } from '../database/repositories/settings.repo';
import { transferEngine } from './transfer.engine';
import type { Transfer } from '../../shared/types';

const QUEUE_TICK_MS = 3_000; // check queue every 3s

/**
 * QueueManager orchestrates which transfers are actively running.
 * It enforces the maxParallelTransfers setting and handles priority ordering.
 *
 * CRITICAL INVARIANT: Operations on one transfer never affect another.
 * Each transfer slot is fully independent.
 */
class QueueManager extends EventEmitter {
  private tickTimer?: NodeJS.Timeout;
  /** Set of transferIds currently occupying an active slot */
  private activeSlots = new Set<string>();

  start(): void {
    this.tickTimer = setInterval(() => this.tick(), QUEUE_TICK_MS);
    // Restore any 'running' transfers that were interrupted (e.g. app crash)
    this.restoreInterrupted();
    console.log('[QueueManager] started');
  }

  stop(): void {
    if (this.tickTimer) clearInterval(this.tickTimer);
  }

  // ── Tick ──────────────────────────────────────────────

  private tick(): void {
    const settings = settingsRepo.get();
    const maxSlots = settings.maxParallelTransfers;

    // Purge finished slots
    for (const id of this.activeSlots) {
      const transfer = transferRepo.findById(id);
      if (!transfer) {
        this.activeSlots.delete(id);
        continue;
      }
      if (['completed', 'cancelled', 'failed'].includes(transfer.status)) {
        this.activeSlots.delete(id);
      }
    }

    // Fill available slots from queue
    const available = maxSlots - this.activeSlots.size;
    if (available <= 0) return;

    const queued = this.getQueuedTransfers(available);
    for (const t of queued) {
      this.activateTransfer(t);
    }
  }

  // ── Activation ────────────────────────────────────────

  private activateTransfer(transfer: Transfer): void {
    if (this.activeSlots.has(transfer.id)) return;
    this.activeSlots.add(transfer.id);

    // For uploads (mobile → PC) the chunk data arrives via HTTP routes.
    // Activating just marks it 'running' so the route handler knows to accept chunks.
    if (transfer.status === 'queued') {
      transferRepo.markStarted(transfer.id);
    } else if (transfer.status === 'resuming' || transfer.status === 'interrupted') {
      transferRepo.updateStatus(transfer.id, 'resuming');
    }

    this.emit('transfer:activated', transfer.id);
  }

  // ── External controls ─────────────────────────────────

  /**
   * Pause a SINGLE transfer. No other transfers are affected.
   */
  pause(transferId: string): void {
    transferEngine.pauseTransfer(transferId);
    this.activeSlots.delete(transferId);
  }

  /**
   * Resume a SINGLE transfer. Adds it back to the queue.
   */
  resume(transferId: string): void {
    transferEngine.resumeTransfer(transferId);
    // tick() will pick it up and assign a slot
  }

  /**
   * Cancel a SINGLE transfer. All other transfers continue unaffected.
   */
  cancel(transferId: string): void {
    transferEngine.cancelTransfer(transferId);
    this.activeSlots.delete(transferId);
    // tick() automatically fills the freed slot with next queued item
  }

  /**
   * Called when a WebSocket client disconnects — interrupt running transfers
   * for that session only.
   */
  interruptSession(sessionId: string): void {
    const active = transferRepo.findBySessionId(sessionId).filter(
      (t) => t.status === 'running' || t.status === 'resuming',
    );
    for (const t of active) {
      transferEngine.markInterrupted(t.id);
      this.activeSlots.delete(t.id);
    }
  }

  // ── Priority ──────────────────────────────────────────

  private getQueuedTransfers(limit: number): Transfer[] {
    const all = transferRepo.findActive();
    return all
      .filter(
        (t) =>
          (t.status === 'queued' || t.status === 'resuming') &&
          !this.activeSlots.has(t.id),
      )
      .sort((a, b) => {
        // Higher priority first, then FIFO
        if (b.priority !== a.priority) return b.priority - a.priority;
        return a.createdAt - b.createdAt;
      })
      .slice(0, limit);
  }

  // ── Restore ───────────────────────────────────────────

  private restoreInterrupted(): void {
    // Any transfers that were 'running' when app closed → mark interrupted
    const running = transferRepo.findRunning();
    for (const t of running) {
      transferEngine.markInterrupted(t.id);
    }
  }

  // ── Info ──────────────────────────────────────────────

  getActiveSlots(): string[] {
    return [...this.activeSlots];
  }

  isSlotActive(transferId: string): boolean {
    return this.activeSlots.has(transferId);
  }
}

export const queueManager = new QueueManager();
