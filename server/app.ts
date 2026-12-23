import fs from 'node:fs';
import path from 'node:path';
import { Hono } from 'hono';
import { serveStatic } from '@hono/node-server/serve-static';
import type { AppDb } from './db/client.js';
import { systemClock, type Clock } from './clock.js';
import { createAuthRoutes } from './routes/auth.js';
import { createSettingsRoutes } from './routes/settings.js';
import { createTaskRoutes } from './routes/tasks.js';
import { createTemplateRoutes } from './routes/templates.js';
import { createUserRoutes } from './routes/users.js';
import { createDashboardRoutes } from './routes/dashboard.js';
import { createEventRoutes } from './routes/events.js';
import { createResourceRoutes } from './routes/resources.js';
import { createSummaryRoutes } from './routes/summaries.js';
import { EventBus } from './services/events.js';
import { LocalDiskStorageAdapter, type StorageAdapter } from './services/storage.js';
import { OpenAiCompatibleLlmClient, type LlmClient } from './services/llm.js';
import { HttpWechatAuthClient, type WechatAuthClient } from './auth/wechat.js';
import type { AppEnv } from './auth/middleware.js';

export interface CreateAppOptions {
  db: AppDb;
  clock?: Clock;
  staticDir?: string;
  eventBus?: EventBus;
  storage?: StorageAdapter;
  llmClient?: LlmClient;
  wechatClient?: WechatAuthClient;
}

export function createApp(options: CreateAppOptions): Hono<AppEnv> {
  const {
    db,
    clock = systemClock,
    staticDir,
    eventBus = new EventBus(),
    storage = new LocalDiskStorageAdapter(path.resolve(process.cwd(), 'data', 'uploads')),
    llmClient = new OpenAiCompatibleLlmClient(),
    wechatClient = new HttpWechatAuthClient(),
  } = options;
  const app = new Hono<AppEnv>();

  app.get('/api/v1/health', (c) => {
    return c.json({ ok: true, today: clock.today() });
  });

  app.route('/api/v1/auth', createAuthRoutes(db, clock, wechatClient));
  app.route('/api/v1/settings', createSettingsRoutes(db, clock, llmClient));
  app.route('/api/v1/tasks', createTaskRoutes(db, clock, eventBus));
  app.route('/api/v1/templates', createTemplateRoutes(db, clock));
  app.route('/api/v1/users', createUserRoutes(db, clock));
  app.route('/api/v1/dashboard', createDashboardRoutes(db, clock));
  app.route('/api/v1/events', createEventRoutes(db, clock, eventBus));
  app.route('/api/v1/resources', createResourceRoutes(db, clock, storage, eventBus));
  app.route('/api/v1/summaries', createSummaryRoutes(db, clock, llmClient, eventBus));

  if (staticDir && fs.existsSync(staticDir)) {
    const relativeRoot = path.relative(process.cwd(), staticDir) || '.';
    app.use('/*', serveStatic({ root: relativeRoot }));
    app.get('*', (c) => {
      if (c.req.path.startsWith('/api/')) {
        return c.json({ error: 'NOT_FOUND', message: '接口不存在' }, 404);
      }
      const indexHtml = path.join(staticDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        return c.html(fs.readFileSync(indexHtml, 'utf-8'));
      }
      return c.text('Not Found', 404);
    });
  }

  return app;
}
