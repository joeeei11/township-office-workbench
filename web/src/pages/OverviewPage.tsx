import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, Check, Sparkles } from 'lucide-react';
import {
  TASK_STATUS_LABEL,
  type DashboardSummaryDto,
  type KpiMetricKey,
  type TaskDto,
  type UserOption,
} from '../../../shared/types';
import { apiFetch, ApiError } from '../lib/api';
import { KpiDetailDrawer } from '../components/KpiDetailDrawer';
import { TaskDetailDrawer } from '../components/TaskDetailDrawer';
import { UndoToast } from '../components/UndoToast';

const KPI_CARDS: Array<{
  key: KpiMetricKey;
  label: string;
  bar: string;
  numColor: string;
  bg?: string;
  border?: string;
}> = [
  { key: 'totalMonth', label: '本月重点工作', bar: 'bg-[#0F2D59]', numColor: 'text-[#111D2E]' },
  { key: 'supervisionMonth', label: '本月督办任务', bar: 'bg-[#1D5FB8]', numColor: 'text-[#1D5FB8]' },
  { key: 'todayTodoCount', label: '今日待办项数', bar: 'bg-[#164687]', numColor: 'text-[#164687]' },
  { key: 'completedMonth', label: '本月已完成', bar: 'bg-[#167A4B]', numColor: 'text-[#167A4B]' },
  { key: 'incompleteMonth', label: '本月未完成', bar: 'bg-[#B86E0B]', numColor: 'text-[#B86E0B]' },
  {
    key: 'overdueCount',
    label: '本月逾期项',
    bar: 'bg-[#C9353F]',
    numColor: 'text-[#C9353F]',
    bg: 'bg-[#FDF2F3]',
    border: 'border-[#F5C6CA]',
  },
];

export function OverviewPage({ refreshKey }: { refreshKey: number }) {
  const [summary, setSummary] = useState<DashboardSummaryDto | null>(null);
  const [users, setUsers] = useState<UserOption[]>([]);
  const [activeMetric, setActiveMetric] = useState<KpiMetricKey | null>(null);
  const [selectedTaskId, setSelectedTaskId] = useState<number | null>(null);
  const [undoTarget, setUndoTarget] = useState<{ taskId: number; title: string } | null>(null);
  const [localRefresh, setLocalRefresh] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [sum, dir] = await Promise.all([
        apiFetch<DashboardSummaryDto>('/dashboard/summary'),
        apiFetch<{ items: UserOption[] }>('/users/directory'),
      ]);
      setSummary(sum);
      setUsers(dir.items);
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '加载总览失败');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, refreshKey, localRefresh]);

  const handleToggleTask = async (task: TaskDto) => {
    const wasCompleted = task.status === 'completed';
    try {
      await apiFetch(`/tasks/${task.id}/toggle-complete`, { method: 'POST' });
      if (!wasCompleted) {
        setUndoTarget({ taskId: task.id, title: task.title });
      }
      setLocalRefresh((n) => n + 1);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '无权限操作该任务');
    }
  };

  const handleUndo = async () => {
    if (!undoTarget) return;
    const id = undoTarget.taskId;
    setUndoTarget(null);
    await apiFetch(`/tasks/${id}/toggle-complete`, { method: 'POST' }).catch(() => null);
    setLocalRefresh((n) => n + 1);
  };

  return (
    <div className="space-y-4">
      {error && (
        <div className="rounded-lg bg-[#FDF2F3] border border-[#F5C6CA] px-3 py-2 text-xs text-[#C9353F]">
          {error}
        </div>
      )}

      {/* Overdue Alert Banner */}
      {summary && summary.kpis.overdueCount > 0 && (
        <div className="rounded-xl bg-[#FDF2F3] border border-[#F5C6CA] px-4 py-2.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs md:text-[13px] font-bold text-[#C9353F]">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>逾期预警：当前有 {summary.kpis.overdueCount} 项任务已逾期，请优先办理销号</span>
          </div>
          <Link
            to="/todos"
            className="text-xs font-medium text-[#C9353F] hover:underline shrink-0"
          >
            查看全部逾期 &gt;
          </Link>
        </div>
      )}

      {/* 6 Clickable KPI Cards (Desktop 6-col, Mobile 2x3 grid) */}
      <div className="grid grid-cols-3 md:grid-cols-6 gap-2.5 md:gap-3.5">
        {KPI_CARDS.map((c) => {
          const val = summary?.kpis[c.key] ?? 0;
          return (
            <button
              key={c.key}
              type="button"
              onClick={() => setActiveMetric(c.key)}
              className={`relative overflow-hidden rounded-xl border text-left flex transition-shadow hover:shadow-sm cursor-pointer ${
                c.bg ?? 'bg-white'
              } ${c.border ?? 'border-[#DCE4EE]'}`}
            >
              <div className={`w-1 shrink-0 ${c.bar}`} />
              <div className="p-2.5 md:p-3 flex-1 min-w-0">
                <div className={`text-[11px] md:text-xs font-medium truncate ${c.key === 'overdueCount' ? 'text-[#C9353F]' : 'text-[#4B5B73]'}`}>
                  {c.label}
                </div>
                <div className={`text-lg md:text-[22px] font-bold tabular-nums mt-0.5 leading-tight ${c.numColor}`}>
                  {val} <span className="hidden md:inline text-xs font-medium">项</span>
                </div>
                <div className={`hidden md:block text-[11px] mt-1 ${c.key === 'overdueCount' ? 'text-[#C9353F]' : 'text-[#7B8AA0]'}`}>
                  明细 &gt;
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {/* Middle Split Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left: Today's Todos */}
        <section className="lg:col-span-7 bg-white border border-[#DCE4EE] rounded-xl p-4 md:p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-[#111D2E]">
                今日待办 · 勾选即办结，督办提前 3 天自动浮现
              </h2>
            </div>
            <Link to="/todos" className="text-xs font-bold text-[#164687] hover:underline shrink-0">
              进入全部 &gt;
            </Link>
          </div>

          <div className="space-y-2">
            {(summary?.todayTasks ?? []).slice(0, 5).map((t) => {
              const done = t.status === 'completed';
              return (
                <div
                  key={t.id}
                  className={`flex items-center gap-3 px-3 py-2.5 rounded-lg border ${
                    t.isOverdue
                      ? 'bg-[#FDF2F3] border-[#F5C6CA]'
                      : done
                        ? 'bg-[#EDF2F8]/70 border-[#DCE4EE]/80'
                        : 'bg-white border-[#DCE4EE]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => void handleToggleTask(t)}
                    className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 cursor-pointer ${
                      done ? 'bg-[#167A4B] border-[#167A4B] text-white' : 'bg-white border-[#4B5B73]'
                    }`}
                  >
                    {done && <Check className="w-3 h-3 stroke-[3]" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedTaskId(t.id)}
                    className="flex-1 min-w-0 text-left cursor-pointer"
                  >
                    <div className={`text-[13px] font-bold truncate ${done ? 'line-through text-[#7B8AA0] font-normal' : 'text-[#111D2E]'}`}>
                      {t.title}
                    </div>
                    <div className="text-[11px] text-[#4B5B73] tabular-nums truncate">
                      {t.assigneeName} · {t.dueDate ?? '未设定'}
                    </div>
                  </button>
                  {t.isOverdue && (
                    <span className="px-2 py-0.5 rounded bg-[#C9353F] text-white text-[10px] font-bold shrink-0 tabular-nums">
                      已逾期 {t.overdueDays}天
                    </span>
                  )}
                  {!t.isOverdue && !done && t.taskType === 'supervision' && (
                    <span className="px-2 py-0.5 rounded bg-[#FBF5E6] border border-[#C89B3C] text-[#946B1E] text-[10px] font-bold shrink-0">
                      重点督办
                    </span>
                  )}
                  {done && (
                    <span className="px-2 py-0.5 rounded bg-[#ECF8F2] text-[#167A4B] text-[10px] font-medium shrink-0">
                      已办结
                    </span>
                  )}
                </div>
              );
            })}
            {(summary?.todayTasks ?? []).length === 0 && (
              <div className="text-xs text-[#7B8AA0] py-6 text-center">暂无今日待办</div>
            )}
          </div>
        </section>

        {/* Right: AI Weekly Summary + Resource Hub Quick Strip */}
        <div className="lg:col-span-5 space-y-4">
          <section className="bg-white border border-[#DCE4EE] rounded-xl overflow-hidden">
            <div className="h-[3px] bg-[#164687]" />
            <div className="p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-[#111D2E] flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4 text-[#C89B3C]" />
                  AI 本周工作小结
                </h2>
                <span className="text-[11px] text-[#7B8AA0] tabular-nums">
                  {summary?.month ?? ''}
                </span>
              </div>
              <div className="rounded-lg bg-[#EDF2F8] p-3 text-xs text-[#4B5B73] leading-relaxed">
                系统自动读取本周已完成、在办、滞后与逾期任务，一键生成标准乡镇党政办口径周小结草稿，支持接入大模型润色与历史归档。
              </div>
              <div className="flex flex-wrap gap-2">
                <Link
                  to="/summary?action=draft"
                  className="px-3 py-1.5 rounded-md bg-[#164687] hover:bg-[#0F2D59] text-white text-xs font-bold"
                >
                  生成规则初稿
                </Link>
                <Link
                  to="/summary?action=polish"
                  className="px-3 py-1.5 rounded-md bg-[#FBF5E6] border border-[#C89B3C] text-[#946B1E] text-xs font-bold"
                >
                  AI 润色成文
                </Link>
                <button
                  type="button"
                  onClick={() => {
                    void apiFetch<{ title: string; ruleDraftText: string }>('/summaries/draft', {
                      method: 'POST',
                      body: JSON.stringify({}),
                    })
                      .then((res) => navigator.clipboard.writeText(`${res.title}\n\n${res.ruleDraftText}`))
                      .then(() => setError(null))
                      .catch(() => null);
                  }}
                  className="px-3 py-1.5 rounded-md bg-[#EDF2F8] hover:bg-[#E8F0FA] text-[#0F2D59] text-xs font-bold cursor-pointer"
                >
                  一键复制
                </button>
              </div>
            </div>
          </section>

          <section className="bg-white border border-[#DCE4EE] rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-[#111D2E]">办公室资料速查</h2>
              <Link to="/resources" className="text-[11px] font-medium text-[#164687] hover:underline">
                全部资料 &gt;
              </Link>
            </div>
            <div className="flex flex-wrap gap-2">
              {[
                { slug: 'handbook', label: '工作手册' },
                { slug: 'division', label: '人员分工表' },
                { slug: 'contacts', label: '内部通讯录' },
                { slug: 'attendance', label: '日常签到册' },
                { slug: 'templates', label: '公文台账模板库' },
              ].map((item) => (
                <Link
                  key={item.slug}
                  to={`/resources?category=${item.slug}`}
                  className="px-2.5 py-1.5 rounded-md bg-[#EDF2F8] hover:bg-[#E8F0FA] text-[#0F2D59] text-[11px] font-medium transition-colors"
                >
                  {item.label}
                </Link>
              ))}
            </div>
          </section>
        </div>
      </div>

      {/* Bottom: Supervision Preview Table */}
      <section className="hidden md:block bg-white border border-[#DCE4EE] rounded-xl p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-[#111D2E]">
            重点工作督办台账 · 领导交办 / 上级部署 / 阶段性专项督办
          </h2>
          <Link to="/supervision" className="text-xs font-bold text-[#164687] hover:underline">
            查看全部 &gt;
          </Link>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#EDF2F8] text-xs font-bold text-[#4B5B73]">
                <th className="py-2 px-3">任务内容</th>
                <th className="py-2 px-3 w-32">办结时限</th>
                <th className="py-2 px-3 w-20">责任人</th>
                <th className="py-2 px-3 w-24">推进状态</th>
                <th className="py-2 px-3">存在问题</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#DCE4EE] text-xs">
              {(summary?.recentSupervision ?? []).map((t) => (
                <tr
                  key={t.id}
                  onClick={() => setSelectedTaskId(t.id)}
                  className="hover:bg-[#F4F6FA] cursor-pointer"
                >
                  <td className="py-2.5 px-3 font-medium text-[#111D2E]">{t.title}</td>
                  <td className={`py-2.5 px-3 tabular-nums ${t.isOverdue ? 'text-[#C9353F] font-bold' : 'text-[#4B5B73]'}`}>
                    {t.dueDate ?? '未设定'}
                    {t.isOverdue ? ' 已逾期' : ''}
                  </td>
                  <td className="py-2.5 px-3 text-[#4B5B73]">{t.assigneeName}</td>
                  <td className="py-2.5 px-3">
                    <span
                      className={`px-2 py-0.5 rounded text-[11px] font-medium ${
                        t.status === 'completed'
                          ? 'bg-[#ECF8F2] text-[#167A4B]'
                          : t.status === 'delayed' || t.status === 'needs_coordination'
                            ? 'bg-[#FEF6E8] text-[#B86E0B]'
                            : 'bg-[#ECF3FC] text-[#1D5FB8]'
                      }`}
                    >
                      {TASK_STATUS_LABEL[t.status]}
                    </span>
                  </td>
                  <td className="py-2.5 px-3 text-[#7B8AA0]">{t.issueNote || '无'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <KpiDetailDrawer
        metric={activeMetric}
        month={summary?.month}
        onClose={() => setActiveMetric(null)}
        onSelectTask={(id) => setSelectedTaskId(id)}
        onToggleTask={handleToggleTask}
        refreshKey={refreshKey + localRefresh}
      />

      <TaskDetailDrawer
        taskId={selectedTaskId}
        users={users}
        onClose={() => setSelectedTaskId(null)}
        onChanged={() => setLocalRefresh((n) => n + 1)}
      />

      <UndoToast
        message={undoTarget ? `已标记「${undoTarget.title}」为已办结` : null}
        onUndo={() => void handleUndo()}
        onDismiss={() => setUndoTarget(null)}
      />
    </div>
  );
}
