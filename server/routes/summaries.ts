import { Hono } from 'hono';
import { z } from 'zod';
import type { AppDb } from '../db/client.js';
import type { SettingRow, WeeklySummaryRow } from '../db/schema.js';
import { createRequireAuth, type AppEnv } from '../auth/middleware.js';
import type { Clock } from '../clock.js';
import type { WeeklySummaryArchiveDto, WeeklySummaryStats } from '../../shared/types.js';
import { getUserNameMap } from '../services/tasks.js';
import { generateRuleDraft, getWeekRange } from '../services/summary.js';
import { LlmError, type LlmClient, type LlmConfig } from '../services/llm.js';
import type { EventBus } from '../services/events.js';

const draftSchema = z.object({
  periodStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  periodEnd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

const statsSchema = z.object({
  routineDone: z.number().int().min(0),
  adhocDone: z.number().int().min(0),
  supervisionDone: z.number().int().min(0),
  supervisionActive: z.number().int().min(0),
  delayedOrOverdueCount: z.number().int().min(0),
  totalSourceCount: z.number().int().min(0),
});

const polishSchema = z.object({
  periodStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  periodEnd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  ruleDraftText: z.string().trim().min(1, '初稿内容不能为空').max(20000),
  stats: statsSchema,
});

const createArchiveSchema = z.object({
  periodStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  periodEnd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  title: z.string().trim().min(1, '标题不能为空').max(200),
  ruleDraftText: z.string().max(50000),
  finalText: z.string().trim().min(1, '正文不能为空').max(50000),
  mode: z.enum(['rule', 'llm_polished']),
  stats: statsSchema,
  sourceTaskIds: z.array(z.number().int().positive()),
});

const updateArchiveSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  finalText: z.string().trim().min(1).max(50000).optional(),
  mode: z.enum(['rule', 'llm_polished']).optional(),
});

function readSetting(db: AppDb, key: string): string {
  const row = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(key) as
    | Pick<SettingRow, 'value'>
    | undefined;
  return row?.value ?? '';
}

export function resolveLlmConfig(db: AppDb): LlmConfig {
  return {
    baseUrl: readSetting(db, 'llmBaseUrl') || process.env.LLM_BASE_URL || '',
    apiKey: readSetting(db, 'llmApiKey') || process.env.LLM_API_KEY || '',
    model: readSetting(db, 'llmModel') || process.env.LLM_MODEL || '',
  };
}

function toArchiveDto(
  row: WeeklySummaryRow,
  userMap: Map<number, string>,
): WeeklySummaryArchiveDto {
  let stats: WeeklySummaryStats = {
    routineDone: 0,
    adhocDone: 0,
    supervisionDone: 0,
    supervisionActive: 0,
    delayedOrOverdueCount: 0,
    totalSourceCount: 0,
  };
  let sourceTaskIds: number[] = [];
  try {
    stats = JSON.parse(row.stats_json) as WeeklySummaryStats;
  } catch {
    // keep default stats
  }
  try {
    sourceTaskIds = JSON.parse(row.source_task_ids_json) as number[];
  } catch {
    // keep empty
  }

  return {
    id: row.id,
    periodStart: row.period_start,
    periodEnd: row.period_end,
    title: row.title,
    ruleDraftText: row.rule_draft_text,
    finalText: row.final_text,
    mode: row.mode,
    stats,
    sourceTaskIds,
    createdBy: row.created_by,
    createdByName: row.created_by ? (userMap.get(row.created_by) ?? '系统') : '系统',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function createSummaryRoutes(
  db: AppDb,
  clock: Clock,
  llmClient: LlmClient,
  eventBus?: EventBus,
): Hono<AppEnv> {
  const router = new Hono<AppEnv>();
  const requireAuth = createRequireAuth(db, clock);

  router.use('*', requireAuth);

  router.post('/draft', async (c) => {
    const raw = await c.req.json().catch(() => ({}));
    const parsed = draftSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: 'VALIDATION_ERROR', message: '日期范围格式无效' }, 400);
    }

    const defaultWeek = getWeekRange(clock.today());
    const periodStart = parsed.data.periodStart ?? defaultWeek.periodStart;
    const periodEnd = parsed.data.periodEnd ?? defaultWeek.periodEnd;
    if (periodStart > periodEnd) {
      return c.json({ error: 'VALIDATION_ERROR', message: '开始日期不能晚于结束日期' }, 400);
    }

    const draft = generateRuleDraft(db, clock, periodStart, periodEnd);
    return c.json(draft);
  });

  router.post('/polish', async (c) => {
    const raw = await c.req.json().catch(() => null);
    const parsed = polishSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json(
        { error: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? '润色参数无效' },
        400,
      );
    }

    const config = resolveLlmConfig(db);
    if (!config.baseUrl || !config.apiKey || !config.model) {
      return c.json(
        {
          error: 'LLM_NOT_CONFIGURED',
          message: '尚未配置 AI 大模型接口，已保留当前规则初稿。管理员可在「系统设置」中配置。',
          fallback: true,
        },
        400,
      );
    }

    try {
      const polishedText = await llmClient.polishSummary({
        config,
        periodStart: parsed.data.periodStart,
        periodEnd: parsed.data.periodEnd,
        ruleDraftText: parsed.data.ruleDraftText,
        stats: parsed.data.stats,
      });
      return c.json({ polishedText, mode: 'llm_polished' as const });
    } catch (err) {
      if (err instanceof LlmError) {
        return c.json({ error: err.code, message: err.message, fallback: true }, err.status);
      }
      return c.json(
        { error: 'LLM_REQUEST_FAILED', message: 'AI 润色失败，已保留当前初稿', fallback: true },
        502,
      );
    }
  });

  router.get('/', (c) => {
    const userMap = getUserNameMap(db);
    const rows = db
      .prepare('SELECT * FROM weekly_summaries ORDER BY created_at DESC, id DESC')
      .all() as unknown as WeeklySummaryRow[];
    return c.json({ items: rows.map((r) => toArchiveDto(r, userMap)) });
  });

  router.post('/', async (c) => {
    const raw = await c.req.json().catch(() => null);
    const parsed = createArchiveSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json(
        { error: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? '归档参数无效' },
        400,
      );
    }

    const data = parsed.data;
    const user = c.get('user');
    const nowIso = clock.nowIso();
    const res = db
      .prepare(`
        INSERT INTO weekly_summaries (
          period_start, period_end, title, rule_draft_text, final_text,
          mode, stats_json, source_task_ids_json, created_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        data.periodStart,
        data.periodEnd,
        data.title,
        data.ruleDraftText,
        data.finalText,
        data.mode,
        JSON.stringify(data.stats),
        JSON.stringify(data.sourceTaskIds),
        user.id,
        nowIso,
        nowIso,
      );

    const createdId = Number(res.lastInsertRowid);
    const created = db
      .prepare('SELECT * FROM weekly_summaries WHERE id = ?')
      .get(createdId) as unknown as WeeklySummaryRow;

    eventBus?.emit({ type: 'create', entity: 'summary', id: createdId, ts: nowIso });
    return c.json({ summary: toArchiveDto(created, getUserNameMap(db)) }, 201);
  });

  router.patch('/:id', async (c) => {
    const id = Number(c.req.param('id'));
    const existing = db
      .prepare('SELECT * FROM weekly_summaries WHERE id = ?')
      .get(id) as unknown as WeeklySummaryRow | undefined;
    if (!existing) {
      return c.json({ error: 'NOT_FOUND', message: '归档记录不存在' }, 404);
    }

    const user = c.get('user');
    if (user.role !== 'admin' && existing.created_by !== user.id) {
      return c.json({ error: 'FORBIDDEN', message: '仅管理员或创建人可修改该归档' }, 403);
    }

    const raw = await c.req.json().catch(() => null);
    const parsed = updateArchiveSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: 'VALIDATION_ERROR', message: '参数无效' }, 400);
    }

    const nowIso = clock.nowIso();
    db.prepare(`
      UPDATE weekly_summaries SET
        title = ?,
        final_text = ?,
        mode = ?,
        updated_at = ?
      WHERE id = ?
    `).run(
      parsed.data.title ?? existing.title,
      parsed.data.finalText ?? existing.final_text,
      parsed.data.mode ?? existing.mode,
      nowIso,
      id,
    );

    const updated = db
      .prepare('SELECT * FROM weekly_summaries WHERE id = ?')
      .get(id) as unknown as WeeklySummaryRow;

    eventBus?.emit({ type: 'update', entity: 'summary', id, ts: nowIso });
    return c.json({ summary: toArchiveDto(updated, getUserNameMap(db)) });
  });

  router.delete('/:id', (c) => {
    const id = Number(c.req.param('id'));
    const existing = db
      .prepare('SELECT * FROM weekly_summaries WHERE id = ?')
      .get(id) as unknown as WeeklySummaryRow | undefined;
    if (!existing) {
      return c.json({ error: 'NOT_FOUND', message: '归档记录不存在' }, 404);
    }

    const user = c.get('user');
    if (user.role !== 'admin' && existing.created_by !== user.id) {
      return c.json({ error: 'FORBIDDEN', message: '仅管理员或创建人可删除该归档' }, 403);
    }

    db.prepare('DELETE FROM weekly_summaries WHERE id = ?').run(id);
    eventBus?.emit({ type: 'delete', entity: 'summary', id, ts: clock.nowIso() });
    return c.json({ ok: true });
  });

  return router;
}
