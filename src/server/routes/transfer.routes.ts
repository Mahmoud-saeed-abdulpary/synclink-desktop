import { Router } from 'express';
import type { Request, Response } from 'express';
import multer from 'multer';
import { authMiddleware } from '../middleware/auth.middleware';
import { transferEngine } from '../../core/transfer/transfer.engine';
import { queueManager } from '../../core/transfer/queue.manager';
import { sharedFilesService } from '../../core/shared-files/shared-files.service';
import { ok, err } from '../../shared/types';
import path from 'path';
import fs from 'fs';

export const transferRouter = Router();
transferRouter.use(authMiddleware);

// Multer — memory storage for chunk uploads (chunks are typically 1MB)
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 32 * 1024 * 1024 }, // 32MB max chunk
});

// ── Create Transfer ───────────────────────────────────────

/**
 * POST /api/transfers
 * Mobile initiates a new upload job.
 */
transferRouter.post('/', async (req: Request, res: Response) => {
  try {
    const { fileName, fileSize, mimeType, priority } = req.body as {
      fileName: string;
      fileSize: number;
      mimeType: string;
      priority?: number;
    };

    if (!fileName || !fileSize) {
      res.status(400).json(err('fileName and fileSize are required'));
      return;
    }

    const sessionId = req.sessionId!;
    const deviceId = req.device!.id;

    // Resolve upload target path (applies session save path + sanitizes filename)
    const filePath = sharedFilesService.resolveUploadTarget(sessionId, fileName);

    const transfer = transferEngine.createTransfer({
      sessionId,
      deviceId,
      direction: 'upload',
      fileName,
      filePath,
      fileSize: Number(fileSize),
      mimeType: mimeType ?? 'application/octet-stream',
      priority: priority ?? 0,
    });

    res.json(ok({
      transferId: transfer.id,
      chunkSize: transfer.chunkSize,
      totalChunks: transfer.totalChunks,
      resumeFrom: 0,
    }));
  } catch (e: unknown) {
    const error = e as Error & { status?: number };
    res.status(error.status ?? 500).json(err(error.message));
  }
});

// ── Upload Chunk (mobile → PC) ────────────────────────────

/**
 * POST /api/transfers/:id/chunks/:index
 * Mobile uploads one chunk at a time.
 * Header: X-Chunk-Checksum: <sha256 of chunk>
 */
transferRouter.post(
  '/:id/chunks/:index',
  upload.single('chunk'),
  async (req: Request, res: Response) => {
    try {
      const { id, index } = req.params;
      const chunkIndex = parseInt(index, 10);
      const checksum = req.headers['x-chunk-checksum'] as string;

      if (!req.file?.buffer) {
        res.status(400).json(err('Chunk data missing'));
        return;
      }

      if (!checksum) {
        res.status(400).json(err('X-Chunk-Checksum header required'));
        return;
      }

      // Check queue slot is active
      if (!queueManager.isSlotActive(id)) {
        res.status(409).json(err('Transfer is not in an active slot', 'TRANSFER_NOT_ACTIVE'));
        return;
      }

      const { next } = await transferEngine.receiveChunk({
        transferId: id,
        chunkIndex,
        totalChunks: 0, // tracked in DB
        chunkData: req.file.buffer,
        checksum,
      });

      res.json(ok({ next, done: next === null }));
    } catch (e: unknown) {
      const error = e as Error & { status?: number };
      res.status(error.status ?? 500).json(err(error.message));
    }
  },
);

// ── Resume ────────────────────────────────────────────────

/**
 * GET /api/transfers/:id/resume
 * Mobile asks where to resume from (returns next pending chunk index).
 */
transferRouter.get('/:id/resume', (req: Request, res: Response) => {
  try {
    const resumeFrom = transferEngine.getResumePoint(req.params.id);
    res.json(ok({ resumeFrom }));
  } catch (e: unknown) {
    const error = e as Error & { status?: number };
    res.status(error.status ?? 500).json(err(error.message));
  }
});

// ── Download Chunk (PC → mobile) ─────────────────────────

/**
 * GET /api/transfers/:id/chunks/:index
 * Mobile downloads a specific chunk.
 */
transferRouter.get('/:id/chunks/:index', (req: Request, res: Response) => {
  try {
    const { id, index } = req.params;
    const chunkIndex = parseInt(index, 10);

    const { data, checksum, isLast } = transferEngine.readChunk(id, chunkIndex);

    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('X-Chunk-Checksum', checksum);
    res.setHeader('X-Is-Last-Chunk', isLast ? '1' : '0');
    res.setHeader('Content-Length', data.length);
    res.end(data);
  } catch (e: unknown) {
    const error = e as Error & { status?: number };
    res.status(error.status ?? 500).json(err(error.message));
  }
});

// ── Status ────────────────────────────────────────────────

/**
 * GET /api/transfers/:id
 */
transferRouter.get('/:id', (req: Request, res: Response) => {
  const transfer = transferEngine.getById(req.params.id);
  if (!transfer) {
    res.status(404).json(err('Transfer not found'));
    return;
  }
  if (transfer.sessionId !== req.sessionId) {
    res.status(403).json(err('Access denied'));
    return;
  }
  res.json(ok(transfer));
});

/**
 * GET /api/transfers
 * List transfers for this session.
 */
transferRouter.get('/', (req: Request, res: Response) => {
  const transfers = transferEngine.getAll().filter(
    (t) => t.sessionId === req.sessionId,
  );
  res.json(ok(transfers));
});

// ── Controls ──────────────────────────────────────────────

transferRouter.post('/:id/pause', (req: Request, res: Response) => {
  try {
    queueManager.pause(req.params.id);
    res.json(ok({ status: 'paused' }));
  } catch (e: unknown) {
    res.status(500).json(err((e as Error).message));
  }
});

transferRouter.post('/:id/resume', (req: Request, res: Response) => {
  try {
    queueManager.resume(req.params.id);
    res.json(ok({ status: 'resuming' }));
  } catch (e: unknown) {
    res.status(500).json(err((e as Error).message));
  }
});

transferRouter.post('/:id/cancel', (req: Request, res: Response) => {
  try {
    queueManager.cancel(req.params.id);
    res.json(ok({ status: 'cancelled' }));
  } catch (e: unknown) {
    res.status(500).json(err((e as Error).message));
  }
});

// ── Direct download (for small files, bypasses chunk protocol) ─

/**
 * GET /api/transfers/download?folder=<folderId>&path=<relativePath>
 * Simple direct file download. Used by mobile browser for previewing/downloading.
 */
transferRouter.get('/download/file', (req: Request, res: Response) => {
  try {
    const { folder, filePath } = req.query as { folder: string; filePath: string };
    const absolutePath = sharedFilesService.resolveFileForDownload(
      req.sessionId!,
      folder,
      filePath,
    );

    const fileName = path.basename(absolutePath);
    const stat = fs.statSync(absolutePath);

    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    res.setHeader('Content-Length', stat.size);
    fs.createReadStream(absolutePath).pipe(res);
  } catch (e: unknown) {
    const error = e as Error & { status?: number };
    res.status(error.status ?? 500).json(err(error.message));
  }
});
