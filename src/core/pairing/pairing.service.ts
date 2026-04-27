import { v4 as uuid } from 'uuid';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { deviceRepo } from '../database/repositories/device.repo';
import { sessionRepo } from '../database/repositories/session.repo';
import { settingsRepo } from '../database/repositories/settings.repo';
import { qrService } from './qr.service';
import { now } from '../database/db';
import type { Device, Session } from '../../shared/types';
import { DEFAULT_PERMISSIONS } from '../../shared/types';
import path from 'path';
import os from 'os';

const JWT_SECRET = process.env.SYNCLINK_JWT_SECRET ?? 'synclink-local-secret-change-in-prod';

export interface PairRequest {
  token: string;
  deviceName: string;
  deviceType: Device['type'];
  platform: string;
  userAgent: string;
  ipAddress: string;
  pairingPassword?: string;
}

export interface PairResult {
  device: Device;
  session: Session;
  authToken: string;
}

export class PairingService {
  async pair(req: PairRequest): Promise<PairResult> {
    const settings = settingsRepo.get();

    // 1. Validate QR token
    const validation = qrService.validateToken(req.token);
    if (!validation.valid) {
      throw new Error(validation.reason ?? 'Invalid pairing token');
    }

    // 2. Validate pairing password if required
    if (settings.requirePairingPassword && settings.pairingPasswordHash) {
      if (!req.pairingPassword) {
        throw new Error('Pairing password required');
      }
      const match = await bcrypt.compare(req.pairingPassword, settings.pairingPasswordHash);
      if (!match) {
        throw new Error('Incorrect pairing password');
      }
    }

    // 3. Consume token (one-time use)
    qrService.consumeToken(req.token);

    // 4. Create device
    const authToken = this.generateAuthToken();
    const device: Device = {
      id: uuid(),
      name: req.deviceName,
      type: req.deviceType,
      platform: req.platform,
      userAgent: req.userAgent,
      ipAddress: req.ipAddress,
      authToken,
      trustStatus: 'trusted',
      lastSeen: now(),
      createdAt: now(),
      sessionId: null,
      avatar: null,
    };

    deviceRepo.insert(device);

    // 5. Create session for device
    const session = this.createSessionForDevice(device, settings.defaultSavePath);
    deviceRepo.updateSessionId(device.id, session.id);
    device.sessionId = session.id;

    return { device, session, authToken };
  }

  verifyAuthToken(token: string): { deviceId: string } | null {
    try {
      const payload = jwt.verify(token, JWT_SECRET) as { deviceId: string };
      return payload;
    } catch {
      return null;
    }
  }

  private generateAuthToken(): string {
    // We store a raw token in the DB and also use JWT for API auth
    const rawToken = `sl_auth_${uuid().replace(/-/g, '')}`;
    return rawToken;
  }

  issueJWT(deviceId: string): string {
    return jwt.sign({ deviceId }, JWT_SECRET, { expiresIn: '365d' });
  }

  private createSessionForDevice(device: Device, defaultSavePath: string): Session {
    const sessionName = `${device.name} Session`;
    const savePath = defaultSavePath
      ? path.join(defaultSavePath, device.name.replace(/[^a-zA-Z0-9]/g, '_'))
      : path.join(os.homedir(), 'SyncLink', device.name.replace(/[^a-zA-Z0-9]/g, '_'));

    const session: Session = {
      id: uuid(),
      deviceId: device.id,
      name: sessionName,
      status: 'active',
      savePath,
      permissions: { ...DEFAULT_PERMISSIONS },
      passwordEnabled: false,
      passwordHash: null,
      passwordMode: 'none',
      rememberPassword: false,
      connectionState: 'connected',
      lastSyncAt: now(),
      expiresAt: null,
      heartbeatAt: now(),
      createdAt: now(),
      updatedAt: now(),
    };

    sessionRepo.insert(session);
    return session;
  }
}

export const pairingService = new PairingService();
