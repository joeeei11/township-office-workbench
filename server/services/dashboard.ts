import type { AppDb } from '../db/client.js';
import type { TaskRow } from '../db/schema.js';
import type { Clock } from '../clock.js';
import type {
  DashboardSummaryDto,
  KpiDetailResponse,
  KpiMetricKey,
  TaskDto,
} from '../../shared/types.js';
import { ensureInstancesForRange, lastDayOfMonth } from './recurrence.js';
import { enrichTask, getUserNameMap, listTodayTasks } from './tasks.js';

export const KPI_LABELS: Record<KpiMetricKey, string> = {
  totalMonth: '本月重点工作总项数',
  supervisionMonth: '本月督办工作项数',
  todayTodoCount: '今日待办项数',
  completedMonth: '本月已完成项',
  incompleteMonth: '本月未完成项',
  overdueCount: '本月逾期项',
};

function ensureMonthInstances(db: AppDb, clock: Clock, month: string): void {
  const [y, m] = month.split('-').map(Number);
  if (!y || !m) return;
  const first = `${month}-01`;
  const last = `${month}-${String(lastDayOfMonth(y, m)).padStart(2, '0')}`;
  ensureInstancesForRange(db, clock.nowIso(), first, last);
}

export function getKpiTasks(
  db: AppDb,
  clock: Clock,
  metric: KpiMetricKey,
  month?: string,
): TaskDto[] {
  const today = clock.today();
  const targetMonth = month && /^\d{4}-\d{2}$/.test(month) ? month : today.slice(0, 7);
  ensureMonthInstances(db, clock, targetMonth);

  if (metric === 'todayTodoCount') {
    return listTodayTasks(db, clock, 'all').items;
  }

  const userMap = getUserNameMap(db);
  const rows = db.prepare('SELECT * FROM tasks').all() as unknown as TaskRow[];
  const all = rows.map((r) => enrichTask(r, today, userMap));
  const inMonth = all.filter((t) => t.dueDate?.startsWith(targetMonth));

  switch (metric) {
    case 'totalMonth':
      return inMonth;
    case 'supervisionMonth':
      return inMonth.filter((t) => t.taskType === 'supervision');
    case 'completedMonth':
      return inMonth.filter((t) => t.status === 'completed');
    case 'incompleteMonth':
      return inMonth.filter((t) => t.status !== 'completed');
    case 'overdueCount':
      return all.filter((t) => t.isOverdue);
  }
}

export function getDashboardSummary(
  db: AppDb,
  clock: Clock,
  month?: string,
): DashboardSummaryDto {
  const today = clock.today();
  const targetMonth = month && /^\d{4}-\d{2}$/.test(month) ? month : today.slice(0, 7);
  ensureMonthInstances(db, clock, targetMonth);

  const todayData = listTodayTasks(db, clock, 'all');
  const userMap = getUserNameMap(db);
  const rows = db.prepare('SELECT * FROM tasks').all() as unknown as TaskRow[];
  const all = rows.map((r) => enrichTask(r, today, userMap));
  const inMonth = all.filter((t) => t.dueDate?.startsWith(targetMonth));

  const kpis: Record<KpiMetricKey, number> = {
    totalMonth: inMonth.length,
    supervisionMonth: inMonth.filter((t) => t.taskType === 'supervision').length,
    todayTodoCount: todayData.items.length,
    completedMonth: inMonth.filter((t) => t.status === 'completed').length,
    incompleteMonth: inMonth.filter((t) => t.status !== 'completed').length,
    overdueCount: all.filter((t) => t.isOverdue).length,
  };

  const recentSupervision = all
    .filter((t) => t.taskType === 'supervision')
    .sort((a, b) => {
      if (a.isOverdue !== b.isOverdue) return a.isOverdue ? -1 : 1;
      if ((a.status === 'completed') !== (b.status === 'completed')) {
        return a.status === 'completed' ? 1 : -1;
      }
      return (a.dueDate ?? '9999-99-99').localeCompare(b.dueDate ?? '9999-99-99') || a.id - b.id;
    })
    .slice(0, 5);

  return {
    today,
    month: targetMonth,
    kpis,
    todayTasks: todayData.items,
    recentSupervision,
  };
}

export function getKpiDetailResponse(
  db: AppDb,
  clock: Clock,
  metric: KpiMetricKey,
  month?: string,
): KpiDetailResponse {
  const targetMonth = month && /^\d{4}-\d{2}$/.test(month) ? month : clock.today().slice(0, 7);
  return {
    metric,
    label: KPI_LABELS[metric],
    month: targetMonth,
    items: getKpiTasks(db, clock, metric, targetMonth),
  };
}
