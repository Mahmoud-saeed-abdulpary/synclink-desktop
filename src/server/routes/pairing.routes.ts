import { Router } from 'express';
import type { Request, Response } from 'express';
import { pairingService } from '../../core/pairing/pairing.service';
import { ok, err } from '../../shared/types';

export const pairingRouter = Router();

/**
 * POST /api/pairing/connect
 * Called by mobile browser after scanning QR.
 * Body: { token, deviceName, deviceType, platform, pairingPassword? }
 */
pairingRouter.post('/connect', async (req: Request, res: Response) => {
  try {
    const {
      token,
      deviceName,
      deviceType = 'mobile',
      platform = 'unknown',
      pairingPassword,
    } = req.body as {
      token: string;
      deviceName: string;
      deviceType?: string;
      platform?: string;
      pairingPassword?: string;
    };

    if (!token) {
      res.status(400).json(err('token is required'));
      return;
    }

    if (!deviceName?.trim()) {
      res.status(400).json(err('deviceName is required'));
      return;
    }

    const result = await pairingService.pair({
      token,
      deviceName: deviceName.trim(),
      deviceType: deviceType as 'mobile' | 'tablet' | 'unknown',
      platform,
      userAgent: req.headers['user-agent'] ?? '',
      ipAddress: req.ip ?? '',
      pairingPassword,
    });

    // Issue a JWT for subsequent API calls
    const jwt = pairingService.issueJWT(result.device.id);

    res.json(ok({
      authToken: result.device.authToken,
      jwt,
      device: {
        id: result.device.id,
        name: result.device.name,
        type: result.device.type,
      },
      session: {
        id: result.session.id,
        name: result.session.name,
        permissions: result.session.permissions,
        passwordEnabled: result.session.passwordEnabled,
        passwordMode: result.session.passwordMode,
      },
    }));
  } catch (e: unknown) {
    const message = e instanceof Error ? e.message : 'Pairing failed';
    res.status(400).json(err(message));
  }
});

/**
 * GET /connect
 * Landing page shown when user opens QR URL in mobile browser.
 * Serves the mobile browser UI (handled separately via static files).
 */
pairingRouter.get('/', (_req: Request, res: Response) => {
  // This route is handled by the static file middleware (mobile UI index.html)
  // This handler is a fallback
  res.redirect('/mobile');
});
