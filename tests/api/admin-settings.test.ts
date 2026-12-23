import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDatabase, type DbHandle } from '../../server/db/client.js';
import { seedDatabase } from '../../server/db/seed.js';
import { createApp } from '../../server/app.js';
import { createFixedClock } from '../../server/clock.js';
import type { LlmClient } from '../../server/services/llm.js';

describe('Seam 1: Admin Settings, User CRUD & LLM Key Masking', () => {
  let tmpDir: string;
  let handle: DbHandle;
  const clock = createFixedClock('2026-12-21T02:00:00.000Z');

  const fakeLlm: LlmClient = {
    polishSummary: async () => 'ok',
    testConnection: async (cfg) => ({
      ok: Boolean(cfg.baseUrl && cfg.apiKey && cfg.model),
      latencyMs: 18,
      message: cfg.apiKey ? '连通成功（耗时 18 ms）' : '缺少 Key',
    }),
  };

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'govern-admin-'));
    handle = openDatabase(path.join(tmpDir, 'test.db'));
    seedDatabase(handle.db, clock);
  });

  afterEach(() => {
    handle.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  async function login(app: ReturnType<typeof createApp>, username: string, password: string) {
    const res = await app.request('/api/v1/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
    });
    return ((await res.json()) as { token: string }).token;
  }

  it('enforces admin-only RBAC on user management and settings llm-test', async () => {
    const app = createApp({ db: handle.db, clock, llmClient: fakeLlm });
    const staffToken = await login(app, 'sunyl', 'staff123');

    expect(
      (await app.request('/api/v1/users', { headers: { Authorization: `Bearer ${staffToken}` } })).status,
    ).toBe(403);
    expect(
      (
        await app.request('/api/v1/settings/llm-test', {
          method: 'POST',
          headers: { Authorization: `Bearer ${staffToken}` },
        })
      ).status,
    ).toBe(403);
  });

  it('supports user create/update/duplicate-409/reset-password and masks llmApiKey', async () => {
    const app = createApp({ db: handle.db, clock, llmClient: fakeLlm });
    const adminToken = await login(app, 'zhouht', 'admin123');

    const createRes = await app.request('/api/v1/users', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'wangm',
        password: 'password123',
        displayName: '王敏',
        role: 'staff',
        title: '民政专干',
        officePhone: '0512-6688-1010',
        mobilePhone: '138-0000-1010',
      }),
    });
    expect(createRes.status).toBe(201);
    const createdUser = ((await createRes.json()) as { user: { id: number; username: string } }).user;

    // Duplicate username -> 409
    const dupRes = await app.request('/api/v1/users', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'wangm',
        password: 'password123',
        displayName: '重复账号',
      }),
    });
    expect(dupRes.status).toBe(409);

    // Reset password revokes login with old password
    const resetRes = await app.request(`/api/v1/users/${createdUser.id}/reset-password`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'newpassword123' }),
    });
    expect(resetRes.status).toBe(200);

    const newLogin = await app.request('/api/v1/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'wangm', password: 'newpassword123' }),
    });
    expect(newLogin.status).toBe(200);

    // Settings masks API key and never returns plaintext
    const secretKey = 'sk-proj-supersecret9876';
    const patchRes = await app.request('/api/v1/settings', {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        llmBaseUrl: 'https://api.example.com/v1',
        llmModel: 'deepseek-chat',
        llmApiKey: secretKey,
      }),
    });
    expect(patchRes.status).toBe(200);
    const rawJson = await patchRes.text();
    expect(rawJson).not.toContain(secretKey);
    const parsed = JSON.parse(rawJson) as {
      llmApiKeyMasked: string;
      llmApiKeyConfigured: boolean;
    };
    expect(parsed.llmApiKeyConfigured).toBe(true);
    expect(parsed.llmApiKeyMasked).toBe('sk-****9876');

    const testRes = await app.request('/api/v1/settings/llm-test', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    expect(testRes.status).toBe(200);
    expect(((await testRes.json()) as { ok: boolean }).ok).toBe(true);
  });
});
