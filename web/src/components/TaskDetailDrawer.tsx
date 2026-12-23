import { useEffect, useState } from 'react';
import { X, CheckCircle2, RotateCcw, Clock } from 'lucide-react';
import {
  TASK_STATUS_LABEL,
  TASK_TYPE_LABEL,
  type AuditLogDto,
  type TaskDto,
  type TaskStatus,
  type UserOption,
} from '../../../shared/types';
import { apiFetch, ApiError } from '../lib/api';
import { useAuth } from '../context/AuthContext';

interface TaskDetailDrawerProps {
  taskId: number | null;
  users: UserOption[];
  onClose: () => void;
  onChanged: (task: TaskDto) => void;
}

const ALL_STATUSES: TaskStatus[] = [
  'normal',
  'needs_coordination',
  'delayed',
  'pending_review',
  'completed',
];

function formatAuditTime(iso: string): string {
  const dt = new Date(iso);
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(dt);
}

export function TaskDetailDrawer({ taskId, users, onClose, onChanged }: TaskDetailDrawerProps) {
  const { user } = useAuth();
  const [task, setTask] = useState<TaskDto | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLogDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [title, setTitle] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [assigneeId, setAssigneeId] = useState<string>('');
  const [status, setStatus] = useState<TaskStatus>('normal');
  const [issueNote, setIssueNote] = useState('');
  const [remark, setRemark] = useState('');

  useEffect(() => {
    if (!taskId) {
      setTask(null);
      return;
    }
    let active = true;
    setLoading(true);
    setError(null);
    apiFetch<{ task: TaskDto; auditLogs: AuditLogDto[] }>(`/tasks/${taskId}`)
      .then((res) => {
        if (!active) return;
        setTask(res.task);
        setAuditLogs(res.auditLogs);
        setTitle(res.task.title);
        setDueDate(res.task.dueDate ?? '');
        setAssigneeId(res.task.assigneeId ? String(res.task.assigneeId) : '');
        setStatus(res.task.status);
        setIssueNote(res.task.issueNote);
        setRemark(res.task.remark);
      })
      .catch((err) => {
        if (active) setError(err instanceof ApiError ? err.message : '加载任务详情失败');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [taskId]);

  if (!taskId) return null;

  const canEdit =
    !!task &&
    (user?.role === 'admin' ||
      task.assigneeId === user?.id ||
      task.createdBy === user?.id ||
      task.collaboratorIds.includes(user?.id ?? -1));

  const handleSave = async () => {
    if (!task || !canEdit) return;
    setSaving(true);
    setError(null);
    try {
      const res = await apiFetch<{ task: TaskDto; auditLogs: AuditLogDto[] }>(`/tasks/${task.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          title: title.trim() || task.title,
          dueDate: dueDate || null,
          assigneeId: assigneeId ? Number(assigneeId) : null,
          status,
          issueNote,
          remark,
        }),
      });
      setTask(res.task);
      setAuditLogs(res.auditLogs);
      onChanged(res.task);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '保存失败');
    } finally {
      setSaving(false);
    }
  };

  const handleToggle = async () => {
    if (!task || !canEdit) return;
    setSaving(true);
    setError(null);
    try {
      const res = await apiFetch<{ task: TaskDto; auditLogs: AuditLogDto[] }>(
        `/tasks/${task.id}/toggle-complete`,
        { method: 'POST' },
      );
      setTask(res.task);
      setStatus(res.task.status);
      setAuditLogs(res.auditLogs);
      onChanged(res.task);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '操作失败');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-40 flex justify-end">
      <div className="absolute inset-0 bg-[#0F2D59]/30 transition-opacity" onClick={onClose} />
      <aside className="relative z-10 w-full max-w-md bg-white h-full border-l border-[#DCE4EE] shadow-xl flex flex-col">
        <div className="px-5 py-4 border-b border-[#DCE4EE] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <h2 className="text-base font-bold text-[#111D2E]">任务详情</h2>
            {task && (
              <span
                className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                  task.taskType === 'supervision'
                    ? 'bg-[#FBF5E6] text-[#946B1E] border border-[#C89B3C]/50'
                    : task.taskType === 'routine'
                      ? 'bg-[#ECF3FC] text-[#1D5FB8]'
                      : 'bg-[#EDF2F8] text-[#4B5B73]'
                }`}
              >
                {TASK_TYPE_LABEL[task.taskType]}
              </span>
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

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {loading && <div className="text-sm text-[#7B8AA0]">加载中...</div>}
          {error && (
            <div className="rounded-lg bg-[#FDF2F3] border border-[#F5C6CA] px-3 py-2 text-xs text-[#C9353F]">
              {error}
            </div>
          )}

          {task && !loading && (
            <>
              <div>
                <label className="block text-xs font-medium text-[#4B5B73] mb-1">任务内容</label>
                <input
                  type="text"
                  disabled={!canEdit}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[#DCE4EE] text-sm text-[#111D2E] disabled:bg-[#F4F6FA] focus:outline-none focus:border-[#164687]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#4B5B73] mb-1">办结时限</label>
                  <input
                    type="date"
                    disabled={!canEdit}
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#DCE4EE] text-sm tabular-nums disabled:bg-[#F4F6FA] focus:outline-none focus:border-[#164687]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#4B5B73] mb-1">责任人</label>
                  <select
                    disabled={!canEdit}
                    value={assigneeId}
                    onChange={(e) => setAssigneeId(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#DCE4EE] text-sm disabled:bg-[#F4F6FA] focus:outline-none focus:border-[#164687]"
                  >
                    <option value="">未指派</option>
                    {users.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.displayName}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#4B5B73] mb-1">推进状态</label>
                  <select
                    disabled={!canEdit}
                    value={status}
                    onChange={(e) => setStatus(e.target.value as TaskStatus)}
                    className="w-full px-3 py-2 rounded-lg border border-[#DCE4EE] text-sm disabled:bg-[#F4F6FA] focus:outline-none focus:border-[#164687]"
                  >
                    {ALL_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {TASK_STATUS_LABEL[s]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#4B5B73] mb-1">任务频率</label>
                  <div className="px-3 py-2 rounded-lg bg-[#F4F6FA] border border-[#DCE4EE] text-sm text-[#4B5B73]">
                    {task.frequencyLabel}
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#4B5B73] mb-1">存在问题</label>
                <textarea
                  rows={2}
                  disabled={!canEdit}
                  value={issueNote}
                  onChange={(e) => setIssueNote(e.target.value)}
                  placeholder="如有推进梗阻、需协调事项请填写..."
                  className="w-full px-3 py-2 rounded-lg border border-[#DCE4EE] text-sm disabled:bg-[#F4F6FA] focus:outline-none focus:border-[#164687]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#4B5B73] mb-1">备注说明</label>
                <textarea
                  rows={2}
                  disabled={!canEdit}
                  value={remark}
                  onChange={(e) => setRemark(e.target.value)}
                  placeholder="进展备注、归档说明..."
                  className="w-full px-3 py-2 rounded-lg border border-[#DCE4EE] text-sm disabled:bg-[#F4F6FA] focus:outline-none focus:border-[#164687]"
                />
              </div>

              {canEdit && (
                <div className="flex gap-2.5 pt-1">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleToggle()}
                    className={`flex-1 h-10 rounded-lg text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                      task.status === 'completed'
                        ? 'bg-[#EDF2F8] text-[#4B5B73] hover:bg-[#E2E9F2]'
                        : 'bg-[#164687] text-white hover:bg-[#0F2D59]'
                    }`}
                  >
                    {task.status === 'completed' ? (
                      <>
                        <RotateCcw className="w-3.5 h-3.5" />
                        重新打开任务
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        勾选办结销号
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleSave()}
                    className="flex-1 h-10 rounded-lg border border-[#164687] text-[#164687] hover:bg-[#E8F0FA] text-xs font-bold cursor-pointer transition-colors"
                  >
                    {saving ? '保存中...' : '保存修改'}
                  </button>
                </div>
              )}

              <div className="rounded-xl bg-[#EDF2F8] p-3.5 space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-bold text-[#4B5B73]">
                  <Clock className="w-3.5 h-3.5" />
                  操作留痕
                </div>
                {auditLogs.length === 0 ? (
                  <div className="text-xs text-[#7B8AA0]">暂无操作记录</div>
                ) : (
                  <ul className="space-y-1.5">
                    {auditLogs.map((log) => (
                      <li key={log.id} className="text-[11px] text-[#4B5B73] leading-relaxed tabular-nums">
                        <span className="text-[#7B8AA0] mr-2">{formatAuditTime(log.createdAt)}</span>
                        <span className="font-medium text-[#111D2E] mr-1.5">{log.actorName}</span>
                        <span>{log.summary}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </>
          )}
        </div>
      </aside>
    </div>
  );
}
