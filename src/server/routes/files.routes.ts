import { Router } from 'express';
import type { Request, Response } from 'express';
import { authMiddleware } from '../middleware/auth.middleware';
import { sharedFilesService } from '../../core/shared-files/shared-files.service';
import { ok, err } from '../../shared/types';

export const filesRouter = Router();
filesRouter.use(authMiddleware);

/**
 * GET /api/files/folders
 * List all shared folders visible to this session.
 */
filesRouter.get('/folders', (req: Request, res: Response) => {
  try {
    const folders = sharedFilesService.listFolders().filter((f) => {
      if (f.sessionIds.length === 0) return true;
      return f.sessionIds.includes(req.sessionId!);
    });
    res.json(ok(folders));
  } catch (e: unknown) {
    res.status(500).json(err((e as Error).message));
  }
});

/**
 * GET /api/files/browse/:folderId?path=sub/dir
 * List directory contents within a shared folder.
 */
filesRouter.get('/browse/:folderId', (req: Request, res: Response) => {
  try {
    const { folderId } = req.params;
    const subPath = (req.query['path'] as string) ?? '';

    const entries = sharedFilesService.listDirectory(req.sessionId!, folderId, subPath);
    res.json(ok(entries));
  } catch (e: unknown) {
    const error = e as Error & { status?: number };
    res.status(error.status ?? 500).json(err(error.message));
  }
});
