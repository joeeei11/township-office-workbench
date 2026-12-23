import type { IncomingMessage, Server } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocket, WebSocketServer } from 'ws';
import type { AppDb } from '../db/client.js';
import type { SessionRow, UserRow } from '../db/schema.js';
import type { Clock } from '../clock.js';
import type { EventBus } from './events.js';

export const WS_PATH = '/api/v1/ws';
const HEARTBEAT_MS = 30_000;

interface AuthedSocket extends WebSocket {
  isAlive?: boolean;
}

function isTokenValid(db: AppDb, clock: Clock, token: string): boolean {
  if (!token) return false;
  const session = db
    .prepare('SELECT token, user_id, expires_at FROM sessions WHERE token = ?')
    .get(token) as unknown as Pick<SessionRow, 'token' | 'user_id' | 'expires_at'> | undefined;
  if (!session || session.expires_at <= clock.nowIso()) return false;

  const user = db
    .prepare('SELECT id, active FROM users WHERE id = ?')
    .get(session.user_id) as unknown as Pick<UserRow, 'id' | 'active'> | undefined;
  return Boolean(user && user.active === 1);
}

export function attachWebSocketServer(
  server: Server,
  db: AppDb,
  clock: Clock,
  eventBus: EventBus,
): { close: () => void } {
  const wss = new WebSocketServer({ noServer: true });
  const clients = new Set<AuthedSocket>();

  const unsubscribe = eventBus.subscribe((event) => {
    const payload = JSON.stringify(event);
    for (const ws of clients) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(payload);
      }
    }
  });

  const heartbeat = setInterval(() => {
    for (const ws of clients) {
      if (ws.isAlive === false) {
        clients.delete(ws);
        ws.terminate();
        continue;
      }
      ws.isAlive = false;
      ws.ping();
    }
  }, HEARTBEAT_MS);
  heartbeat.unref?.();

  const onUpgrade = (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    let url: URL;
    try {
      url = new URL(req.url ?? '', 'http://127.0.0.1');
    } catch {
      socket.destroy();
      return;
    }

    if (url.pathname !== WS_PATH) {
      return;
    }

    const token =
      url.searchParams.get('token')?.trim() ||
      req.headers.authorization?.replace(/^Bearer\s+/i, '').trim() ||
      '';

    if (!isTokenValid(db, clock, token)) {
      socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }

    wss.handleUpgrade(req, socket, head, (ws: AuthedSocket) => {
      ws.isAlive = true;
      clients.add(ws);

      ws.send(JSON.stringify({ type: 'connected', ts: clock.nowIso() }));

      ws.on('pong', () => {
        ws.isAlive = true;
      });

      ws.on('message', (data) => {
        ws.isAlive = true;
        try {
          const parsed = JSON.parse(String(data)) as { type?: string };
          if (parsed.type === 'ping') {
            ws.send(JSON.stringify({ type: 'pong', ts: clock.nowIso() }));
          }
        } catch {
          // ignore non-JSON messages
        }
      });

      ws.on('close', () => {
        clients.delete(ws);
      });

      ws.on('error', () => {
        clients.delete(ws);
      });
    });
  };

  server.on('upgrade', onUpgrade);

  return {
    close: () => {
      clearInterval(heartbeat);
      unsubscribe();
      server.off('upgrade', onUpgrade);
      for (const ws of clients) {
        ws.close();
      }
      clients.clear();
      wss.close();
    },
  };
}
