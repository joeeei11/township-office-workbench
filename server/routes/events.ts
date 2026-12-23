import { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import type { AppDb } from '../db/client.js';
import { createRequireAuth, type AppEnv } from '../auth/middleware.js';
import type { Clock } from '../clock.js';
import type { EventBus } from '../services/events.js';

export function createEventRoutes(db: AppDb, clock: Clock, eventBus: EventBus): Hono<AppEnv> {
  const router = new Hono<AppEnv>();
  const requireAuth = createRequireAuth(db, clock);

  router.get('/', requireAuth, (c) => {
    return streamSSE(c, async (stream) => {
      await stream.writeSSE({
        event: 'connected',
        data: JSON.stringify({ ok: true, ts: clock.nowIso() }),
      });

      const unsubscribe = eventBus.subscribe((evt) => {
        void stream.writeSSE({
          event: 'sync',
          data: JSON.stringify(evt),
        });
      });

      const heartbeat = setInterval(() => {
        void stream.writeSSE({
          event: 'ping',
          data: clock.nowIso(),
        });
      }, 25_000);

      await new Promise<void>((resolve) => {
        const cleanup = () => {
          clearInterval(heartbeat);
          unsubscribe();
          resolve();
        };
        stream.onAbort(cleanup);
        c.req.raw.signal.addEventListener('abort', cleanup, { once: true });
      });
    });
  });

  return router;
}
