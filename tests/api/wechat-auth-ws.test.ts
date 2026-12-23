import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';
import { openDatabase, type DbHandle } from '../../server/db/client.js';
import { seedDatabase } from '../../server/db/seed.js';
import { createApp } from '../../server/app.js';
import { createFixedClock } from '../../server/clock.js';
import type { WechatAuthClient } from '../../server/auth/wechat.js';
import { EventBus } from '../../server/services/events.js';
import { attachWebSocketServer } from '../../server/services/ws.js';

describe('Seam 1: V2 WeChat code2Session Auth, Bind Ticket & WebSocket Sync', () => {
  let tmpDir: string;
  let handle: DbHandle;
  const clock = createFixedClock('2026-12-22T02:00:00.000Z');

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'govern-wx-'));
    handle = openDatabase(path.join(tmpDir, 'test.db'));
    seedDatabase(handle.db, clock);
  });

  afterEach(() => {
    handle.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('returns 501 WECHAT_NOT_CONFIGURED when client is unconfigured', async () => {
    const unconfigured: WechatAuthClient = {
      isConfigured: () => false,
      code2Session: async () => {
        throw new Error('should not be called');
      },
    };
    const app = createApp({ db: handle.db, clock, wechatClient: unconfigured });
    const res = await app.request('/api/v1/auth/wechat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: 'abc' }),
    });
    expect(res.status).toBe(501);
    expect(((await res.json()) as { error: string }).error).toBe('WECHAT_NOT_CONFIGURED');
  });

  it('handles unbound -> bindTicket -> bind -> bound login -> duplicate 409 -> unbind', async () => {
    const fakeWx: WechatAuthClient = {
      isConfigured: () => true,
      code2Session: async (code) => ({
        openid: code === 'code_user_a' ? 'openid_a' : 'openid_b',
        unionid: code === 'code_user_a' ? 'union_a' : null,
      }),
    };
    const app = createApp({ db: handle.db, clock, wechatClient: fakeWx });

    // First WeChat login returns unbound + bindTicket
    const wx1 = await app.request('/api/v1/auth/wechat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: 'code_user_a' }),
    });
    expect(wx1.status).toBe(200);
    const body1 = (await wx1.json()) as { status: string; bindTicket: string };
    expect(body1.status).toBe('unbound');
    expect(body1.bindTicket).toBeTruthy();

    // Bind ticket to sunyl
    const bindRes = await app.request('/api/v1/auth/wechat/bind', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        bindTicket: body1.bindTicket,
        username: 'sunyl',
        password: 'staff123',
      }),
    });
    expect(bindRes.status).toBe(200);
    const bindBody = (await bindRes.json()) as {
      status: string;
      token: string;
      user: { username: string; wechatOpenidBound: boolean };
    };
    expect(bindBody.status).toBe('authenticated');
    expect(bindBody.user.username).toBe('sunyl');
    expect(bindBody.user.wechatOpenidBound).toBe(true);

    // Reusing consumed ticket is rejected
    const reuseRes = await app.request('/api/v1/auth/wechat/bind', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        bindTicket: body1.bindTicket,
        username: 'zhouht',
        password: 'admin123',
      }),
    });
    expect(reuseRes.status).toBe(400);

    // Subsequent WeChat login is immediately authenticated
    const wx2 = await app.request('/api/v1/auth/wechat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: 'code_user_a' }),
    });
    expect(wx2.status).toBe(200);
    expect(((await wx2.json()) as { status: string }).status).toBe('authenticated');

    // Unbind clears wechat_openid
    const unbindRes = await app.request('/api/v1/auth/wechat/bind', {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${bindBody.token}` },
    });
    expect(unbindRes.status).toBe(200);

    const wx3 = await app.request('/api/v1/auth/wechat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: 'code_user_a' }),
    });
    expect(((await wx3.json()) as { status: string }).status).toBe('unbound');
  });

  it('rejects expired bindTicket after 5 minutes', async () => {
    const fakeWx: WechatAuthClient = {
      isConfigured: () => true,
      code2Session: async () => ({ openid: 'openid_exp' }),
    };
    const app1 = createApp({ db: handle.db, clock, wechatClient: fakeWx });
    const wx = await app1.request('/api/v1/auth/wechat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: 'c' }),
    });
    const { bindTicket } = (await wx.json()) as { bindTicket: string };

    const laterClock = createFixedClock('2026-12-22T02:06:00.000Z');
    const app2 = createApp({ db: handle.db, clock: laterClock, wechatClient: fakeWx });
    const res = await app2.request('/api/v1/auth/wechat/bind', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ bindTicket, username: 'sunyl', password: 'staff123' }),
    });
    expect(res.status).toBe(400);
  });

  it('authenticates /api/v1/ws, handles ping/pong, and broadcasts EventBus events', async () => {
    const eventBus = new EventBus();
    const app = createApp({ db: handle.db, clock, eventBus });
    const loginRes = await app.request('/api/v1/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'zhouht', password: 'admin123' }),
    });
    const { token } = (await loginRes.json()) as { token: string };

    const server = http.createServer();
    const wsHandle = attachWebSocketServer(server, handle.db, clock, eventBus);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const address = server.address() as { port: number };
    const baseUrl = `ws://127.0.0.1:${address.port}/api/v1/ws`;

    try {
      // Invalid token rejected with 401
      await expect(
        new Promise<void>((resolve, reject) => {
          const bad = new WebSocket(`${baseUrl}?token=bad`);
          bad.on('open', () => reject(new Error('should not open')));
          bad.on('unexpected-response', (_req, res) => {
            expect(res.statusCode).toBe(401);
            resolve();
          });
          bad.on('error', () => resolve());
        }),
      ).resolves.toBeUndefined();

      // Valid token connects, receives connected + pong + EventBus broadcast
      const messages: Array<{ type: string; entity?: string }> = [];
      const ws = new WebSocket(`${baseUrl}?token=${token}`);
      ws.on('message', (data) => {
        messages.push(JSON.parse(String(data)) as { type: string; entity?: string });
      });
      await new Promise<void>((resolve, reject) => {
        ws.on('open', () => resolve());
        ws.on('error', reject);
      });

      ws.send(JSON.stringify({ type: 'ping' }));
      eventBus.emit({ type: 'update', entity: 'task', id: 42, ts: clock.nowIso() });

      await new Promise((r) => setTimeout(r, 120));
      expect(messages.some((m) => m.type === 'connected')).toBe(true);
      expect(messages.some((m) => m.type === 'pong')).toBe(true);
      expect(messages.some((m) => m.type === 'update' && m.entity === 'task')).toBe(true);
      ws.close();
    } finally {
      wsHandle.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
