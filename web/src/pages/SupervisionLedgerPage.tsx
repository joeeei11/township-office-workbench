import { useCallback, useEffect, useState } from 'react';
import { Download, Plus, Search } from 'lucide-react';
import {
  TASK_STATUS_LABEL,
  type TaskDto,
  type TaskStatus,
  type UserOption,
} from '../../../shared/types';
import { apiFetch, ApiError, getStoredToken } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { TaskDetailDrawer } from '../components/TaskDetailDrawer';
import { QuickAddModal } from '../components/QuickAddModal';

interface LedgerResponse {
  today: string;
  counts: {
    all: number;
    overdue: number;
    normal: number;
    needs_coordination: number;
    delayed: number;
    pending_review: number;
    completed: number;
  };
  items: TaskDto[];
}

function statusPillClass(status: TaskStatus): string {
  if (status === 'completed') return 'bg-[#ECF8F2] text-[#167A4B]';
  if (status === 'delayed' || status === 'needs_coordination') return 'bg-[#FEF6E8] text-[#B86E0B]';
  return 'bg-[#ECF3FC] text-[#1D5FB8]';
}

export function SupervisionLedgerPage({ refreshKey }: { refreshKey: number }) {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [data, setData] = useState<LedgerResponse | null>(null);
  const [users, setUsers] = useState<UserOption[]>([]);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [assigneeFilter, setAssigneeFilter] = useState<string>('');
  const [search, setSearch] = useState('');
  const [selectedTaskId, setSelectedTaskId] = useState<number | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const buildQuery = useCallback(() => {
    const p = new URLSearchParams({ taskType: 'supervision' });
    if (statusFilter === 'overdue') p.set('overdueOnly', 'true');
    else if (statusFilter !== 'all') p.set('status', statusFilter);
    if (assigneeFilter) p.set('assigneeId', assigneeFilter);
    if (search.trim()) p.set('q', search.trim());
    return p.toString();
  }, [statusFilter, assigneeFilter, search]);

  const load = useCallback(async () => {
    try {
      const [ledger, dir] = await Promise.all([
        apiFetch<LedgerResponse>(`/tasks?${buildQuery()}`),
        apiFetch<{ items: UserOption[] }>('/users/directory'),
      ]);
      setData(ledger);
      setUsers(dir.items);
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '加载督办台账失败');
    }
  }, [buildQuery]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  const handleExport = async () => {
    try {
      const token = getStoredToken();
      const res = await fetch(`/api/v1/tasks/export/xlsx?${buildQuery()}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) throw new Error('导出失败');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `重点工作督办台账-${data?.today ?? 'export'}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      setError('导出 Excel 失败，请稍后重试');
    }
  };

  const counts = data?.counts;
  const items = data?.items ?? [];

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-bold text-[#111D2E]">重点工作督办台账</h1>
        <p className="text-xs text-[#7B8AA0] mt-0.5">
          领导交办 · 上级文件部署 · 阶段性专项督查
        </p>
      </div>

      {/* Filter & action toolbar */}
      <div className="bg-white border border-[#DCE4EE] rounded-xl p-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {counts &&
            (
              [
                { key: 'all', label: `全部 (${counts.all})` },
                { key: 'overdue', label: `已逾期 (${counts.overdue})` },
                { key: 'delayed', label: `滞后 (${counts.delayed})` },
                { key: 'needs_coordination', label: `需协调 (${counts.needs_coordination})` },
                { key: 'pending_review', label: `待验收 (${counts.pending_review})` },
                { key: 'normal', label: `正常推进 (${counts.normal})` },
                { key: 'completed', label: `已办结 (${counts.completed})` },
              ] as const
            ).map((pill) => (
              <button
                key={pill.key}
                type="button"
                onClick={() => setStatusFilter(pill.key)}
                className={`px-2.5 py-1 rounded-md text-[11px] font-medium cursor-pointer tabular-nums transition-colors ${
                  statusFilter === pill.key
                    ? 'bg-[#164687] text-white'
                    : pill.key === 'overdue'
                      ? 'bg-[#FDF2F3] text-[#C9353F]'
                      : pill.key === 'delayed' || pill.key === 'needs_coordination'
                        ? 'bg-[#FEF6E8] text-[#B86E0B]'
                        : pill.key === 'completed'
                          ? 'bg-[#ECF8F2] text-[#167A4B]'
                          : 'bg-[#EDF2F8] text-[#4B5B73]'
                }`}
              >
                {pill.label}
              </button>
            ))}
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
          <div className="relative flex-1 md:w-44">
            <Search className="w-3.5 h-3.5 text-[#7B8AA0] absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="搜索任务 / 责任人..."
              className="w-full h-8 pl-8 pr-2.5 rounded-md bg-[#EDF2F8] text-xs focus:bg-white focus:outline-none focus:ring-1 focus:ring-[#164687]"
            />
          </div>
          <select
            value={assigneeFilter}
            onChange={(e) => setAssigneeFilter(e.target.value)}
            className="h-8 px-2 rounded-md bg-[#EDF2F8] text-xs text-[#4B5B73] focus:outline-none"
          >
            <option value="">全部责任人</option>
            {users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.displayName}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => void handleExport()}
            className="inline-flex items-center gap-1 h-8 px-3 rounded-md bg-[#ECF8F2] border border-[#B7DFC8] text-[#167A4B] text-xs font-bold cursor-pointer hover:bg-[#DFF3E8]"
          >
            <Download className="w-3.5 h-3.5" />
            导出 Excel
          </button>
          {isAdmin && (
            <button
              type="button"
              onClick={() => setShowAdd(true)}
              className="inline-flex items-center gap-1 h-8 px-3 rounded-md bg-[#164687] hover:bg-[#0F2D59] text-white text-xs font-bold cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              新增督办
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-lg bg-[#FDF2F3] border border-[#F5C6CA] px-3 py-2 text-xs text-[#C9353F]">
          {error}
        </div>
      )}

      {/* Desktop 8-column table */}
      <div className="hidden md:block bg-white border border-[#DCE4EE] rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#EDF2F8] text-xs font-bold text-[#4B5B73]">
                <th className="py-2.5 px-3 w-12">序号</th>
                <th className="py-2.5 px-3 min-w-[200px]">任务内容</th>
                <th className="py-2.5 px-3 w-36">办结时限</th>
                <th className="py-2.5 px-3 w-20">责任人</th>
                <th className="py-2.5 px-3 w-16">频率</th>
                <th className="py-2.5 px-3 w-24">推进状态</th>
                <th className="py-2.5 px-3 min-w-[180px]">存在问题</th>
                <th className="py-2.5 px-3 min-w-[160px]">备注</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#DCE4EE] text-xs">
              {items.map((t, idx) => (
                <tr
                  key={t.id}
                  onClick={() => setSelectedTaskId(t.id)}
                  className="hover:bg-[#F4F6FA] cursor-pointer transition-colors"
                >
                  <td className="py-3 px-3 text-[#7B8AA0] tabular-nums">{String(idx + 1).padStart(2, '0')}</td>
                  <td className="py-3 px-3 font-medium text-[#111D2E]">{t.title}</td>
                  <td className="py-3 px-3 tabular-nums">
                    <span className={t.isOverdue ? 'text-[#C9353F] font-bold' : 'text-[#4B5B73]'}>
                      {t.dueDate ?? '未设定'}
                      {t.isOverdue ? ` 已逾期` : ''}
                    </span>
                  </td>
                  <td className="py-3 px-3 text-[#4B5B73]">{t.assigneeName}</td>
                  <td className="py-3 px-3 text-[#7B8AA0]">{t.frequencyLabel}</td>
                  <td className="py-3 px-3">
                    <span className={`inline-block px-2 py-0.5 rounded text-[11px] font-medium ${statusPillClass(t.status)}`}>
                      {TASK_STATUS_LABEL[t.status]}
                    </span>
                  </td>
                  <td className="py-3 px-3 text-[#4B5B73]">{t.issueNote || '无'}</td>
                  <td className="py-3 px-3 text-[#7B8AA0]">{t.remark || '-'}</td>
                </tr>
              ))}
              {items.length === 0 && (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-[#7B8AA0]">
                    当前筛选条件下暂无督办任务
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Mobile card feed (zero horizontal table scroll) */}
      <div className="md:hidden space-y-2.5">
        {items.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setSelectedTaskId(t.id)}
            className={`w-full text-left rounded-xl p-3.5 border transition-colors ${
              t.isOverdue ? 'bg-[#FDF2F3] border-[#F5C6CA]' : 'bg-white border-[#DCE4EE]'
            }`}
          >
            <div className="flex items-start justify-between gap-2">
              <span className="text-[13px] font-bold text-[#111D2E]">{t.title}</span>
              <span className={`shrink-0 px-2 py-0.5 rounded text-[10px] font-bold ${statusPillClass(t.status)}`}>
                {TASK_STATUS_LABEL[t.status]}
              </span>
            </div>
            <div className="text-[11px] mt-1 tabular-nums flex flex-wrap gap-x-2 text-[#4B5B73]">
              <span className={t.isOverdue ? 'text-[#C9353F] font-bold' : ''}>
                {t.dueDate ?? '未设定'}
                {t.isOverdue ? ` · 已逾期${t.overdueDays}天` : ''}
              </span>
              <span>· {t.assigneeName}</span>
            </div>
            {t.issueNote && (
              <div className="text-[11px] text-[#B86E0B] mt-1.5 line-clamp-2">
                存在问题：{t.issueNote}
              </div>
            )}
          </button>
        ))}
        {items.length === 0 && (
          <div className="bg-white border border-[#DCE4EE] rounded-xl p-6 text-center text-xs text-[#7B8AA0]">
            当前筛选条件下暂无督办任务
          </div>
        )}
      </div>

      <TaskDetailDrawer
        taskId={selectedTaskId}
        users={users}
        onClose={() => setSelectedTaskId(null)}
        onChanged={() => void load()}
      />

      <QuickAddModal
        open={showAdd}
        defaultType="supervision"
        users={users}
        onClose={() => setShowAdd(false)}
        onCreated={() => void load()}
      />
    </div>
  );
}
