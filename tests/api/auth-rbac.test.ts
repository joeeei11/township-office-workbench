import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDatabase, type DbHandle } from '../../server/db/client.js';
import type { UserRow } from '../../server/db/schema.js';
import { seedDatabase } from '../../server/db/seed.js';
import { createApp } from '../../server/app.js';
import { createFixedClock } from '../../server/clock.js';

describe('Seam 1: Auth, 30-day sessions, WeChat stub & RBAC', () => {
  let tmpDir: string;
  let handle: DbHandle;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'govern-test-'));
    handle = openDatabase(path.join(tmpDir, 'test.db'));
    seedDatabase(handle.db, createFixedClock('2026-12-21T02:00:00.000Z'));
  });

  afterEach(() => {
    handle.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('seeds admin, staff users, and default orgName with nullable unique wechat_openid', async () => {
    const app = createApp({ db: handle.db, clock: createFixedClock('2026-12-21T02:00:00.000Z') });
    const pub = await app.request('/api/v1/settings/public');
    expect(pub.status).toBe(200);
    expect(await pub.json()).toEqual({ orgName: '乡镇党政办公室协同工作台' });

    const adminRow = handle.db.prepare('SELECT * FROM users WHERE username = ?').get('zhouht') as
      | UserRow
      | undefined;
    expect(adminRow?.role).toBe('admin');
    expect(adminRow?.wechat_openid).toBeNull();

    handle.db.prepare('UPDATE users SET wechat_openid = ? WHERE username = ?').run('wx_openid_1', 'zhouht');
    expect(() =>
      handle.db.prepare('UPDATE users SET wechat_openid = ? WHERE username = ?').run('wx_openid_1', 'sunyl'),
    ).toThrow();
  });

  it('logs in with valid credentials, rejects invalid password, and supports logout revocation', async () => {
    const clock = createFixedClock('2026-12-21T02:00:00.000Z');
    const app = createApp({ db: handle.db, clock });

    const bad = await app.request('/api/v1/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'zhouht', password: 'wrong' }),
    });
    expect(bad.status).toBe(401);

    const login = await app.request('/api/v1/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'zhouht', password: 'admin123' }),
    });
    expect(login.status).toBe(200);
    const data = (await login.json()) as {
      token: string;
      user: { username: string; role: string; passwordHash?: string; password_hash?: string };
    };
    expect(data.token).toBeTruthy();
    expect(data.user.username).toBe('zhouht');
    expect(data.user.passwordHash).toBeUndefined();
    expect(data.user.password_hash).toBeUndefined();

    const me = await app.request('/api/v1/auth/me', {
      headers: { Authorization: `Bearer ${data.token}` },
    });
    expect(me.status).toBe(200);

    const logout = await app.request('/api/v1/auth/logout', {
      method: 'POST',
      headers: { Authorization: `Bearer ${data.token}` },
    });
    expect(logout.status).toBe(200);

    const meAfter = await app.request('/api/v1/auth/me', {
      headers: { Authorization: `Bearer ${data.token}` },
    });
    expect(meAfter.status).toBe(401);
  });

  it('expires sessions after 30 days using injected Clock', async () => {
    const loginApp = createApp({ db: handle.db, clock: createFixedClock('2026-12-21T02:00:00.000Z') });
    const res = await loginApp.request('/api/v1/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'zhouht', password: 'admin123' }),
    });
    const { token } = (await res.json()) as { token: string };

    const day29App = createApp({ db: handle.db, clock: createFixedClock('2027-01-19T02:00:00.000Z') });
    expect(
      (await day29App.request('/api/v1/auth/me', { headers: { Authorization: `Bearer ${token}` } })).status,
    ).toBe(200);

    const day31App = createApp({ db: handle.db, clock: createFixedClock('2027-01-21T02:00:00.000Z') });
    expect(
      (await day31App.request('/api/v1/auth/me', { headers: { Authorization: `Bearer ${token}` } })).status,
    ).toBe(401);
  });

  it('returns 501 stub for WeChat login endpoint', async () => {
    const app = createApp({ db: handle.db, clock: createFixedClock('2026-12-21T02:00:00.000Z') });
    const res = await app.request('/api/v1/auth/wechat', { method: 'POST' });
    expect(res.status).toBe(501);
    const body = (await res.json()) as { error: string };
    expect(body.error).toBe('WECHAT_NOT_CONFIGURED');
  });

  it('enforces admin-only RBAC on settings endpoints', async () => {
    const app = createApp({ db: handle.db, clock: createFixedClock('2026-12-21T02:00:00.000Z') });

    const staffLogin = await app.request('/api/v1/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'sunyl', password: 'staff123' }),
    });
    const { token: staffToken } = (await staffLogin.json()) as { token: string };

    expect(
      (await app.request('/api/v1/settings', { headers: { Authorization: `Bearer ${staffToken}` } })).status,
    ).toBe(403);
    expect(
      (
        await app.request('/api/v1/settings', {
          method: 'PATCH',
          headers: { Authorization: `Bearer ${staffToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ orgName: '越权修改' }),
        })
      ).status,
    ).toBe(403);

    const adminLogin = await app.request('/api/v1/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'zhouht', password: 'admin123' }),
    });
    const { token: adminToken } = (await adminLogin.json()) as { token: string };

    const patchRes = await app.request('/api/v1/settings', {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ orgName: '青山镇党政办协同工作台' }),
    });
    expect(patchRes.status).toBe(200);
    const body = (await patchRes.json()) as {
      orgName: string;
      llmApiKey?: string;
      llmApiKeyConfigured: boolean;
    };
    expect(body.orgName).toBe('青山镇党政办协同工作台');
    expect(body.llmApiKey).toBeUndefined();
    expect(body.llmApiKeyConfigured).toBe(false);
  });
});
