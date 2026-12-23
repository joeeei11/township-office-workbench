import type { Server } from 'node:http';
import { serve } from '@hono/node-server';
import path from 'node:path';
import { openDatabase } from './db/client.js';
import { seedDatabase } from './db/seed.js';
import { systemClock } from './clock.js';
import { createApp } from './app.js';
import { ensureInstancesForRange } from './services/recurrence.js';
import { LocalDiskStorageAdapter } from './services/storage.js';
import { EventBus } from './services/events.js';
import { attachWebSocketServer } from './services/ws.js';

const PORT = Number(process.env.PORT ?? 3001);
const DATA_DIR = process.env.DATA_DIR ?? path.resolve(process.cwd(), 'data');
const DB_PATH = process.env.DB_PATH ?? path.join(DATA_DIR, 'workbench.db');
const UPLOADS_DIR = process.env.UPLOADS_DIR ?? path.join(DATA_DIR, 'uploads');
const STATIC_DIR = path.resolve(process.cwd(), 'dist', 'web');

const handle = openDatabase(DB_PATH);
seedDatabase(handle.db, systemClock);

// Lightweight hourly tick to ensure today's recurring routine instances exist
const tickRecurrence = () => {
  try {
    ensureInstancesForRange(handle.db, systemClock.nowIso(), systemClock.today(), systemClock.today());
  } catch (err) {
    console.error('Recurrence tick error:', err);
  }
};
tickRecurrence();
setInterval(tickRecurrence, 60 * 60 * 1000).unref();

const eventBus = new EventBus();
const app = createApp({
  db: handle.db,
  clock: systemClock,
  staticDir: STATIC_DIR,
  storage: new LocalDiskStorageAdapter(UPLOADS_DIR),
  eventBus,
});

const server = serve({ fetch: app.fetch, port: PORT }, (info) => {
  console.log(`Township Workbench API running at http://localhost:${info.port}`);
});

attachWebSocketServer(server as unknown as Server, handle.db, systemClock, eventBus);
