import type { AppDb } from '../db/client.js';
import type { TaskRow } from '../db/schema.js';
import { formatShanghaiDate, type Clock } from '../clock.js';
import type {
  TaskDto,
  WeeklySummaryDraftResponse,
  WeeklySummaryStats,
} from '../../shared/types.js';
import { addDays, ensureInstancesForRange } from './recurrence.js';
import { enrichTask, getUserNameMap } from './tasks.js';

export function getWeekRange(dateStr: string): { periodStart: string; periodEnd: string } {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m ?? 1) - 1, d ?? 1));
  const day = dt.getUTCDay(); // 0=Sun, 1=Mon, ..., 6=Sat
  const offsetToMonday = day === 0 ? -6 : 1 - day;
  const periodStart = addDays(dateStr, offsetToMonday);
  const periodEnd = addDays(periodStart, 6);
  return { periodStart, periodEnd };
}

export function generateRuleDraft(
  db: AppDb,
  clock: Clock,
  periodStart: string,
  periodEnd: string,
): WeeklySummaryDraftResponse {
  const today = clock.today();
  ensureInstancesForRange(db, clock.nowIso(), periodStart, periodEnd);

  const userMap = getUserNameMap(db);
  const allRows = db
    .prepare('SELECT * FROM tasks ORDER BY due_date ASC, id ASC')
    .all() as unknown as TaskRow[];

  const sourceTasks: TaskDto[] = [];
  for (const row of allRows) {
    const dueInRange =
      row.due_date !== null && row.due_date >= periodStart && row.due_date <= periodEnd;
    let completedInRange = false;
    if (row.completed_at) {
      const completedDate = formatShanghaiDate(new Date(row.completed_at));
      completedInRange = completedDate >= periodStart && completedDate <= periodEnd;
    }
    if (dueInRange || completedInRange) {
      sourceTasks.push(enrichTask(row, today, userMap));
    }
  }

  let routineDone = 0;
  let adhocDone = 0;
  let supervisionDone = 0;
  let supervisionActive = 0;
  let delayedOrOverdueCount = 0;

  const doneSupervisionTitles: string[] = [];
  const activeSupervisionLines: string[] = [];
  const issueLines: string[] = [];

  for (const t of sourceTasks) {
    if (t.status === 'completed') {
      if (t.taskType === 'routine') routineDone++;
      else if (t.taskType === 'adhoc') adhocDone++;
      else if (t.taskType === 'supervision') {
        supervisionDone++;
        doneSupervisionTitles.push(`「${t.title}」（${t.assigneeName}）`);
      }
    } else if (t.taskType === 'supervision') {
      supervisionActive++;
      activeSupervisionLines.push(
        `  - ${t.title}（责任人：${t.assigneeName}，时限：${t.dueDate ?? '待定'}）`,
      );
    }

    if (
      t.isOverdue ||
      t.status === 'delayed' ||
      t.status === 'needs_coordination'
    ) {
      delayedOrOverdueCount++;
      const reason = t.issueNote ? `，问题：${t.issueNote}` : '';
      const tag = t.isOverdue ? `已逾期${t.overdueDays}天` : t.status === 'delayed' ? '进度滞后' : '需协调';
      issueLines.push(`  - 「${t.title}」（${tag}，责任人：${t.assigneeName}${reason}）`);
    }
  }

  const stats: WeeklySummaryStats = {
    routineDone,
    adhocDone,
    supervisionDone,
    supervisionActive,
    delayedOrOverdueCount,
    totalSourceCount: sourceTasks.length,
  };

  const title = `办公室工作周小结（${periodStart} 至 ${periodEnd}）`;

  const section1 = `一、本周总体完成情况\n${periodStart} 至 ${periodEnd} 期间，党政办公室围绕全镇中心工作和日常运转保障有序推进，纳入本周台账统计事项共 ${stats.totalSourceCount} 项。其中：常规固定任务已完成 ${stats.routineDone} 项，临时交办任务已完成 ${stats.adhocDone} 项，重点督办任务已办结 ${stats.supervisionDone} 项、在办推进 ${stats.supervisionActive} 项。`;

  const section2Parts: string[] = ['二、重点督办工作推进'];
  if (doneSupervisionTitles.length > 0) {
    section2Parts.push(`已办结事项：${doneSupervisionTitles.join('、')}。`);
  }
  if (activeSupervisionLines.length > 0) {
    section2Parts.push(`持续推进事项：\n${activeSupervisionLines.join('\n')}`);
  }
  if (doneSupervisionTitles.length === 0 && activeSupervisionLines.length === 0) {
    section2Parts.push('本周期内暂无新增或结转的重点督办事项。');
  }
  const section2 = section2Parts.join('\n');

  const section3 =
    issueLines.length > 0
      ? `三、存在问题及滞后预警\n当前共有 ${stats.delayedOrOverdueCount} 项任务处于滞后、需协调或逾期状态，需重点盯办：\n${issueLines.join('\n')}`
      : '三、存在问题及滞后预警\n本周期内无滞后、需协调或逾期事项，各项工作整体按时限推进。';

  const section4 =
    stats.delayedOrOverdueCount > 0
      ? `四、下周工作打算\n一是紧盯上述 ${stats.delayedOrOverdueCount} 项滞后及逾期事项逐一销号，必要时提请分管领导统筹协调；二是持续抓好日常值守、收文流转、会议纪要等常态化运行保障；三是做好 ${stats.supervisionActive} 项在办重点督办任务的节点跟踪与材料归档。`
      : `四、下周工作打算\n一是继续巩固日清日结工作机制，保障日常值守和文件流转高效运转；二是盯紧 ${stats.supervisionActive} 项在办重点督办任务序时进度，确保按期高质量办结；三是提前谋划下周会议服务及上级交办事项落实。`;

  const ruleDraftText = [section1, section2, section3, section4].join('\n\n');

  return {
    periodStart,
    periodEnd,
    title,
    stats,
    sourceTasks,
    ruleDraftText,
  };
}
