import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDatabase, type DbHandle } from '../../server/db/client.js';
import { seedDatabase } from '../../server/db/seed.js';
import { createApp } from '../../server/app.js';
import { createFixedClock } from '../../server/clock.js';
import { LlmError, type LlmClient } from '../../server/services/llm.js';

describe('Seam 1: Dual-mode AI Weekly Summary & Archive', () => {
  let tmpDir: string;
  let handle: DbHandle;
  // Monday 2026-12-21
  const clock = createFixedClock('2026-12-21T02:00:00.000Z');

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'govern-sum-'));
    handle = openDatabase(path.join(tmpDir, 'test.db'));
    seedDatabase(handle.db, clock);
  });

  afterEach(() => {
    handle.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  async function loginAdmin(app: ReturnType<typeof createApp>) {
    const res = await app.request('/api/v1/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'zhouht', password: 'admin123' }),
    });
    return ((await res.json()) as { token: string }).token;
  }

  function configureLlm() {
    const now = clock.nowIso();
    const stmt = handle.db.prepare(
      'INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)',
    );
    stmt.run('llmBaseUrl', 'https://api.example.com/v1', now);
    stmt.run('llmApiKey', 'sk-test-secret-1234', now);
    stmt.run('llmModel', 'gpt-4o-mini', now);
  }

  it('generates deterministic Monday-Sunday rule draft with zero LLM config', async () => {
    const app = createApp({ db: handle.db, clock });
    const token = await loginAdmin(app);

    const draftRes = await app.request('/api/v1/summaries/draft', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    expect(draftRes.status).toBe(200);
    const body = (await draftRes.json()) as {
      periodStart: string;
      periodEnd: string;
      stats: { totalSourceCount: number; adhocDone: number };
      sourceTasks: Array<{ id: number }>;
      ruleDraftText: string;
    };
    expect(body.periodStart).toBe('2026-12-21');
    expect(body.periodEnd).toBe('2026-12-27');
    expect(body.stats.totalSourceCount).toBe(body.sourceTasks.length);
    expect(body.ruleDraftText).toContain('一、本周总体完成情况');
    expect(body.ruleDraftText).toContain('四、下周工作打算');
    expect(body.stats.adhocDone).toBeGreaterThanOrEqual(1);

    // Polish without LLM config returns graceful 400 fallback
    const polishRes = await app.request('/api/v1/summaries/polish', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        periodStart: body.periodStart,
        periodEnd: body.periodEnd,
        ruleDraftText: body.ruleDraftText,
        stats: body.stats,
      }),
    });
    expect(polishRes.status).toBe(400);
    expect(((await polishRes.json()) as { fallback: boolean; error: string }).error).toBe(
      'LLM_NOT_CONFIGURED',
    );
  });

  it('polishes via injected LlmClient and handles timeout fallback gracefully', async () => {
    configureLlm();
    const successClient: LlmClient = {
      polishSummary: async () => '一、本周总体完成情况\n润色后的政务公文周报正文。',
      testConnection: async () => ({ ok: true, latencyMs: 12, message: 'ok' }),
    };
    const app = createApp({ db: handle.db, clock, llmClient: successClient });
    const token = await loginAdmin(app);

    const draft = (await (
      await app.request('/api/v1/summaries/draft', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      })
    ).json()) as {
      periodStart: string;
      periodEnd: string;
      title: string;
      ruleDraftText: string;
      stats: { totalSourceCount: number };
      sourceTasks: Array<{ id: number }>;
    };

    const okPolish = await app.request('/api/v1/summaries/polish', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        periodStart: draft.periodStart,
        periodEnd: draft.periodEnd,
        ruleDraftText: draft.ruleDraftText,
        stats: draft.stats,
      }),
    });
    expect(okPolish.status).toBe(200);
    const polished = (await okPolish.json()) as { polishedText: string; mode: string };
    expect(polished.mode).toBe('llm_polished');
    expect(polished.polishedText).toContain('润色后的政务公文周报正文');

    // Timeout fallback path
    const timeoutClient: LlmClient = {
      polishSummary: async () => {
        throw new LlmError('LLM_TIMEOUT', 'AI 润色请求超时，已保留当前初稿');
      },
      testConnection: async () => ({ ok: false, latencyMs: 0, message: 'timeout' }),
    };
    const appTimeout = createApp({ db: handle.db, clock, llmClient: timeoutClient });
    const failPolish = await appTimeout.request('/api/v1/summaries/polish', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        periodStart: draft.periodStart,
        periodEnd: draft.periodEnd,
        ruleDraftText: draft.ruleDraftText,
        stats: draft.stats,
      }),
    });
    expect(failPolish.status).toBe(504);
    expect(((await failPolish.json()) as { fallback: boolean }).fallback).toBe(true);

    // Archive CRUD
    const saveRes = await app.request('/api/v1/summaries', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        periodStart: draft.periodStart,
        periodEnd: draft.periodEnd,
        title: draft.title,
        ruleDraftText: draft.ruleDraftText,
        finalText: polished.polishedText,
        mode: 'llm_polished',
        stats: draft.stats,
        sourceTaskIds: draft.sourceTasks.map((t) => t.id),
      }),
    });
    expect(saveRes.status).toBe(201);
    const savedId = ((await saveRes.json()) as { summary: { id: number } }).summary.id;

    const listRes = await app.request('/api/v1/summaries', {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(listRes.status).toBe(200);
    expect(((await listRes.json()) as { items: Array<{ id: number }> }).items.length).toBe(1);

    const patchRes = await app.request(`/api/v1/summaries/${savedId}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: '修改后的周报标题' }),
    });
    expect(patchRes.status).toBe(200);
    expect(((await patchRes.json()) as { summary: { title: string } }).summary.title).toBe(
      '修改后的周报标题',
    );

    const delRes = await app.request(`/api/v1/summaries/${savedId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(delRes.status).toBe(200);
  });
});
