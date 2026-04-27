import { WebSocketServer, WebSocket } from 'ws';
import type { IncomingMessage } from 'http';
import type { Server } from 'http';
import { deviceRepo } from '../../core/database/repositories/device.repo';
import { sessionRepo } from '../../core/database/repositories/session.repo';
import { sessionManager } from '../../core/session/session.manager';
import { queueManager } from '../../core/transfer/queue.manager';
import { transferEngine } from '../../core/transfer/transfer.engine';
import { notificationService } from '../../core/notifications/notification.service';
import type { WSMessage } from '../../shared/types';
import { EventEmitter } from 'events';

interface ClientMeta {
  ws: WebSocket;
  deviceId: string;
  sessionId: string;
  isAlive: boolean;
}

class WSServer extends EventEmitter {
  private wss?: WebSocketServer;
  private clients = new Map<string, ClientMeta>(); // sessionId → ClientMeta
  private pingInterval?: NodeJS.Timeout;

  attach(httpServer: Server): void {
    this.wss = new WebSocketServer({ server: httpServer, path: '/ws' });

    this.wss.on('connection', (ws: WebSocket, req: IncomingMessage) => {
      this.handleConnection(ws, req);
    });

    // Ping/pong keepalive
    this.pingInterval = setInterval(() => this.pingAll(), 30_000);

    // Wire engine events → broadcast
    this.wireEvents();

    console.log('[WSServer] attached');
  }

  stop(): void {
    if (this.pingInterval) clearInterval(this.pingInterval);
    this.wss?.close();
  }

  // ── Connection lifecycle ──────────────────────────────

  private handleConnection(ws: WebSocket, req: IncomingMessage): void {
    // Extract auth token from query string: /ws?token=<authToken>
    const url = new URL(req.url ?? '', 'http://localhost');
    const authToken = url.searchParams.get('token');

    if (!authToken) {
      ws.close(4001, 'Missing auth token');
      return;
    }

    const device = deviceRepo.findByAuthToken(authToken);
    if (!device || device.trustStatus !== 'trusted') {
      ws.close(4003, 'Unauthorized');
      return;
    }

    const session = device.sessionId ? sessionRepo.findById(device.sessionId) : null;
    if (!session || session.status === 'ended' || session.status === 'blocked') {
      ws.close(4003, 'Session unavailable');
      return;
    }

    const client: ClientMeta = {
      ws,
      deviceId: device.id,
      sessionId: session.id,
      isAlive: true,
    };

    this.clients.set(session.id, client);
    sessionManager.markConnected(session.id);

    ws.on('message', (data) => this.handleMessage(client, data.toString()));
    ws.on('pong', () => { client.isAlive = true; });
    ws.on('close', () => this.handleDisconnect(client));
    ws.on('error', (err) => {
      console.error('[WSServer] client error:', err.message);
      this.handleDisconnect(client);
    });

    // Send welcome
    this.sendToClient(client, {
      type: 'session:state',
      payload: {
        sessionId: session.id,
        status: session.status,
        permissions: session.permissions,
      },
      sessionId: session.id,
      timestamp: Date.now(),
    });

    // Notify renderer
    this.emit('device:connected', device, session);
    console.log(`[WSServer] ${device.name} connected (session: ${session.id})`);
  }

  private handleDisconnect(client: ClientMeta): void {
    this.clients.delete(client.sessionId);
    sessionManager.markDisconnected(client.sessionId);
    queueManager.interruptSession(client.sessionId);

    const device = deviceRepo.findById(client.deviceId);
    this.emit('device:disconnected', device);
    console.log(`[WSServer] client disconnected (session: ${client.sessionId})`);
  }

  private handleMessage(client: ClientMeta, raw: string): void {
    let msg: WSMessage;
    try {
      msg = JSON.parse(raw) as WSMessage;
    } catch {
      return;
    }

    switch (msg.type) {
      case 'session:heartbeat':
        sessionManager.recordHeartbeat(client.sessionId);
        break;

      case 'transfer:approval_response':
        this.emit('transfer:approval_response', msg.payload);
        break;

      default:
        break;
    }
  }

  // ── Broadcasts ────────────────────────────────────────

  broadcastToSession(sessionId: string, msg: WSMessage): void {
    const client = this.clients.get(sessionId);
    if (client) this.sendToClient(client, msg);
  }

  broadcastToAll(msg: WSMessage): void {
    for (const client of this.clients.values()) {
      this.sendToClient(client, msg);
    }
  }

  private sendToClient(client: ClientMeta, msg: WSMessage): void {
    if (client.ws.readyState === WebSocket.OPEN) {
      try {
        client.ws.send(JSON.stringify(msg));
      } catch {
        // ignore
      }
    }
  }

  // ── Wiring engine events → WS broadcasts ─────────────

  private wireEvents(): void {
    // Transfer progress → relevant session
    transferEngine.on('transfer:progress', (event) => {
      this.broadcastToSession(event.sessionId, {
        type: 'transfer:progress',
        payload: event,
        sessionId: event.sessionId,
        timestamp: Date.now(),
      });
      // Also emit to renderer via IPC (done in main/index.ts)
      this.emit('transfer:progress', event);
    });

    transferEngine.on('transfer:state', (event) => {
      this.emit('transfer:state', event);
    });

    transferEngine.on('transfer:completed', (event) => {
      this.emit('transfer:completed', event);
    });

    sessionManager.on('session:state', (session) => {
      this.broadcastToSession(session.id, {
        type: 'session:state',
        payload: { status: session.status, permissions: session.permissions },
        sessionId: session.id,
        timestamp: Date.now(),
      });
      this.emit('session:state', session);
    });

    notificationService.on('notification', (notification) => {
      this.emit('notification', notification);
    });
  }

  // ── Ping / pong ───────────────────────────────────────

  private pingAll(): void {
    for (const [sessionId, client] of this.clients.entries()) {
      if (!client.isAlive) {
        client.ws.terminate();
        this.clients.delete(sessionId);
        sessionManager.markDisconnected(sessionId);
        continue;
      }
      client.isAlive = false;
      client.ws.ping();
    }
  }

  // ── Info ──────────────────────────────────────────────

  getConnectedSessions(): string[] {
    return [...this.clients.keys()];
  }

  isSessionConnected(sessionId: string): boolean {
    return this.clients.has(sessionId);
  }
}

export const wsServer = new WSServer();
