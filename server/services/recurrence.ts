import type { AppDb } from '../db/client.js';
import type { RecurrenceFrequency } from '../../shared/types.js';
import type { RecurrenceTemplateRow } from '../db/schema.js';

export function parseYmd(ymd: string): Date {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, (m ?? 1) - 1, d ?? 1));
}

export function formatYmd(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDays(ymd: string, delta: number): string {
  const dt = parseYmd(ymd);
  dt.setUTCDate(dt.getUTCDate() + delta);
  return formatYmd(dt);
}

export function daysBetween(fromYmd: string, toYmd: string): number {
  const a = parseYmd(fromYmd).getTime();
  const b = parseYmd(toYmd).getTime();
  return Math.round((b - a) / 86_400_000);
}

/** ISO week key: YYYY-Www (Monday = day 1, Sunday = day 7) */
export function getIsoWeekKey(ymd: string): string {
  const dt = parseYmd(ymd);
  const dayNum = dt.getUTCDay() || 7;
  dt.setUTCDate(dt.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((dt.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${dt.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

/** Day of week: 1 = Monday .. 7 = Sunday */
export function getIsoWeekday(ymd: string): number {
  const day = parseYmd(ymd).getUTCDay();
  return day === 0 ? 7 : day;
}

export function getMonthKey(ymd: string): string {
  return ymd.slice(0, 7);
}

export function lastDayOfMonth(year: number, month1Based: number): number {
  return new Date(Date.UTC(year, month1Based, 0)).getUTCDate();
}

export function frequencyLabelOf(frequency: RecurrenceFrequency): string {
  if (frequency === 'daily') return '每日';
  if (frequency === 'weekly') return '每周';
  return '每月';
}

/**
 * Idempotently generates missing routine task instances for enabled templates
 * whose scheduled due date falls within [startYmd, endYmd] (inclusive).
 */
export function ensureInstancesForRange(
  db: AppDb,
  nowIso: string,
  startYmd: string,
  endYmd: string,
): number {
  const templates = db
    .prepare('SELECT * FROM recurrence_templates WHERE enabled = 1')
    .all() as unknown as RecurrenceTemplateRow[];

  if (templates.length === 0) return 0;

  const insertStmt = db.prepare(`
    INSERT OR IGNORE INTO tasks (
      task_type, title, description, due_date, assignee_id, collaborator_ids,
      status, previous_status, issue_note, remark, frequency_label,
      template_id, period_key, created_at, updated_at
    ) VALUES ('routine', ?, '', ?, ?, '[]', 'normal', NULL, '', '', ?, ?, ?, ?, ?)
  `);

  let created = 0;
  let cursor = startYmd;
  let guard = 0;
  while (cursor <= endYmd && guard < 400) {
    guard += 1;
    const [y, m, d] = cursor.split('-').map(Number);
    const isoWeekday = getIsoWeekday(cursor);
    const monthLast = lastDayOfMonth(y, m);

    for (const tpl of templates) {
      let periodKey: string | null = null;
      if (tpl.frequency === 'daily') {
        periodKey = cursor;
      } else if (tpl.frequency === 'weekly') {
        const targetDay = Math.min(7, Math.max(1, tpl.schedule_day));
        if (isoWeekday === targetDay) {
          periodKey = getIsoWeekKey(cursor);
        }
      } else if (tpl.frequency === 'monthly') {
        const clampedDay = Math.min(monthLast, Math.max(1, tpl.schedule_day));
        if (d === clampedDay) {
          periodKey = getMonthKey(cursor);
        }
      }

      if (periodKey) {
        const res = insertStmt.run(
          tpl.title,
          cursor,
          tpl.default_assignee_id,
          frequencyLabelOf(tpl.frequency),
          tpl.id,
          periodKey,
          nowIso,
          nowIso,
        );
        if (Number(res.changes) > 0) {
          created += 1;
        }
      }
    }

    cursor = addDays(cursor, 1);
  }

  return created;
}
