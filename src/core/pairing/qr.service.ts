import QRCode from 'qrcode';
import { v4 as uuid } from 'uuid';
import { getDb, now } from '../database/db';
import { getLocalIp } from '../../server/network';
import type { PairingQRData, PairingToken } from '../../shared/types';
import type { AppSettings } from '../../shared/types';

const TOKEN_TTL_MS = 10 * 60 * 1000; // 10 minutes

export class QRService {
  async generatePairingQR(settings: AppSettings): Promise<PairingQRData> {
    // Expire any previous unused tokens
    this.expireOldTokens();

    const token = this.createToken();
    const ip = getLocalIp();
    const port = settings.serverPort;
    const url = `http://${ip}:${port}/connect?token=${token.token}`;

    const qrDataUrl = await QRCode.toDataURL(url, {
      errorCorrectionLevel: 'M',
      type: 'image/png',
      width: 320,
      margin: 2,
      color: {
        dark: '#0d1117',
        light: '#ffffff',
      },
    });

    return {
      url,
      token: token.token,
      host: ip,
      port,
      expiresAt: token.expiresAt,
      qrDataUrl,
    };
  }

  createToken(): PairingToken {
    const token: PairingToken = {
      token: `sl_${uuid().replace(/-/g, '')}`,
      expiresAt: now() + TOKEN_TTL_MS,
      used: false,
      createdAt: now(),
    };

    getDb().prepare(`
      INSERT INTO pairing_tokens (token, expires_at, used, created_at)
      VALUES (?, ?, 0, ?)
    `).run(token.token, token.expiresAt, token.createdAt);

    return token;
  }

  validateToken(token: string): { valid: boolean; reason?: string } {
    const row = getDb()
      .prepare('SELECT * FROM pairing_tokens WHERE token = ?')
      .get(token) as { token: string; expires_at: number; used: number } | undefined;

    if (!row) return { valid: false, reason: 'Token not found' };
    if (row.used) return { valid: false, reason: 'Token already used' };
    if (now() > row.expires_at) return { valid: false, reason: 'Token expired' };

    return { valid: true };
  }

  consumeToken(token: string): void {
    getDb()
      .prepare('UPDATE pairing_tokens SET used = 1 WHERE token = ?')
      .run(token);
  }

  revokeAllTokens(): void {
    getDb().prepare('UPDATE pairing_tokens SET used = 1 WHERE used = 0').run();
  }

  private expireOldTokens(): void {
    getDb()
      .prepare('DELETE FROM pairing_tokens WHERE expires_at < ? OR used = 1')
      .run(now());
  }
}

export const qrService = new QRService();
