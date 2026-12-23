import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Check, Plus, AlertCircle, CheckCircle2 } from 'lucide-react';
import type { TaskDto, TodayTasksResponse, UserOption } from '../../../shared/types';
import { apiFetch, ApiError } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { TaskDetailDrawer } from '../components/TaskDetailDrawer';
import { UndoToast } from '../components/UndoToast';

type TodoFilter = 'all' | 'overdue' | 'supervision' | 'routine' | 'adhoc';

export function TodayTodosPage({ refreshKey }: { refreshKey: number }) {
  const { user } = useAuth();
  const [data, setData] = useState<TodayTasksResponse | null>(null);
  const [users, setUsers] = useState<UserOption[]>([]);
  const [filter, setFilter] = useState<TodoFilter>('all');
  const [loading, setLoading] = useState(true);
  const [quickTitle, setQuickTitle] = useState('');
  const [quickAdding, setQuickAdding] = useState(false);
  const [selectedTaskId, setSelectedTaskId] = useState<number | null>(null);
  const [undoTarget, setUndoTarget] = useState<{ taskId: number; title: string; wasCompleted: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [todayRes, userRes] = await Promise.all([
        apiFetch<TodayTasksResponse>(`/tasks/today?filter=${filter}`),
        apiFetch<{ items: UserOption[] }>('/users/directory'),
      ]);
      setData(todayRes);
      setUsers(userRes.items);
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '加载今日待办失败');
    } finally {
      setLoading(false);
    }
  }, [filter]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  const handleQuickAdd = async (e: FormEvent) => {
    e.preventDefault();
    if (!quickTitle.trim() || !data) return;
    setQuickAdding(true);
    try {
      await apiFetch('/tasks', {
        method: 'POST',
        body: JSON.stringify({
          taskType: 'adhoc',
          title: quickTitle.trim(),
          dueDate: data.today,
          assigneeId: user?.id ?? null,
          frequencyLabel: '单次',
        }),
      });
      setQuickTitle('');
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '新增失败');
    } finally {
      setQuickAdding(false);
    }
  };

  const handleToggle = async (task: TaskDto) => {
    const wasCompleted = task.status === 'completed';
    // Optimistic update
    setData((prev) =>
      prev
        ? {
            ...prev,
            items: prev.items.map((t) =>
              t.id === task.id
                ? { ...t, status: wasCompleted ? t.previousStatus ?? 'normal' : 'completed', isOverdue: false }
                : t,
            ),
          }
        : prev,
    );
    try {
      await apiFetch(`/tasks/${task.id}/toggle-complete`, { method: 'POST' });
      if (!wasCompleted) {
        setUndoTarget({ taskId: task.id, title: task.title, wasCompleted });
      }
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '无权限操作该任务');
      await load();
    }
  };

  const handleUndo = async () => {
    if (!undoTarget) return;
    const id = undoTarget.taskId;
    setUndoTarget(null);
    await apiFetch(`/tasks/${id}/toggle-complete`, { method: 'POST' }).catch(() => null);
    await load();
  };

  const items = data?.items ?? [];
  const overdueItems = items.filter((t) => t.isOverdue);
  const supervisionItems = items.filter((t) => !t.isOverdue && t.taskType === 'supervision');
  const dailyItems = items.filter((t) => !t.isOverdue && t.taskType !== 'supervision');

  const renderTaskRow = (task: TaskDto) => {
    const done = task.status === 'completed';
    return (
      <div
        key={task.id}
        className={`flex items-center gap-3 px-3.5 py-3 rounded-lg border transition-all duration-180 ${
          task.isOverdue
            ? 'bg-[#FDF2F3] border-[#F5C6CA]'
            : done
              ? 'bg-[#EDF2F8]/70 border-[#DCE4EE]/80'
              : 'bg-white border-[#DCE4EE] hover:border-[#C2CFE0]'
        }`}
      >
        <button
          type="button"
          aria-label={done ? `恢复 ${task.title}` : `完成 ${task.title}`}
          onClick={() => void handleToggle(task)}
          className={`w-5 h-5 md:w-4 md:h-4 rounded flex items-center justify-center border shrink-0 cursor-pointer transition-colors ${
            done
              ? 'bg-[#167A4B] border-[#167A4B] text-white'
              : task.isOverdue
                ? 'bg-white border-[#C9353F]'
                : task.taskType === 'supervision'
                  ? 'bg-white border-[#C89B3C]'
                  : 'bg-white border-[#1D5FB8]'
          }`}
        >
          {done && <Check className="w-3 h-3 stroke-[3]" />}
        </button>

        <button
          type="button"
          onClick={() => setSelectedTaskId(task.id)}
          className="flex-1 min-w-0 text-left cursor-pointer"
        >
          <div
            className={`text-[13px] font-bold truncate transition-colors ${
              done ? 'line-through text-[#7B8AA0] font-normal' : 'text-[#111D2E]'
            }`}
          >
            {task.title}
          </div>
          <div className="text-[11px] text-[#4B5B73] mt-0.5 tabular-nums truncate">
            {task.taskType === 'supervision'
              ? '重点督办'
              : task.taskType === 'routine'
                ? `常规固定 · ${task.frequencyLabel}`
                : '临时任务'}{' '}
            · 责任人：{task.assigneeName}
            {task.dueDate ? ` · 截止 ${task.dueDate}` : ''}
          </div>
        </button>

        <div className="shrink-0 flex items-center gap-1.5">
          {task.isOverdue && (
            <span className="px-2 py-0.5 rounded bg-[#C9353F] text-white text-[10px] font-bold tabular-nums">
              已逾期 {task.overdueDays}天
            </span>
          )}
          {!task.isOverdue && done && (
            <span className="px-2 py-0.5 rounded bg-[#ECF8F2] text-[#167A4B] text-[10px] font-medium">
              已办结
            </span>
          )}
          {!task.isOverdue && !done && task.taskType === 'supervision' && (
            <span className="px-2 py-0.5 rounded bg-[#FBF5E6] border border-[#C89B3C] text-[#946B1E] text-[10px] font-bold">
              重点督办
            </span>
          )}
          {!task.isOverdue && !done && task.taskType === 'routine' && (
            <span className="px-2 py-0.5 rounded bg-[#ECF3FC] text-[#1D5FB8] text-[10px] font-medium">
              常规·{task.frequencyLabel}
            </span>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-bold text-[#111D2E] tabular-nums">
            今日待办 · {data?.today ?? ''}
          </h1>
          <p className="text-xs text-[#7B8AA0] mt-0.5">
            勾选即办结 · 重点督办截止前 3 天自动浮现 · 误点支持 5 秒撤销
          </p>
        </div>
        {data && (
          <span
            className={`text-xs font-bold tabular-nums ${
              data.counts.overdue > 0 ? 'text-[#C9353F]' : 'text-[#167A4B]'
            }`}
          >
            共 {data.counts.all} 项待办，{data.counts.overdue} 项逾期
          </span>
        )}
      </div>

      {/* Inline quick-add bar */}
      <form
        onSubmit={handleQuickAdd}
        className="bg-white border border-[#DCE4EE] rounded-xl px-3.5 py-2.5 flex items-center gap-2.5"
      >
        <input
          type="text"
          value={quickTitle}
          onChange={(e) => setQuickTitle(e.target.value)}
          placeholder="输入临时任务内容，回车快速新增..."
          className="flex-1 min-w-0 text-sm text-[#111D2E] placeholder:text-[#7B8AA0] focus:outline-none"
        />
        <span className="hidden sm:inline text-[11px] text-[#7B8AA0] shrink-0">
          截止：今日 · 责任人：{user?.displayName}
        </span>
        <button
          type="submit"
          disabled={quickAdding || !quickTitle.trim()}
          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#164687] hover:bg-[#0F2D59] disabled:opacity-50 text-white text-xs font-bold cursor-pointer shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          添加
        </button>
      </form>

      {/* Filter pills */}
      {data && (
        <div className="flex flex-wrap gap-2">
          {(
            [
              { key: 'all', label: `全部 (${data.counts.all})` },
              { key: 'overdue', label: `已逾期 (${data.counts.overdue})` },
              { key: 'supervision', label: `重点督办 (${data.counts.supervision})` },
              { key: 'routine', label: `常规固定 (${data.counts.routine})` },
              { key: 'adhoc', label: `临时任务 (${data.counts.adhoc})` },
            ] as const
          ).map((f) => (
            <button
              key={f.key}
              type="button"
              onClick={() => setFilter(f.key)}
              className={`px-3 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer tabular-nums ${
                filter === f.key
                  ? 'bg-[#164687] text-white'
                  : f.key === 'overdue'
                    ? 'bg-[#FDF2F3] text-[#C9353F] border border-[#F5C6CA]/60'
                    : f.key === 'supervision'
                      ? 'bg-[#FBF5E6] text-[#946B1E]'
                      : 'bg-white border border-[#DCE4EE] text-[#4B5B73]'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      )}

      {error && (
        <div className="rounded-lg bg-[#FDF2F3] border border-[#F5C6CA] px-3 py-2 text-xs text-[#C9353F]">
          {error}
        </div>
      )}

      {loading ? (
        <div className="bg-white border border-[#DCE4EE] rounded-xl p-6 text-sm text-[#7B8AA0]">
          正在加载今日待办...
        </div>
      ) : (
        <div className="space-y-4">
          {/* Overdue section or reassuring green empty state */}
          {overdueItems.length > 0 ? (
            <section className="bg-[#FDF2F3] border border-[#F5C6CA] rounded-xl p-4 space-y-2.5">
              <div className="flex items-center gap-1.5 text-[13px] font-bold text-[#C9353F]">
                <AlertCircle className="w-4 h-4" />
                逾期提醒（{overdueItems.length} 项）· 优先办理销号
              </div>
              <div className="space-y-2">{overdueItems.map(renderTaskRow)}</div>
            </section>
          ) : (
            (filter === 'all' || filter === 'overdue') && (
              <div className="rounded-xl bg-[#ECF8F2] border border-[#C6E5D4] px-4 py-3 flex items-center gap-2 text-xs font-bold text-[#167A4B]">
                <CheckCircle2 className="w-4 h-4" />
                今日无逾期任务 · 保持日清日结好节奏
              </div>
            )
          )}

          {/* Surfaced supervision tasks */}
          {supervisionItems.length > 0 && (
            <section className="bg-white border border-[#DCE4EE] rounded-xl p-4 space-y-2.5">
              <div className="text-[13px] font-bold text-[#946B1E]">
                重点督办自动浮现（截止 &lt;= 3天 · {supervisionItems.length} 项）
              </div>
              <div className="space-y-2">{supervisionItems.map(renderTaskRow)}</div>
            </section>
          )}

          {/* Routine & Adhoc */}
          {dailyItems.length > 0 && (
            <section className="bg-white border border-[#DCE4EE] rounded-xl p-4 space-y-2.5">
              <div className="text-[13px] font-bold text-[#111D2E]">
                今日常规固定 &amp; 临时任务（{dailyItems.length} 项）
              </div>
              <div className="space-y-2">{dailyItems.map(renderTaskRow)}</div>
            </section>
          )}
        </div>
      )}

      <TaskDetailDrawer
        taskId={selectedTaskId}
        users={users}
        onClose={() => setSelectedTaskId(null)}
        onChanged={() => void load()}
      />

      <UndoToast
        message={undoTarget ? `已标记「${undoTarget.title}」为已办结` : null}
        onUndo={() => void handleUndo()}
        onDismiss={() => setUndoTarget(null)}
      />
    </div>
  );
}
