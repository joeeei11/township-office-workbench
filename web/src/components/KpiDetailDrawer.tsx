import { useEffect, useState } from 'react';
import { X, Check } from 'lucide-react';
import type { KpiDetailResponse, KpiMetricKey, TaskDto } from '../../../shared/types';
import { apiFetch, ApiError } from '../lib/api';

interface KpiDetailDrawerProps {
  metric: KpiMetricKey | null;
  month?: string;
  onClose: () => void;
  onSelectTask: (taskId: number) => void;
  onToggleTask: (task: TaskDto) => Promise<void>;
  refreshKey: number;
}

export function KpiDetailDrawer({
  metric,
  month,
  onClose,
  onSelectTask,
  onToggleTask,
  refreshKey,
}: KpiDetailDrawerProps) {
  const [data, setData] = useState<KpiDetailResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!metric) {
      setData(null);
      return;
    }
    let active = true;
    setLoading(true);
    setError(null);
    const q = new URLSearchParams({ metric });
    if (month) q.set('month', month);
    apiFetch<KpiDetailResponse>(`/dashboard/kpi-detail?${q.toString()}`)
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err) => {
        if (active) setError(err instanceof ApiError ? err.message : '加载明细失败');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [metric, month, refreshKey]);

  if (!metric) return null;

  return (
    <div className="fixed inset-0 z-40 flex justify-end">
      <div className="absolute inset-0 bg-[#0F2D59]/30" onClick={onClose} />
      <aside className="relative z-10 w-full max-w-md bg-white h-full border-l border-[#DCE4EE] shadow-xl flex flex-col">
        <div className="px-5 py-4 border-b border-[#DCE4EE] flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-[#111D2E]">
              {data?.label ?? 'KPI 明细'}
            </h2>
            {data && (
              <p className="text-xs text-[#7B8AA0] tabular-nums mt-0.5">
                {data.month} · 共 {data.items.length} 项
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-md text-[#7B8AA0] hover:bg-[#EDF2F8] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-2">
          {loading && <div className="text-sm text-[#7B8AA0] p-2">正在加载明细...</div>}
          {error && (
            <div className="rounded-lg bg-[#FDF2F3] border border-[#F5C6CA] px-3 py-2 text-xs text-[#C9353F]">
              {error}
            </div>
          )}
          {!loading && data && data.items.length === 0 && (
            <div className="rounded-xl bg-[#ECF8F2] border border-[#C6E5D4] p-4 text-center text-xs font-bold text-[#167A4B]">
              当前指标暂无任务记录
            </div>
          )}
          {!loading &&
            data?.items.map((t) => {
              const done = t.status === 'completed';
              return (
                <div
                  key={t.id}
                  className={`flex items-center gap-3 p-3 rounded-lg border ${
                    t.isOverdue
                      ? 'bg-[#FDF2F3] border-[#F5C6CA]'
                      : done
                        ? 'bg-[#EDF2F8]/70 border-[#DCE4EE]'
                        : 'bg-white border-[#DCE4EE]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => void onToggleTask(t)}
                    className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 cursor-pointer ${
                      done ? 'bg-[#167A4B] border-[#167A4B] text-white' : 'bg-white border-[#4B5B73]'
                    }`}
                  >
                    {done && <Check className="w-3 h-3 stroke-[3]" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onSelectTask(t.id);
                    }}
                    className="flex-1 min-w-0 text-left cursor-pointer"
                  >
                    <div className={`text-xs font-bold truncate ${done ? 'line-through text-[#7B8AA0]' : 'text-[#111D2E]'}`}>
                      {t.title}
                    </div>
                    <div className="text-[11px] text-[#4B5B73] mt-0.5 tabular-nums">
                      {t.assigneeName} · {t.dueDate ?? '未设定'}
                      {t.isOverdue ? ` · 已逾期${t.overdueDays}天` : ''}
                    </div>
                  </button>
                </div>
              );
            })}
        </div>

        <div className="p-4 border-t border-[#DCE4EE]">
          <button
            type="button"
            onClick={onClose}
            className="w-full h-9 rounded-lg bg-[#EDF2F8] hover:bg-[#E2E9F2] text-[#4B5B73] text-xs font-bold cursor-pointer"
          >
            关闭抽屉 · 返回总览
          </button>
        </div>
      </aside>
    </div>
  );
}
