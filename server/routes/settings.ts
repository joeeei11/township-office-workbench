import { Hono } from 'hono';
import { z } from 'zod';
import type { AppDb } from '../db/client.js';
import type { SettingRow } from '../db/schema.js';
import { DEFAULT_ORG_NAME } from '../db/seed.js';
import { createRequireAuth, requireAdmin, type AppEnv } from '../auth/middleware.js';
import type { Clock } from '../clock.js';
import type { AdminSettingsDto } from '../../shared/types.js';
import { OpenAiCompatibleLlmClient, type LlmClient } from '../services/llm.js';

const updateSettingsSchema = z.object({
  orgName: z.string().trim().min(1, '单位名称不能为空').max(60).optional(),
  llmBaseUrl: z.string().trim().max(500).optional(),
  llmModel: z.string().trim().max(120).optional(),
  llmApiKey: z.string().trim().max(500).optional(),
  clearLlmApiKey: z.boolean().optional(),
});

const testLlmSchema = z.object({
  llmBaseUrl: z.string().trim().max(500).optional(),
  llmModel: z.string().trim().max(120).optional(),
  llmApiKey: z.string().trim().max(500).optional(),
});

function readSetting(db: AppDb, key: string, fallback = ''): string {
  const row = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(key) as
    | Pick<SettingRow, 'value'>
    | undefined;
  return row?.value ?? fallback;
}

function writeSetting(db: AppDb, key: string, value: string, nowIso: string): void {
  db.prepare(`
    INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
  `).run(key, value, nowIso);
}

export function maskSecret(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return '';
  if (trimmed.length <= 8) return '****';
  return `${trimmed.slice(0, 3)}****${trimmed.slice(-4)}`;
}

function getAdminSettings(db: AppDb): AdminSettingsDto {
  const rawKey = readSetting(db, 'llmApiKey', '');
  return {
    orgName: readSetting(db, 'orgName', DEFAULT_ORG_NAME),
    llmBaseUrl: readSetting(db, 'llmBaseUrl', ''),
    llmModel: readSetting(db, 'llmModel', ''),
    llmApiKeyMasked: maskSecret(rawKey),
    llmApiKeyConfigured: Boolean(rawKey.trim()),
  };
}

export function createSettingsRoutes(
  db: AppDb,
  clock: Clock,
  llmClient: LlmClient = new OpenAiCompatibleLlmClient(),
): Hono<AppEnv> {
  const router = new Hono<AppEnv>();
  const requireAuth = createRequireAuth(db, clock);

  router.get('/public', (c) => {
    return c.json({
      orgName: readSetting(db, 'orgName', DEFAULT_ORG_NAME),
    });
  });

  router.get('/', requireAuth, requireAdmin, (c) => {
    return c.json(getAdminSettings(db));
  });

  router.patch('/', requireAuth, requireAdmin, async (c) => {
    const raw = await c.req.json().catch(() => null);
    const parsed = updateSettingsSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json(
        { error: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? '设置参数无效' },
        400,
      );
    }

    const now = clock.nowIso();
    const data = parsed.data;
    if (data.orgName !== undefined) writeSetting(db, 'orgName', data.orgName, now);
    if (data.llmBaseUrl !== undefined) writeSetting(db, 'llmBaseUrl', data.llmBaseUrl, now);
    if (data.llmModel !== undefined) writeSetting(db, 'llmModel', data.llmModel, now);
    if (data.clearLlmApiKey) {
      writeSetting(db, 'llmApiKey', '', now);
    } else if (data.llmApiKey !== undefined && data.llmApiKey.length > 0) {
      writeSetting(db, 'llmApiKey', data.llmApiKey, now);
    }

    return c.json(getAdminSettings(db));
  });

  router.post('/llm-test', requireAuth, requireAdmin, async (c) => {
    const raw = await c.req.json().catch(() => ({}));
    const parsed = testLlmSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ ok: false, latencyMs: 0, message: '测试参数无效' }, 400);
    }

    const baseUrl =
      parsed.data.llmBaseUrl?.trim() ||
      readSetting(db, 'llmBaseUrl') ||
      process.env.LLM_BASE_URL ||
      '';
    const model =
      parsed.data.llmModel?.trim() ||
      readSetting(db, 'llmModel') ||
      process.env.LLM_MODEL ||
      '';
    const apiKey =
      parsed.data.llmApiKey?.trim() ||
      readSetting(db, 'llmApiKey') ||
      process.env.LLM_API_KEY ||
      '';

    const result = await llmClient.testConnection({ baseUrl, model, apiKey });
    return c.json(result, result.ok ? 200 : 200);
  });

  return router;
}
