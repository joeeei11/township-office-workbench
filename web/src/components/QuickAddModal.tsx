import { useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import type { TaskDto, TaskType, UserOption } from '../../../shared/types';
import { apiFetch, ApiError } from '../lib/api';
import { useAuth } from '../context/AuthContext';

interface QuickAddModalProps {
  open: boolean;
  defaultDate?: string;
  defaultType?: TaskType;
  users: UserOption[];
  onClose: () => void;
  onCreated: (task: TaskDto) => void;
}

function getTodayYmd(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

export function QuickAddModal({
  open,
  defaultDate,
  defaultType = 'adhoc',
  users,
  onClose,
  onCreated,
}: QuickAddModalProps) {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [taskType, setTaskType] = useState<TaskType>(defaultType === 'supervision' && isAdmin ? 'supervision' : 'adhoc');
  const [title, setTitle] = useState('');
  const [dueDate, setDueDate] = useState(defaultDate ?? getTodayYmd());
  const [assigneeId, setAssigneeId] = useState<string>(user ? String(user.id) : '');
  const [issueNote, setIssueNote] = useState('');
  const [remark, setRemark] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setError('请输入工作内容');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const res = await apiFetch<{ task: TaskDto }>('/tasks', {
        method: 'POST',
        body: JSON.stringify({
          taskType: isAdmin ? taskType : 'adhoc',
          title: title.trim(),
          dueDate: dueDate || getTodayYmd(),
          assigneeId: assigneeId ? Number(assigneeId) : null,
          issueNote,
          remark,
          frequencyLabel: '单次',
        }),
      });
      setTitle('');
      setIssueNote('');
      setRemark('');
      onCreated(res.task);
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '提交失败');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end md:items-center justify-center">
      <div className="absolute inset-0 bg-[#0F2D59]/40" onClick={onClose} />
      <div className="relative z-10 w-full md:max-w-lg bg-white rounded-t-2xl md:rounded-2xl border border-[#DCE4EE] p-5 md:p-6 shadow-xl">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-base font-bold text-[#111D2E]">快速新增任务</h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-md text-[#7B8AA0] hover:bg-[#EDF2F8] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          {isAdmin && (
            <div className="flex gap-2">
              {(
                [
                  { value: 'adhoc', label: '临时任务' },
                  { value: 'supervision', label: '重点督办' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setTaskType(opt.value)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors cursor-pointer ${
                    taskType === opt.value
                      ? opt.value === 'supervision'
                        ? 'bg-[#FBF5E6] border-[#C89B3C] text-[#946B1E]'
                        : 'bg-[#E8F0FA] border-[#164687] text-[#164687]'
                      : 'bg-white border-[#DCE4EE] text-[#4B5B73]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-[#4B5B73] mb-1">任务内容</label>
            <input
              type="text"
              autoFocus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="请输入工作内容..."
              className="w-full h-10 px-3 rounded-lg border border-[#DCE4EE] bg-[#F4F6FA]/60 text-sm focus:bg-white focus:outline-none focus:border-[#164687]"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#4B5B73] mb-1">截止日期</label>
              <input
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-[#DCE4EE] text-sm tabular-nums focus:outline-none focus:border-[#164687]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#4B5B73] mb-1">责任人</label>
              <select
                value={assigneeId}
                onChange={(e) => setAssigneeId(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-[#DCE4EE] text-sm focus:outline-none focus:border-[#164687]"
              >
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.displayName}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {taskType === 'supervision' && (
            <div>
              <label className="block text-xs font-medium text-[#4B5B73] mb-1">存在问题（选填）</label>
              <input
                type="text"
                value={issueNote}
                onChange={(e) => setIssueNote(e.target.value)}
                placeholder="如涉及协调难点可先行标注..."
                className="w-full h-10 px-3 rounded-lg border border-[#DCE4EE] text-sm focus:outline-none focus:border-[#164687]"
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-[#4B5B73] mb-1">备注说明（选填）</label>
            <input
              type="text"
              value={remark}
              onChange={(e) => setRemark(e.target.value)}
              placeholder="支持后续补录"
              className="w-full h-10 px-3 rounded-lg border border-[#DCE4EE] text-sm focus:outline-none focus:border-[#164687]"
            />
          </div>

          {error && (
            <div className="rounded-lg bg-[#FDF2F3] border border-[#F5C6CA] px-3 py-2 text-xs text-[#C9353F]">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full h-11 rounded-lg bg-[#164687] hover:bg-[#0F2D59] disabled:opacity-60 text-white text-sm font-bold cursor-pointer transition-colors"
          >
            {submitting ? '正在提交...' : '确认提交并全员同步'}
          </button>
        </form>
      </div>
    </div>
  );
}
