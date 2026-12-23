import { Hono } from 'hono';
import { z } from 'zod';
import type { AppDb } from '../db/client.js';
import type { RecurrenceTemplateRow } from '../db/schema.js';
import { createRequireAuth, requireAdmin, type AppEnv } from '../auth/middleware.js';
import type { Clock } from '../clock.js';
import type { RecurrenceTemplateDto } from '../../shared/types.js';
import { getUserNameMap } from '../services/tasks.js';
import { ensureInstancesForRange } from '../services/recurrence.js';

const createTemplateSchema = z.object({
  title: z.string().trim().min(1, '模板名称不能为空').max(200),
  frequency: z.enum(['daily', 'weekly', 'monthly']),
  scheduleDay: z.number().int().min(1).max(31).default(1),
  defaultAssigneeId: z.number().int().positive().nullable().optional().default(null),
  enabled: z.boolean().optional().default(true),
});

const updateTemplateSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  frequency: z.enum(['daily', 'weekly', 'monthly']).optional(),
  scheduleDay: z.number().int().min(1).max(31).optional(),
  defaultAssigneeId: z.number().int().positive().nullable().optional(),
  enabled: z.boolean().optional(),
});

function toDto(row: RecurrenceTemplateRow, userMap: Map<number, string>): RecurrenceTemplateDto {
  return {
    id: row.id,
    title: row.title,
    frequency: row.frequency,
    scheduleDay: row.schedule_day,
    defaultAssigneeId: row.default_assignee_id,
    defaultAssigneeName: row.default_assignee_id ? (userMap.get(row.default_assignee_id) ?? '未指派') : '未指派',
    enabled: row.enabled === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function createTemplateRoutes(db: AppDb, clock: Clock): Hono<AppEnv> {
  const router = new Hono<AppEnv>();
  const requireAuth = createRequireAuth(db, clock);

  router.use('*', requireAuth);

  router.get('/', (c) => {
    const userMap = getUserNameMap(db);
    const rows = db
      .prepare('SELECT * FROM recurrence_templates ORDER BY id ASC')
      .all() as unknown as RecurrenceTemplateRow[];
    return c.json({ items: rows.map((r) => toDto(r, userMap)) });
  });

  router.post('/', requireAdmin, async (c) => {
    const raw = await c.req.json().catch(() => null);
    const parsed = createTemplateSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? '参数无效' }, 400);
    }

    const data = parsed.data;
    const nowIso = clock.nowIso();
    const res = db
      .prepare(`
        INSERT INTO recurrence_templates (
          title, frequency, schedule_day, default_assignee_id, enabled, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
      `)
      .run(data.title, data.frequency, data.scheduleDay, data.defaultAssigneeId, data.enabled ? 1 : 0, nowIso, nowIso);

    if (data.enabled) {
      ensureInstancesForRange(db, nowIso, clock.today(), clock.today());
    }

    const created = db
      .prepare('SELECT * FROM recurrence_templates WHERE id = ?')
      .get(Number(res.lastInsertRowid)) as unknown as RecurrenceTemplateRow;
    return c.json({ template: toDto(created, getUserNameMap(db)) }, 201);
  });

  router.patch('/:id', requireAdmin, async (c) => {
    const id = Number(c.req.param('id'));
    const existing = db
      .prepare('SELECT * FROM recurrence_templates WHERE id = ?')
      .get(id) as RecurrenceTemplateRow | undefined;
    if (!existing) {
      return c.json({ error: 'NOT_FOUND', message: '周期模板不存在' }, 404);
    }

    const raw = await c.req.json().catch(() => null);
    const parsed = updateTemplateSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? '参数无效' }, 400);
    }

    const data = parsed.data;
    const nowIso = clock.nowIso();
    db.prepare(`
      UPDATE recurrence_templates SET
        title = ?,
        frequency = ?,
        schedule_day = ?,
        default_assignee_id = ?,
        enabled = ?,
        updated_at = ?
      WHERE id = ?
    `).run(
      data.title ?? existing.title,
      data.frequency ?? existing.frequency,
      data.scheduleDay ?? existing.schedule_day,
      data.defaultAssigneeId === undefined ? existing.default_assignee_id : data.defaultAssigneeId,
      data.enabled === undefined ? existing.enabled : data.enabled ? 1 : 0,
      nowIso,
      id,
    );

    const updated = db
      .prepare('SELECT * FROM recurrence_templates WHERE id = ?')
      .get(id) as unknown as RecurrenceTemplateRow;
    return c.json({ template: toDto(updated, getUserNameMap(db)) });
  });

  router.delete('/:id', requireAdmin, (c) => {
    const id = Number(c.req.param('id'));
    const res = db.prepare('DELETE FROM recurrence_templates WHERE id = ?').run(id);
    if (Number(res.changes) === 0) {
      return c.json({ error: 'NOT_FOUND', message: '周期模板不存在' }, 404);
    }
    return c.json({ ok: true });
  });

  return router;
}
