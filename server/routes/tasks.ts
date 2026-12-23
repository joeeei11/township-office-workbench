import { Hono } from 'hono';
import * as XLSX from 'xlsx';
import { z } from 'zod';
import type { AppDb } from '../db/client.js';
import type { TaskRow } from '../db/schema.js';
import { createRequireAuth, type AppEnv } from '../auth/middleware.js';
import type { Clock } from '../clock.js';
import type { TaskStatus, TaskType } from '../../shared/types.js';
import {
  canEditTask,
  enrichTask,
  getUserNameMap,
  listAuditLogs,
  listTodayTasks,
  recordAudit,
  statusLabelZh,
} from '../services/tasks.js';
import { ensureInstancesForRange, lastDayOfMonth } from '../services/recurrence.js';
import type { EventBus } from '../services/events.js';

const taskTypeEnum = z.enum(['routine', 'adhoc', 'supervision']);
const taskStatusEnum = z.enum(['normal', 'needs_coordination', 'delayed', 'pending_review', 'completed']);

const createTaskSchema = z.object({
  taskType: taskTypeEnum.default('adhoc'),
  title: z.string().trim().min(1, '任务内容不能为空').max(200),
  description: z.string().max(2000).optional().default(''),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, '日期格式需为 YYYY-MM-DD').nullable().optional(),
  assigneeId: z.number().int().positive().nullable().optional(),
  collaboratorIds: z.array(z.number().int().positive()).optional().default([]),
  status: taskStatusEnum.optional().default('normal'),
  issueNote: z.string().max(1000).optional().default(''),
  remark: z.string().max(1000).optional().default(''),
  frequencyLabel: z.string().max(20).optional().default('单次'),
});

const updateTaskSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  description: z.string().max(2000).optional(),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  assigneeId: z.number().int().positive().nullable().optional(),
  collaboratorIds: z.array(z.number().int().positive()).optional(),
  status: taskStatusEnum.optional(),
  issueNote: z.string().max(1000).optional(),
  remark: z.string().max(1000).optional(),
  frequencyLabel: z.string().max(20).optional(),
});

function queryFilteredTasks(
  db: AppDb,
  clock: Clock,
  params: {
    taskType?: string;
    status?: string;
    overdueOnly?: boolean;
    assigneeId?: number;
    q?: string;
  },
) {
  const today = clock.today();
  const userMap = getUserNameMap(db);
  const rows = db.prepare('SELECT * FROM tasks ORDER BY id DESC').all() as unknown as TaskRow[];

  let items = rows.map((r) => enrichTask(r, today, userMap));

  if (params.taskType && ['routine', 'adhoc', 'supervision'].includes(params.taskType)) {
    items = items.filter((t) => t.taskType === (params.taskType as TaskType));
  }
  if (params.status && ['normal', 'needs_coordination', 'delayed', 'pending_review', 'completed'].includes(params.status)) {
    items = items.filter((t) => t.status === (params.status as TaskStatus));
  }
  if (params.overdueOnly) {
    items = items.filter((t) => t.isOverdue);
  }
  if (params.assigneeId && Number.isFinite(params.assigneeId)) {
    items = items.filter((t) => t.assigneeId === params.assigneeId);
  }
  if (params.q && params.q.trim()) {
    const kw = params.q.trim().toLowerCase();
    items = items.filter(
      (t) =>
        t.title.toLowerCase().includes(kw) ||
        t.assigneeName.toLowerCase().includes(kw) ||
        t.issueNote.toLowerCase().includes(kw) ||
        t.remark.toLowerCase().includes(kw),
    );
  }

  // Sort: overdue first, then dueDate asc, then id asc
  items.sort((a, b) => {
    if (a.isOverdue !== b.isOverdue) return a.isOverdue ? -1 : 1;
    if ((a.status === 'completed') !== (b.status === 'completed')) {
      return a.status === 'completed' ? 1 : -1;
    }
    return (a.dueDate ?? '9999-99-99').localeCompare(b.dueDate ?? '9999-99-99') || a.id - b.id;
  });

  return items;
}

export function createTaskRoutes(db: AppDb, clock: Clock, eventBus?: EventBus): Hono<AppEnv> {
  const router = new Hono<AppEnv>();
  const requireAuth = createRequireAuth(db, clock);

  router.use('*', requireAuth);

  router.get('/today', (c) => {
    const rawFilter = c.req.query('filter') ?? 'all';
    const filter = ['all', 'overdue', 'supervision', 'routine', 'adhoc'].includes(rawFilter)
      ? (rawFilter as 'all' | 'overdue' | 'supervision' | 'routine' | 'adhoc')
      : 'all';
    return c.json(listTodayTasks(db, clock, filter));
  });

  router.get('/calendar', (c) => {
    const today = clock.today();
    const rawMonth = c.req.query('month');
    const month = rawMonth && /^\d{4}-\d{2}$/.test(rawMonth) ? rawMonth : today.slice(0, 7);
    const [y, m] = month.split('-').map(Number);
    const first = `${month}-01`;
    const last = `${month}-${String(lastDayOfMonth(y, m)).padStart(2, '0')}`;
    ensureInstancesForRange(db, clock.nowIso(), first, last);

    const userMap = getUserNameMap(db);
    const rows = db
      .prepare('SELECT * FROM tasks WHERE due_date >= ? AND due_date <= ? ORDER BY due_date ASC, id ASC')
      .all(first, last) as unknown as TaskRow[];

    const days: Record<string, ReturnType<typeof enrichTask>[]> = {};
    for (const r of rows) {
      if (!r.due_date) continue;
      if (!days[r.due_date]) days[r.due_date] = [];
      days[r.due_date]!.push(enrichTask(r, today, userMap));
    }

    return c.json({ today, month, days });
  });

  router.get('/export/xlsx', (c) => {
    const taskType = c.req.query('taskType') || 'supervision';
    const status = c.req.query('status') || undefined;
    const overdueOnly = c.req.query('overdueOnly') === 'true' || c.req.query('overdueOnly') === '1';
    const assigneeRaw = c.req.query('assigneeId');
    const assigneeId = assigneeRaw ? Number(assigneeRaw) : undefined;
    const q = c.req.query('q') || undefined;

    const items = queryFilteredTasks(db, clock, { taskType, status, overdueOnly, assigneeId, q });

    const sheetRows = items.map((t, idx) => ({
      序号: idx + 1,
      任务内容: t.title,
      办结时限: t.dueDate ? `${t.dueDate}${t.isOverdue ? ` (已逾期${t.overdueDays}天)` : ''}` : '未设定',
      责任人: t.assigneeName,
      任务频率: t.frequencyLabel,
      当前推进状态: statusLabelZh(t.status),
      存在问题: t.issueNote || '无',
      备注: t.remark || '',
    }));

    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(
      sheetRows.length > 0
        ? sheetRows
        : [
            {
              序号: '',
              任务内容: '',
              办结时限: '',
              责任人: '',
              任务频率: '',
              当前推进状态: '',
              存在问题: '',
              备注: '',
            },
          ],
    );
    ws['!cols'] = [
      { wch: 6 },
      { wch: 32 },
      { wch: 20 },
      { wch: 10 },
      { wch: 8 },
      { wch: 12 },
      { wch: 34 },
      { wch: 28 },
    ];
    XLSX.utils.book_append_sheet(wb, ws, '重点工作督办台账');
    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;

    const filename = `supervision-ledger-${clock.today()}.xlsx`;
    return new Response(new Uint8Array(buf), {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="${filename}"`,
      },
    });
  });

  router.get('/', (c) => {
    const taskType = c.req.query('taskType') || undefined;
    const status = c.req.query('status') || undefined;
    const overdueOnly = c.req.query('overdueOnly') === 'true' || c.req.query('overdueOnly') === '1';
    const assigneeRaw = c.req.query('assigneeId');
    const assigneeId = assigneeRaw ? Number(assigneeRaw) : undefined;
    const q = c.req.query('q') || undefined;

    const items = queryFilteredTasks(db, clock, { taskType, status, overdueOnly, assigneeId, q });

    const allForCounts = queryFilteredTasks(db, clock, { taskType });
    const counts = {
      all: allForCounts.length,
      overdue: allForCounts.filter((t) => t.isOverdue).length,
      normal: allForCounts.filter((t) => t.status === 'normal').length,
      needs_coordination: allForCounts.filter((t) => t.status === 'needs_coordination').length,
      delayed: allForCounts.filter((t) => t.status === 'delayed').length,
      pending_review: allForCounts.filter((t) => t.status === 'pending_review').length,
      completed: allForCounts.filter((t) => t.status === 'completed').length,
    };

    return c.json({ today: clock.today(), counts, items });
  });

  router.post('/', async (c) => {
    const user = c.get('user');
    const raw = await c.req.json().catch(() => null);
    const parsed = createTaskSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? '参数无效' }, 400);
    }

    const data = parsed.data;
    if (user.role !== 'admin' && data.taskType !== 'adhoc') {
      return c.json({ error: 'FORBIDDEN', message: '普通科员仅可新建临时任务' }, 403);
    }

    const nowIso = clock.nowIso();
    const dueDate = data.dueDate === undefined ? clock.today() : data.dueDate;
    const assigneeId = data.assigneeId === undefined ? user.id : data.assigneeId;
    const completedAt = data.status === 'completed' ? nowIso : null;
    const completedBy = data.status === 'completed' ? user.id : null;

    const res = db
      .prepare(`
        INSERT INTO tasks (
          task_type, title, description, due_date, assignee_id, collaborator_ids,
          status, previous_status, issue_note, remark, frequency_label,
          completed_at, completed_by, created_by, updated_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        data.taskType,
        data.title,
        data.description,
        dueDate,
        assigneeId,
        JSON.stringify(data.collaboratorIds),
        data.status,
        data.issueNote,
        data.remark,
        data.frequencyLabel,
        completedAt,
        completedBy,
        user.id,
        user.id,
        nowIso,
        nowIso,
      );

    const id = Number(res.lastInsertRowid);
    recordAudit(db, {
      entityType: 'task',
      entityId: id,
      action: 'create',
      summary: `创建${data.taskType === 'supervision' ? '重点督办' : '临时任务'}「${data.title}」`,
      actorId: user.id,
      nowIso,
    });

    const created = db.prepare('SELECT * FROM tasks WHERE id = ?').get(id) as unknown as TaskRow;
    eventBus?.emit({ type: 'create', entity: 'task', id, ts: nowIso });
    return c.json({ task: enrichTask(created, clock.today(), getUserNameMap(db)) }, 201);
  });

  router.get('/:id', (c) => {
    const id = Number(c.req.param('id'));
    if (!Number.isInteger(id) || id <= 0) {
      return c.json({ error: 'BAD_REQUEST', message: '无效任务 ID' }, 400);
    }
    const row = db.prepare('SELECT * FROM tasks WHERE id = ?').get(id) as TaskRow | undefined;
    if (!row) {
      return c.json({ error: 'NOT_FOUND', message: '任务不存在' }, 404);
    }
    return c.json({
      task: enrichTask(row, clock.today(), getUserNameMap(db)),
      auditLogs: listAuditLogs(db, 'task', id),
    });
  });

  router.patch('/:id', async (c) => {
    const id = Number(c.req.param('id'));
    const user = c.get('user');
    const existing = db.prepare('SELECT * FROM tasks WHERE id = ?').get(id) as TaskRow | undefined;
    if (!existing) {
      return c.json({ error: 'NOT_FOUND', message: '任务不存在' }, 404);
    }
    if (!canEditTask(user, existing)) {
      return c.json({ error: 'FORBIDDEN', message: '仅管理员、责任人或协同人可编辑该任务' }, 403);
    }

    const raw = await c.req.json().catch(() => null);
    const parsed = updateTaskSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? '参数无效' }, 400);
    }

    const data = parsed.data;
    const nowIso = clock.nowIso();
    const nextStatus = data.status ?? existing.status;
    let nextCompletedAt = existing.completed_at;
    let nextCompletedBy = existing.completed_by;
    let nextPreviousStatus = existing.previous_status;

    if (data.status && data.status !== existing.status) {
      if (data.status === 'completed') {
        nextPreviousStatus = existing.status;
        nextCompletedAt = nowIso;
        nextCompletedBy = user.id;
      } else if (existing.status === 'completed') {
        nextCompletedAt = null;
        nextCompletedBy = null;
      }
    }

    db.prepare(`
      UPDATE tasks SET
        title = ?,
        description = ?,
        due_date = ?,
        assignee_id = ?,
        collaborator_ids = ?,
        status = ?,
        previous_status = ?,
        issue_note = ?,
        remark = ?,
        frequency_label = ?,
        completed_at = ?,
        completed_by = ?,
        updated_by = ?,
        updated_at = ?
      WHERE id = ?
    `).run(
      data.title ?? existing.title,
      data.description ?? existing.description,
      data.dueDate === undefined ? existing.due_date : data.dueDate,
      data.assigneeId === undefined ? existing.assignee_id : data.assigneeId,
      data.collaboratorIds ? JSON.stringify(data.collaboratorIds) : existing.collaborator_ids,
      nextStatus,
      nextPreviousStatus,
      data.issueNote ?? existing.issue_note,
      data.remark ?? existing.remark,
      data.frequencyLabel ?? existing.frequency_label,
      nextCompletedAt,
      nextCompletedBy,
      user.id,
      nowIso,
      id,
    );

    const summaryParts: string[] = [];
    if (data.status && data.status !== existing.status) {
      summaryParts.push(`更新状态为「${statusLabelZh(data.status)}」`);
    }
    if (data.issueNote !== undefined && data.issueNote !== existing.issue_note) {
      summaryParts.push('更新存在问题');
    }
    if (data.remark !== undefined && data.remark !== existing.remark) {
      summaryParts.push('更新备注');
    }
    if (data.assigneeId !== undefined && data.assigneeId !== existing.assignee_id) {
      summaryParts.push('调整责任人');
    }
    if (data.dueDate !== undefined && data.dueDate !== existing.due_date) {
      summaryParts.push(`调整时限为 ${data.dueDate ?? '未设定'}`);
    }
    if (data.title && data.title !== existing.title) {
      summaryParts.push('修改任务内容');
    }

    if (summaryParts.length > 0) {
      recordAudit(db, {
        entityType: 'task',
        entityId: id,
        action:
          data.status === 'completed'
            ? 'complete'
            : existing.status === 'completed' && data.status
              ? 'reopen'
              : 'update',
        summary: summaryParts.join('、'),
        actorId: user.id,
        nowIso,
      });
    }

    const updated = db.prepare('SELECT * FROM tasks WHERE id = ?').get(id) as unknown as TaskRow;
    eventBus?.emit({ type: 'update', entity: 'task', id, ts: nowIso });
    return c.json({
      task: enrichTask(updated, clock.today(), getUserNameMap(db)),
      auditLogs: listAuditLogs(db, 'task', id),
    });
  });

  router.post('/:id/toggle-complete', (c) => {
    const id = Number(c.req.param('id'));
    const user = c.get('user');
    const existing = db.prepare('SELECT * FROM tasks WHERE id = ?').get(id) as TaskRow | undefined;
    if (!existing) {
      return c.json({ error: 'NOT_FOUND', message: '任务不存在' }, 404);
    }
    if (!canEditTask(user, existing)) {
      return c.json({ error: 'FORBIDDEN', message: '仅管理员、责任人或协同人可操作该任务' }, 403);
    }

    const nowIso = clock.nowIso();
    const markingDone = existing.status !== 'completed';
    const nextStatus: TaskStatus = markingDone
      ? 'completed'
      : existing.previous_status && existing.previous_status !== 'completed'
        ? existing.previous_status
        : 'normal';

    db.prepare(`
      UPDATE tasks SET
        status = ?,
        previous_status = ?,
        completed_at = ?,
        completed_by = ?,
        updated_by = ?,
        updated_at = ?
      WHERE id = ?
    `).run(
      nextStatus,
      markingDone ? existing.status : null,
      markingDone ? nowIso : null,
      markingDone ? user.id : null,
      user.id,
      nowIso,
      id,
    );

    recordAudit(db, {
      entityType: 'task',
      entityId: id,
      action: markingDone ? 'complete' : 'reopen',
      summary: markingDone
        ? '勾选办结销号'
        : `撤销办结，恢复为「${statusLabelZh(nextStatus)}」`,
      actorId: user.id,
      nowIso,
    });

    const updated = db.prepare('SELECT * FROM tasks WHERE id = ?').get(id) as unknown as TaskRow;
    eventBus?.emit({ type: 'toggle', entity: 'task', id, ts: nowIso });
    return c.json({
      task: enrichTask(updated, clock.today(), getUserNameMap(db)),
      auditLogs: listAuditLogs(db, 'task', id),
    });
  });

  router.delete('/:id', (c) => {
    const id = Number(c.req.param('id'));
    const user = c.get('user');
    const existing = db.prepare('SELECT * FROM tasks WHERE id = ?').get(id) as TaskRow | undefined;
    if (!existing) {
      return c.json({ error: 'NOT_FOUND', message: '任务不存在' }, 404);
    }
    const canDelete = user.role === 'admin' || (existing.task_type === 'adhoc' && existing.created_by === user.id);
    if (!canDelete) {
      return c.json({ error: 'FORBIDDEN', message: '无权限删除该任务' }, 403);
    }
    db.prepare('DELETE FROM tasks WHERE id = ?').run(id);
    eventBus?.emit({ type: 'delete', entity: 'task', id, ts: clock.nowIso() });
    return c.json({ ok: true });
  });

  return router;
}
