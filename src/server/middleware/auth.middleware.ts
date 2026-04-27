import type { Request, Response, NextFunction } from 'express';
import { deviceRepo } from '../../core/database/repositories/device.repo';
import { sessionRepo } from '../../core/database/repositories/session.repo';
import { deviceRepo as dr } from '../../core/database/repositories/device.repo';
import type { Device, Session } from '../../shared/types';

// Augment Express request
declare global {
  namespace Express {
    interface Request {
      device?: Device;
      session?: Session;
      sessionId?: string;
    }
  }
}

/**
 * Validates the Authorization header: Bearer <auth_token>
 * Attaches req.device and req.session if valid.
 */
export function authMiddleware(req: Request, res: Response, next: NextFunction): void {
  const authHeader = req.headers['authorization'];
  if (!authHeader?.startsWith('Bearer ')) {
    res.status(401).json({ success: false, error: 'Missing authorization header' });
    return;
  }

  const token = authHeader.slice(7).trim();
  const device = deviceRepo.findByAuthToken(token);

  if (!device) {
    res.status(401).json({ success: false, error: 'Invalid auth token' });
    return;
  }

  if (device.trustStatus === 'revoked' || device.trustStatus === 'blocked') {
    res.status(403).json({ success: false, error: 'Device access revoked' });
    return;
  }

  const session = device.sessionId ? sessionRepo.findById(device.sessionId) : null;
  if (!session) {
    res.status(403).json({ success: false, error: 'No active session for device' });
    return;
  }

  if (session.status === 'ended' || session.status === 'blocked') {
    res.status(403).json({ success: false, error: `Session is ${session.status}` });
    return;
  }

  // Update last seen
  deviceRepo.updateLastSeen(device.id, req.ip);

  req.device = device;
  req.session = session;
  req.sessionId = session.id;

  next();
}

/**
 * Optional auth — attach device/session if token present, but don't block.
 */
export function optionalAuthMiddleware(req: Request, _res: Response, next: NextFunction): void {
  const authHeader = req.headers['authorization'];
  if (authHeader?.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    const device = dr.findByAuthToken(token);
    if (device) {
      const session = device.sessionId ? sessionRepo.findById(device.sessionId) : null;
      req.device = device;
      if (session) {
        req.session = session;
        req.sessionId = session.id;
      }
    }
  }
  next();
}
