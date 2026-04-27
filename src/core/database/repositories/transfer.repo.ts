import { getDb, now } from '../db';
import type { Transfer, TransferStatus, ChunkMap } from '../../../shared/types';

interface TransferRow {
  id: string;
  session_id: string;
  device_id: string;
  direction: string;
  file_name: string;
  file_path: string;
  file_size: number;
  file_hash: string | null;
  mime_type: string;
  status: string;
  priority: number;
  chunk_size: number;
  total_chunks: number;
  completed_chunks: number;
  chunk_map: string;
  bytes_transferred: number;
  transfer_speed: number;
  estimated_time_remaining: number;
  progress_percent: number;
  error_message: string | null;
  started_at: number | null;
  completed_at: number | null;
  created_at: number;
  updated_at: number;
}

function rowToTransfer(row: TransferRow): Transfer {
  let chunkMap: ChunkMap;
  try {
    chunkMap = JSON.parse(row.chunk_map);
  } catch {
    chunkMap = {};
  }

  return {
    id: row.id,
    sessionId: row.session_id,
    deviceId: row.device_id,
    direction: row.direction as Transfer['direction'],
    fileName: row.file_name,
    filePath: row.file_path,
    fileSize: row.file_size,
    fileHash: row.file_hash,
    mimeType: row.mime_type,
    status: row.status as TransferStatus,
    priority: row.priority,
    chunkSize: row.chunk_size,
    totalChunks: row.total_chunks,
    completedChunks: row.completed_chunks,
    chunkMap: JSON.stringify(chunkMap),
    bytesTransferred: row.bytes_transferred,
    transferSpeed: row.transfer_speed,
    estimatedTimeRemaining: row.estimated_time_remaining,
    progressPercent: row.progress_percent,
    errorMessage: row.error_message,
    startedAt: row.started_at,
    completedAt: row.completed_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export class TransferRepository {
  findAll(limit = 200): Transfer[] {
    const rows = getDb()
      .prepare('SELECT * FROM transfers ORDER BY created_at DESC LIMIT ?')
      .all(limit) as TransferRow[];
    return rows.map(rowToTransfer);
  }

  findById(id: string): Transfer | null {
    const row = getDb()
      .prepare('SELECT * FROM transfers WHERE id = ?')
      .get(id) as TransferRow | undefined;
    return row ? rowToTransfer(row) : null;
  }

  findBySessionId(sessionId: string): Transfer[] {
    const rows = getDb()
      .prepare('SELECT * FROM transfers WHERE session_id = ? ORDER BY created_at DESC')
      .all(sessionId) as TransferRow[];
    return rows.map(rowToTransfer);
  }

  findActive(): Transfer[] {
    const rows = getDb()
      .prepare(`
        SELECT * FROM transfers
        WHERE status IN ('queued','running','paused','resuming','interrupted')
        ORDER BY priority DESC, created_at ASC
      `)
      .all() as TransferRow[];
    return rows.map(rowToTransfer);
  }

  findRunning(): Transfer[] {
    const rows = getDb()
      .prepare("SELECT * FROM transfers WHERE status = 'running' ORDER BY created_at ASC")
      .all() as TransferRow[];
    return rows.map(rowToTransfer);
  }

  insert(transfer: Transfer): Transfer {
    getDb().prepare(`
      INSERT INTO transfers (
        id, session_id, device_id, direction, file_name, file_path,
        file_size, file_hash, mime_type, status, priority, chunk_size,
        total_chunks, completed_chunks, chunk_map, bytes_transferred,
        transfer_speed, estimated_time_remaining, progress_percent,
        error_message, started_at, completed_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      transfer.id,
      transfer.sessionId,
      transfer.deviceId,
      transfer.direction,
      transfer.fileName,
      transfer.filePath,
      transfer.fileSize,
      transfer.fileHash,
      transfer.mimeType,
      transfer.status,
      transfer.priority,
      transfer.chunkSize,
      transfer.totalChunks,
      transfer.completedChunks,
      transfer.chunkMap,
      transfer.bytesTransferred,
      transfer.transferSpeed,
      transfer.estimatedTimeRemaining,
      transfer.progressPercent,
      transfer.errorMessage,
      transfer.startedAt,
      transfer.completedAt,
      transfer.createdAt,
      transfer.updatedAt,
    );
    return transfer;
  }

  updateStatus(id: string, status: TransferStatus, errorMessage?: string): void {
    getDb().prepare(`
      UPDATE transfers
      SET status = ?, error_message = COALESCE(?, error_message), updated_at = ?
      WHERE id = ?
    `).run(status, errorMessage ?? null, now(), id);
  }

  updateProgress(
    id: string,
    completedChunks: number,
    bytesTransferred: number,
    progressPercent: number,
    transferSpeed: number,
    estimatedTimeRemaining: number,
    chunkMap: string,
  ): void {
    getDb().prepare(`
      UPDATE transfers
      SET completed_chunks = ?,
          bytes_transferred = ?,
          progress_percent = ?,
          transfer_speed = ?,
          estimated_time_remaining = ?,
          chunk_map = ?,
          updated_at = ?
      WHERE id = ?
    `).run(
      completedChunks,
      bytesTransferred,
      progressPercent,
      transferSpeed,
      estimatedTimeRemaining,
      chunkMap,
      now(),
      id,
    );
  }

  markStarted(id: string): void {
    getDb().prepare(`
      UPDATE transfers SET status = 'running', started_at = ?, updated_at = ? WHERE id = ?
    `).run(now(), now(), id);
  }

  markCompleted(id: string, fileHash: string | null): void {
    const t = now();
    getDb().prepare(`
      UPDATE transfers
      SET status = 'completed', completed_at = ?, file_hash = COALESCE(?, file_hash),
          progress_percent = 100, updated_at = ?
      WHERE id = ?
    `).run(t, fileHash, t, id);
  }

  delete(id: string): void {
    getDb().prepare('DELETE FROM transfers WHERE id = ?').run(id);
  }

  countByStatus(status: TransferStatus): number {
    const row = getDb()
      .prepare('SELECT COUNT(*) as n FROM transfers WHERE status = ?')
      .get(status) as { n: number };
    return row.n;
  }
}

export const transferRepo = new TransferRepository();
