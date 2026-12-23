import type { AppDb } from '../db/client.js';
import type { AuditLogRow, TaskRow, UserRow } from '../db/schema.js';
import type { AuditLogDto, PublicUser, TaskDto, TaskStatus, TodayTasksResponse } from '../../shared/types.js';
import { addDays, daysBetween, ensureInstancesForRange } from './recurrence.js';
import type { Clock } from '../clock.js';

export function getUserNameMap(db: AppDb): Map<number, string> {
  const rows = db.prepare('SELECT id, display_name FROM users').all() as unknown as Array<
    Pick<UserRow, 'id' | 'display_name'>
  >;
  const map = new Map<number, string>();
  for (const r of rows) {
    map.set(r.id, r.display_name);
  }
  return map;
}

export function parseCollaboratorIds(json: string): number[] {
  try {
    const parsed = JSON.parse(json) as unknown;
    return Array.isArray(parsed) ? parsed.filter((x): x is number => typeof x === 'number') : [];
  } catch {
    return [];
  }
}

export function enrichTask(row: TaskRow, today: string, userMap: Map<number, string>): TaskDto {
  const isOverdue = Boolean(row.status !== 'completed' && row.due_date && row.due_date < today);
  const overdueDays = isOverdue && row.due_date ? Math.max(0, daysBetween(row.due_date, today)) : 0;
  return {
    id: row.id,
    taskType: row.task_type,
    title: row.title,
    description: row.description,
    dueDate: row.due_date,
    assigneeId: row.assignee_id,
    assigneeName: row.assignee_id ? (userMap.get(row.assignee_id) ?? '未指派') : '未指派',
    collaboratorIds: parseCollaboratorIds(row.collaborator_ids),
    status: row.status,
    previousStatus: row.previous_status,
    issueNote: row.issue_note,
    remark: row.remark,
    frequencyLabel: row.frequency_label,
    templateId: row.template_id,
    periodKey: row.period_key,
    isOverdue,
    overdueDays,
    completedAt: row.completed_at,
    completedBy: row.completed_by,
    createdBy: row.created_by,
    updatedBy: row.updated_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function canEditTask(user: PublicUser, task: TaskRow): boolean {
  if (user.role === 'admin') return true;
  if (task.assignee_id === user.id || task.created_by === user.id) return true;
  const collabs = parseCollaboratorIds(task.collaborator_ids);
  return collabs.includes(user.id);
}

export function recordAudit(
  db: AppDb,
  params: {
    entityType: string;
    entityId: number;
    action: string;
    summary: string;
    diff?: Record<string, unknown>;
    actorId: number | null;
    nowIso: string;
  },
): void {
  db.prepare(`
    INSERT INTO audit_logs (entity_type, entity_id, action, summary, diff_json, actor_id, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    params.entityType,
    params.entityId,
    params.action,
    params.summary,
    JSON.stringify(params.diff ?? {}),
    params.actorId,
    params.nowIso,
  );
}

export function listAuditLogs(db: AppDb, entityType: string, entityId: number): AuditLogDto[] {
  const userMap = getUserNameMap(db);
  const rows = db
    .prepare(
      'SELECT * FROM audit_logs WHERE entity_type = ? AND entity_id = ? ORDER BY created_at DESC, id DESC',
    )
    .all(entityType, entityId) as unknown as AuditLogRow[];
  return rows.map((r) => ({
    id: r.id,
    entityType: r.entity_type,
    entityId: r.entity_id,
    action: r.action,
    summary: r.summary,
    actorId: r.actor_id,
    actorName: r.actor_id ? (userMap.get(r.actor_id) ?? '系统') : '系统',
    createdAt: r.created_at,
  }));
}

export function listTodayTasks(
  db: AppDb,
  clock: Clock,
  filter: 'all' | 'overdue' | 'supervision' | 'routine' | 'adhoc' = 'all',
): TodayTasksResponse {
  const today = clock.today();
  const nowIso = clock.nowIso();
  const horizon = addDays(today, 3);

  ensureInstancesForRange(db, nowIso, today, today);

  const userMap = getUserNameMap(db);
  const rows = db.prepare('SELECT * FROM tasks').all() as unknown as TaskRow[];

  const surfaced = rows
    .filter((row) => {
      if (row.status !== 'completed' && row.due_date && row.due_date < today) return true;
      if (row.task_type === 'routine' && row.due_date === today) return true;
      if (row.task_type === 'adhoc' && row.due_date === today) return true;
      if (
        row.task_type === 'supervision' &&
        row.due_date &&
        row.due_date <= horizon &&
        (row.status !== 'completed' || row.due_date === today)
      ) {
        return true;
      }
      return false;
    })
    .map((row) => enrichTask(row, today, userMap));

  // Sort: overdue active first (oldest dueDate first), then active supervision, then routine/adhoc, completed last
  surfaced.sort((a, b) => {
    const rank = (t: TaskDto) => {
      if (t.isOverdue) return 0;
      if (t.status === 'completed') return 4;
      if (t.taskType === 'supervision') return 1;
      if (t.taskType === 'adhoc') return 2;
      return 3;
    };
    const ra = rank(a);
    const rb = rank(b);
    if (ra !== rb) return ra - rb;
    return (a.dueDate ?? '').localeCompare(b.dueDate ?? '') || a.id - b.id;
  });

  const counts = {
    all: surfaced.length,
    overdue: surfaced.filter((t) => t.isOverdue).length,
    supervision: surfaced.filter((t) => t.taskType === 'supervision').length,
    routine: surfaced.filter((t) => t.taskType === 'routine').length,
    adhoc: surfaced.filter((t) => t.taskType === 'adhoc').length,
  };

  const items =
    filter === 'all'
      ? surfaced
      : filter === 'overdue'
        ? surfaced.filter((t) => t.isOverdue)
        : surfaced.filter((t) => t.taskType === filter);

  return { today, counts, items };
}

export function statusLabelZh(status: TaskStatus): string {
  const map: Record<TaskStatus, string> = {
    normal: '正常推进',
    needs_coordination: '需协调',
    delayed: '进度滞后',
    pending_review: '待验收',
    completed: '已办结',
  };
  return map[status];
}
