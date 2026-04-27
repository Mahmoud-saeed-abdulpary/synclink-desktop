import { Router } from 'express';
import type { Request, Response } from 'express';
import { authMiddleware } from '../middleware/auth.middleware';
import { sessionManager } from '../../core/session/session.manager';
import { ok, err } from '../../shared/types';

export const sessionRouter = Router();
sessionRouter.use(authMiddleware);

/**
 * GET /api/session
 * Get current session info for this device.
 */
sessionRouter.get('/', (req: Request, res: Response) => {
  const session = sessionManager.getById(req.sessionId!);
  if (!session) {
    res.status(404).json(err('Session not found'));
    return;
  }
  res.json(ok({
    id: session.id,
    name: session.name,
    status: session.status,
    permissions: session.permissions,
    passwordEnabled: session.passwordEnabled,
    passwordMode: session.passwordMode,
    savePath: session.savePath,
  }));
});

/**
 * POST /api/session/heartbeat
 * Mobile sends heartbeat every 15s to keep session alive.
 */
sessionRouter.post('/heartbeat', (req: Request, res: Response) => {
  sessionManager.recordHeartbeat(req.sessionId!);
  res.json(ok({ ok: true, ts: Date.now() }));
});

/**
 * POST /api/session/verify-password
 * Verify session password (if protection mode requires it).
 */
sessionRouter.post('/verify-password', async (req: Request, res: Response) => {
  try {
    const { password } = req.body as { password: string };
    if (!password) {
      res.status(400).json(err('password required'));
      return;
    }

    const valid = await sessionManager.verifyPassword(req.sessionId!, password);
    if (!valid) {
      res.status(401).json(err('Incorrect password', 'WRONG_PASSWORD'));
      return;
    }

    res.json(ok({ verified: true }));
  } catch (e: unknown) {
    res.status(500).json(err((e as Error).message));
  }
});
