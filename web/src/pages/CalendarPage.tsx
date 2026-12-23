import { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import type { CalendarMonthResponse, TaskDto, UserOption } from '../../../shared/types';
import { apiFetch } from '../lib/api';
import { TaskDetailDrawer } from '../components/TaskDetailDrawer';
import { QuickAddModal } from '../components/QuickAddModal';

function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
}

function buildCalendarCells(month: string): Array<{ date: string; inMonth: boolean }> {
  const [y, m] = month.split('-').map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1));
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const startOffset = (first.getUTCDay() + 6) % 7; // Monday = 0
  const cells: Array<{ date: string; inMonth: boolean }> = [];

  for (let i = -startOffset; i < lastDay + ((7 - ((startOffset + lastDay) % 7)) % 7); i += 1) {
    const dt = new Date(Date.UTC(y, m - 1, 1 + i));
    const dateStr = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
    cells.push({ date: dateStr, inMonth: dt.getUTCMonth() === m - 1 });
  }
  return cells;
}

export function CalendarPage({ refreshKey }: { refreshKey: number }) {
  const [month, setMonth] = useState<string>(() =>
    new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Shanghai',
      year: 'numeric',
      month: '2-digit',
    })
      .format(new Date())
      .slice(0, 7),
  );
  const [data, setData] = useState<CalendarMonthResponse | null>(null);
  const [users, setUsers] = useState<UserOption[]>([]);
  const [selectedDate, setSelectedDate] = useState<string>('');
  const [selectedTaskId, setSelectedTaskId] = useState<number | null>(null);
  const [showAdd, setShowAdd] = useState(false);

  const load = useCallback(async () => {
    const [cal, dir] = await Promise.all([
      apiFetch<CalendarMonthResponse>(`/tasks/calendar?month=${month}`),
      apiFetch<{ items: UserOption[] }>('/users/directory'),
    ]);
    setData(cal);
    setUsers(dir.items);
    setSelectedDate((prev) => (prev && prev.startsWith(month) ? prev : cal.today.startsWith(month) ? cal.today : `${month}-01`));
  }, [month]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  const cells = useMemo(() => buildCalendarCells(month), [month]);
  const selectedTasks = (selectedDate && data?.days[selectedDate]) || [];

  const chipClass = (t: TaskDto) => {
    if (t.isOverdue) return 'bg-[#FDF2F3] text-[#C9353F] border-[#F5C6CA]';
    if (t.status === 'completed') return 'bg-[#ECF8F2] text-[#167A4B] border-[#C6E5D4]';
    if (t.taskType === 'supervision') return 'bg-[#FBF5E6] text-[#946B1E] border-[#E7C983]';
    return 'bg-[#ECF3FC] text-[#1D5FB8] border-[#C9DDF6]';
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
      {/* Left: Month Calendar Grid */}
      <div className="lg:col-span-8 xl:col-span-9 bg-white border border-[#DCE4EE] rounded-xl p-4 md:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setMonth((m) => shiftMonth(m, -1))}
              className="p-1.5 rounded-md hover:bg-[#EDF2F8] text-[#4B5B73] cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <h1 className="text-base font-bold text-[#111D2E] tabular-nums">
              {month.slice(0, 4)}年 {Number(month.slice(5, 7))}月 政务日历
            </h1>
            <button
              type="button"
              onClick={() => setMonth((m) => shiftMonth(m, 1))}
              className="p-1.5 rounded-md hover:bg-[#EDF2F8] text-[#4B5B73] cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <div className="flex items-center gap-3">
            <span className="hidden sm:inline text-[11px] text-[#7B8AA0]">
              图例：<span className="text-[#C9353F]">逾期(红)</span> ·{' '}
              <span className="text-[#946B1E]">督办(金)</span> ·{' '}
              <span className="text-[#1D5FB8]">常规(蓝)</span> ·{' '}
              <span className="text-[#167A4B]">已办结(绿)</span>
            </span>
            <button
              type="button"
              onClick={() => {
                if (data?.today) {
                  setMonth(data.today.slice(0, 7));
                  setSelectedDate(data.today);
                }
              }}
              className="px-2.5 py-1 rounded-md bg-[#E8F0FA] text-[#164687] text-xs font-bold cursor-pointer"
            >
              回到今天
            </button>
          </div>
        </div>

        <div className="grid grid-cols-7 gap-1.5 text-center text-xs font-bold text-[#4B5B73] pt-1">
          {['周一', '周二', '周三', '周四', '周五', '周六', '周日'].map((d) => (
            <div key={d} className="py-1">
              {d}
            </div>
          ))}
        </div>

        <div className="grid grid-cols-7 gap-1.5">
          {cells.map((cell) => {
            const tasks = data?.days[cell.date] ?? [];
            const isToday = cell.date === data?.today;
            const isSelected = cell.date === selectedDate;
            const dayNum = Number(cell.date.slice(8, 10));
            return (
              <button
                key={cell.date}
                type="button"
                onClick={() => setSelectedDate(cell.date)}
                className={`min-h-[68px] md:min-h-[86px] rounded-lg border p-1.5 text-left flex flex-col gap-1 transition-colors cursor-pointer ${
                  isSelected
                    ? 'bg-[#E8F0FA] border-[#164687] border-[1.5px]'
                    : isToday
                      ? 'bg-[#F4F8FE] border-[#164687]/60'
                      : cell.inMonth
                        ? 'bg-white border-[#DCE4EE] hover:border-[#C2CFE0]'
                        : 'bg-[#F9FAFC] border-[#EDF2F8]'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span
                    className={`text-[11px] tabular-nums font-bold ${
                      isToday
                        ? 'text-[#164687]'
                        : cell.inMonth
                          ? 'text-[#4B5B73]'
                          : 'text-[#B2BCCB]'
                    }`}
                  >
                    {dayNum}
                    {isToday ? ' 今日' : ''}
                  </span>
                </div>
                <div className="space-y-0.5 overflow-hidden">
                  {tasks.slice(0, 2).map((t) => (
                    <div
                      key={t.id}
                      className={`hidden md:block px-1 py-0.5 rounded border text-[10px] truncate ${chipClass(t)}`}
                    >
                      {t.title}
                    </div>
                  ))}
                  {tasks.length > 0 && (
                    <div className="md:hidden w-1.5 h-1.5 rounded-full bg-[#164687]" />
                  )}
                  {tasks.length > 2 && (
                    <div className="hidden md:block text-[10px] text-[#7B8AA0]">
                      +{tasks.length - 2} 项
                    </div>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Right: Selected Day Agenda Panel */}
      <aside className="lg:col-span-4 xl:col-span-3 bg-white border border-[#DCE4EE] rounded-xl p-4 md:p-5 flex flex-col gap-3 h-fit">
        <div>
          <h2 className="text-sm font-bold text-[#111D2E] tabular-nums">{selectedDate || '选择日期'}</h2>
          <p className="text-xs text-[#7B8AA0] mt-0.5 tabular-nums">
            当日共 {selectedTasks.length} 项任务（
            {selectedTasks.filter((t) => t.status === 'completed').length} 项已办结）
          </p>
        </div>

        <div className="space-y-2">
          {selectedTasks.length === 0 ? (
            <div className="text-xs text-[#7B8AA0] py-4 text-center bg-[#F4F6FA] rounded-lg">
              当日无安排任务
            </div>
          ) : (
            selectedTasks.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSelectedTaskId(t.id)}
                className={`w-full text-left p-2.5 rounded-lg border text-xs cursor-pointer ${chipClass(t)}`}
              >
                <div className="font-bold truncate">{t.title}</div>
                <div className="text-[11px] opacity-85 mt-0.5">
                  {t.assigneeName} · {t.frequencyLabel}
                </div>
              </button>
            ))
          )}
        </div>

        <button
          type="button"
          onClick={() => setShowAdd(true)}
          className="w-full h-9 rounded-lg bg-[#164687] hover:bg-[#0F2D59] text-white text-xs font-bold inline-flex items-center justify-center gap-1 cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          在 {selectedDate.slice(5)} 新增任务
        </button>
      </aside>

      <TaskDetailDrawer
        taskId={selectedTaskId}
        users={users}
        onClose={() => setSelectedTaskId(null)}
        onChanged={() => void load()}
      />

      <QuickAddModal
        open={showAdd}
        defaultDate={selectedDate}
        users={users}
        onClose={() => setShowAdd(false)}
        onCreated={() => void load()}
      />
    </div>
  );
}
