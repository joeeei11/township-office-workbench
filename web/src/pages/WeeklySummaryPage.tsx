import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Sparkles,
  RefreshCw,
  RotateCcw,
  Archive,
  Copy,
  Download,
  ChevronLeft,
  ChevronRight,
  Trash2,
  X,
  Check,
  AlertTriangle,
  FileText,
} from 'lucide-react';
import {
  TASK_STATUS_LABEL,
  TASK_TYPE_LABEL,
  type TaskDto,
  type WeeklySummaryArchiveDto,
  type WeeklySummaryDraftResponse,
  type WeeklySummaryStats,
} from '../../../shared/types';
import { apiFetch, ApiError } from '../lib/api';

function shiftDate(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m ?? 1) - 1, d ?? 1));
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

const EMPTY_STATS: WeeklySummaryStats = {
  routineDone: 0,
  adhocDone: 0,
  supervisionDone: 0,
  supervisionActive: 0,
  delayedOrOverdueCount: 0,
  totalSourceCount: 0,
};

export function WeeklySummaryPage({ refreshKey }: { refreshKey: number }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const [periodStart, setPeriodStart] = useState('');
  const [periodEnd, setPeriodEnd] = useState('');
  const [title, setTitle] = useState('');
  const [ruleDraftText, setRuleDraftText] = useState('');
  const [editorText, setEditorText] = useState('');
  const [mode, setMode] = useState<'rule' | 'llm_polished'>('rule');
  const [stats, setStats] = useState<WeeklySummaryStats>(EMPTY_STATS);
  const [sourceTasks, setSourceTasks] = useState<TaskDto[]>([]);
  const [archives, setArchives] = useState<WeeklySummaryArchiveDto[]>([]);

  const [draftLoading, setDraftLoading] = useState(false);
  const [polishLoading, setPolishLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [notice, setNotice] = useState<{ type: 'success' | 'warn' | 'error'; text: string } | null>(null);
  const [copiedLabel, setCopiedLabel] = useState(false);

  const loadArchives = useCallback(async () => {
    try {
      const res = await apiFetch<{ items: WeeklySummaryArchiveDto[] }>('/summaries');
      setArchives(res.items);
    } catch {
      // keep existing archives
    }
  }, []);

  const generateDraft = useCallback(async (start?: string, end?: string) => {
    setDraftLoading(true);
    setNotice(null);
    try {
      const body = start && end ? { periodStart: start, periodEnd: end } : {};
      const res = await apiFetch<WeeklySummaryDraftResponse>('/summaries/draft', {
        method: 'POST',
        body: JSON.stringify(body),
      });
      setPeriodStart(res.periodStart);
      setPeriodEnd(res.periodEnd);
      setTitle(res.title);
      setRuleDraftText(res.ruleDraftText);
      setEditorText(res.ruleDraftText);
      setMode('rule');
      setStats(res.stats);
      setSourceTasks(res.sourceTasks);
      return res;
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof ApiError ? err.message : '生成规则初稿失败',
      });
      return null;
    } finally {
      setDraftLoading(false);
    }
  }, []);

  const handlePolish = useCallback(
    async (draftOverride?: WeeklySummaryDraftResponse) => {
      const draftText = draftOverride?.ruleDraftText ?? (ruleDraftText || editorText);
      const targetStart = draftOverride?.periodStart ?? periodStart;
      const targetEnd = draftOverride?.periodEnd ?? periodEnd;
      const targetStats = draftOverride?.stats ?? stats;
      if (!draftText || !targetStart || !targetEnd) return;

      setPolishLoading(true);
      setNotice(null);
      try {
        const res = await apiFetch<{ polishedText: string; mode: 'llm_polished' }>(
          '/summaries/polish',
          {
            method: 'POST',
            body: JSON.stringify({
              periodStart: targetStart,
              periodEnd: targetEnd,
              ruleDraftText: draftText,
              stats: targetStats,
            }),
          },
        );
        setEditorText(res.polishedText);
        setMode('llm_polished');
        setNotice({ type: 'success', text: 'AI 润色完成，统计数字保持不变。如需对比可点击「还原初稿」。' });
      } catch (err) {
        const msg =
          err instanceof ApiError
            ? err.message
            : 'AI 服务暂时不可用，已保留当前规则初稿';
        setNotice({ type: 'warn', text: msg });
      } finally {
        setPolishLoading(false);
      }
    },
    [ruleDraftText, editorText, periodStart, periodEnd, stats],
  );

  useEffect(() => {
    void loadArchives();
  }, [loadArchives, refreshKey]);

  useEffect(() => {
    const action = searchParams.get('action');
    void (async () => {
      const draft = await generateDraft();
      if (action === 'polish' && draft) {
        setSearchParams({}, { replace: true });
        await handlePolish(draft);
      } else if (action) {
        setSearchParams({}, { replace: true });
      }
    })();
    // Only run on initial mount or explicit action param
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleShiftWeek = (deltaDays: number) => {
    if (!periodStart || !periodEnd) return;
    void generateDraft(shiftDate(periodStart, deltaDays), shiftDate(periodEnd, deltaDays));
  };

  const handleRevert = () => {
    if (!ruleDraftText) return;
    setEditorText(ruleDraftText);
    setMode('rule');
    setNotice({ type: 'success', text: '已还原为确定性规则初稿' });
  };

  const handleSaveArchive = async () => {
    if (!editorText.trim() || !title.trim()) {
      setNotice({ type: 'error', text: '请先生成初稿或填写周报标题与正文' });
      return;
    }
    setSaving(true);
    try {
      await apiFetch('/summaries', {
        method: 'POST',
        body: JSON.stringify({
          periodStart,
          periodEnd,
          title,
          ruleDraftText,
          finalText: editorText,
          mode,
          stats,
          sourceTaskIds: sourceTasks.map((t) => t.id),
        }),
      });
      setNotice({ type: 'success', text: '已保存到历史周报归档' });
      await loadArchives();
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof ApiError ? err.message : '归档失败' });
    } finally {
      setSaving(false);
    }
  };

  const handleCopy = async () => {
    if (!editorText) return;
    try {
      await navigator.clipboard.writeText(`${title}\n\n${editorText}`);
      setCopiedLabel(true);
      window.setTimeout(() => setCopiedLabel(false), 2000);
    } catch {
      setNotice({ type: 'error', text: '复制失败，请手动选中文本复制' });
    }
  };

  const handleExportMd = () => {
    if (!editorText) return;
    const md = `# ${title}\n\n> 统计周期：${periodStart} 至 ${periodEnd}  \n> 模式：${mode === 'llm_polished' ? 'AI 润色成文' : '规则初稿'}  \n> 来源台账：${stats.totalSourceCount} 条\n\n${editorText}\n`;
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${title || '周工作小结'}.md`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleLoadArchive = (item: WeeklySummaryArchiveDto) => {
    setPeriodStart(item.periodStart);
    setPeriodEnd(item.periodEnd);
    setTitle(item.title);
    setRuleDraftText(item.ruleDraftText);
    setEditorText(item.finalText);
    setMode(item.mode);
    setStats(item.stats);
    setNotice({ type: 'success', text: `已载入归档：「${item.title}」` });
  };

  const handleDeleteArchive = async (item: WeeklySummaryArchiveDto) => {
    if (!window.confirm(`确认删除归档「${item.title}」吗？`)) return;
    try {
      await apiFetch(`/summaries/${item.id}`, { method: 'DELETE' });
      await loadArchives();
      setNotice({ type: 'success', text: '已删除归档记录' });
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof ApiError ? err.message : '删除失败' });
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-[#111D2E] flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-[#C89B3C]" />
            AI 本周工作小结
          </h1>
          <p className="text-xs text-[#7B8AA0] mt-0.5">
            第一步基于真实台账生成确定性规则初稿（100% 事实准确），第二步可选大模型一键润色措辞
          </p>
        </div>

        {/* Week Switcher & Custom Range */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center rounded-lg border border-[#DCE4EE] bg-white overflow-hidden">
            <button
              type="button"
              onClick={() => handleShiftWeek(-7)}
              className="h-8 px-2 text-[#4B5B73] hover:bg-[#F4F6FA] cursor-pointer"
              title="上一周"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => void generateDraft()}
              className="h-8 px-2.5 text-xs font-bold text-[#0F2D59] hover:bg-[#F4F6FA] border-x border-[#DCE4EE] cursor-pointer"
            >
              本周
            </button>
            <button
              type="button"
              onClick={() => handleShiftWeek(7)}
              className="h-8 px-2 text-[#4B5B73] hover:bg-[#F4F6FA] cursor-pointer"
              title="下一周"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
          <div className="flex items-center gap-1.5 text-xs">
            <input
              type="date"
              value={periodStart}
              onChange={(e) => setPeriodStart(e.target.value)}
              className="h-8 px-2 rounded-lg border border-[#DCE4EE] bg-white tabular-nums"
            />
            <span className="text-[#7B8AA0]">至</span>
            <input
              type="date"
              value={periodEnd}
              onChange={(e) => setPeriodEnd(e.target.value)}
              className="h-8 px-2 rounded-lg border border-[#DCE4EE] bg-white tabular-nums"
            />
          </div>
        </div>
      </div>

      {/* Main Split Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left: Generator & Editor */}
        <section className="lg:col-span-8 bg-white border border-[#DCE4EE] rounded-xl overflow-hidden flex flex-col">
          <div className="h-[3px] bg-[#164687]" />
          <div className="p-4 md:p-5 space-y-4">
            {/* Count Verification Strip */}
            <div className="rounded-lg bg-[#EDF2F8] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 tabular-nums text-[#0F2D59]">
                <span>常规完成 <strong>{stats.routineDone}</strong></span>
                <span>临时完成 <strong>{stats.adhocDone}</strong></span>
                <span>督办办结 <strong>{stats.supervisionDone}</strong></span>
                <span>督办在办 <strong>{stats.supervisionActive}</strong></span>
                <span className={stats.delayedOrOverdueCount > 0 ? 'text-[#C9353F]' : ''}>
                  滞后/逾期 <strong>{stats.delayedOrOverdueCount}</strong>
                </span>
              </div>
              <button
                type="button"
                onClick={() => setDrawerOpen(true)}
                className="font-bold text-[#164687] hover:underline shrink-0 cursor-pointer"
              >
                查看来源台账 ({stats.totalSourceCount}条) &gt;
              </button>
            </div>

            {/* 6-Button Toolbar */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={draftLoading}
                onClick={() => void generateDraft(periodStart || undefined, periodEnd || undefined)}
                className="h-9 px-3 rounded-lg bg-[#164687] hover:bg-[#0F2D59] disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${draftLoading ? 'animate-spin' : ''}`} />
                生成规则初稿
              </button>

              <button
                type="button"
                disabled={polishLoading || !editorText}
                onClick={() => void handlePolish()}
                className="h-9 px-3 rounded-lg bg-[#FBF5E6] hover:bg-[#F5E9C9] border border-[#C89B3C] disabled:opacity-60 text-[#946B1E] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Sparkles className={`w-3.5 h-3.5 ${polishLoading ? 'animate-pulse' : ''}`} />
                AI 润色成文
              </button>

              <button
                type="button"
                disabled={!ruleDraftText || editorText === ruleDraftText}
                onClick={handleRevert}
                className="h-9 px-3 rounded-lg bg-white hover:bg-[#F4F6FA] border border-[#DCE4EE] disabled:opacity-50 text-[#4B5B73] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                还原初稿
              </button>

              <button
                type="button"
                disabled={saving || !editorText}
                onClick={() => void handleSaveArchive()}
                className="h-9 px-3 rounded-lg bg-[#167A4B] hover:bg-[#12623D] disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Archive className="w-3.5 h-3.5" />
                保存到归档
              </button>

              <button
                type="button"
                disabled={!editorText}
                onClick={() => void handleCopy()}
                className="h-9 px-3 rounded-lg bg-[#EDF2F8] hover:bg-[#E8F0FA] disabled:opacity-50 text-[#0F2D59] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                {copiedLabel ? <Check className="w-3.5 h-3.5 text-[#167A4B]" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedLabel ? '已复制纯文本' : '一键复制'}
              </button>

              <button
                type="button"
                disabled={!editorText}
                onClick={handleExportMd}
                className="h-9 px-3 rounded-lg bg-white hover:bg-[#F4F6FA] border border-[#DCE4EE] disabled:opacity-50 text-[#0F2D59] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                导出 Markdown
              </button>
            </div>

            {polishLoading && (
              <div className="rounded-lg bg-[#ECF3FC] border border-[#C6DCF7] px-3.5 py-2.5 text-xs font-medium text-[#1D5FB8] flex items-center gap-2">
                <Sparkles className="w-4 h-4 animate-pulse shrink-0" />
                AI 正在基于 {stats.totalSourceCount} 条真实台账润色措辞，不改动统计数字...
              </div>
            )}

            {notice && (
              <div
                className={`rounded-lg px-3.5 py-2.5 text-xs font-medium flex items-center gap-2 ${
                  notice.type === 'success'
                    ? 'bg-[#ECF8F2] border border-[#BFE5D2] text-[#167A4B]'
                    : notice.type === 'warn'
                      ? 'bg-[#FEF6E8] border border-[#F0D3A0] text-[#B86E0B]'
                      : 'bg-[#FDF2F3] border border-[#F5C6CA] text-[#C9353F]'
                }`}
              >
                {notice.type === 'warn' ? (
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                ) : notice.type === 'success' ? (
                  <Check className="w-4 h-4 shrink-0" />
                ) : null}
                <span>{notice.text}</span>
              </div>
            )}

            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="flex-1 h-9 px-3 rounded-lg border border-[#DCE4EE] text-sm font-bold text-[#111D2E] focus:outline-none focus:border-[#164687]"
                  placeholder="周报标题"
                />
                <span
                  className={`px-2 py-1 rounded text-[11px] font-bold shrink-0 ${
                    mode === 'llm_polished'
                      ? 'bg-[#FBF5E6] text-[#946B1E] border border-[#C89B3C]'
                      : 'bg-[#EDF2F8] text-[#0F2D59]'
                  }`}
                >
                  {mode === 'llm_polished' ? 'AI 润色成文' : '规则初稿'}
                </span>
              </div>

              <textarea
                rows={16}
                value={editorText}
                onChange={(e) => setEditorText(e.target.value)}
                className="w-full p-4 rounded-xl border border-[#DCE4EE] text-[13px] leading-7 text-[#111D2E] focus:outline-none focus:border-[#164687] resize-y"
                placeholder="点击「生成规则初稿」自动汇总本周工作..."
              />
            </div>
          </div>
        </section>

        {/* Right: Summary Archive */}
        <aside className="lg:col-span-4 bg-white border border-[#DCE4EE] rounded-xl p-4 space-y-3 h-fit">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-[#111D2E] flex items-center gap-1.5">
              <FileText className="w-4 h-4 text-[#164687]" />
              历史周报归档
            </h2>
            <span className="text-[11px] text-[#7B8AA0] tabular-nums">{archives.length} 份</span>
          </div>

          <div className="space-y-2 max-h-[560px] overflow-y-auto pr-1">
            {archives.map((item) => (
              <div
                key={item.id}
                className="rounded-lg border border-[#DCE4EE] hover:border-[#164687]/40 p-3 space-y-1.5 transition-colors"
              >
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => handleLoadArchive(item)}
                    className="text-left text-xs font-bold text-[#111D2E] hover:text-[#164687] cursor-pointer line-clamp-2"
                  >
                    {item.title}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeleteArchive(item)}
                    className="p-1 rounded text-[#7B8AA0] hover:text-[#C9353F] hover:bg-[#FDF2F3] shrink-0 cursor-pointer"
                    title="删除归档"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="flex items-center justify-between text-[10px] text-[#7B8AA0] tabular-nums">
                  <span>{item.periodStart} ~ {item.periodEnd}</span>
                  <span
                    className={`px-1.5 py-0.5 rounded font-medium ${
                      item.mode === 'llm_polished'
                        ? 'bg-[#FBF5E6] text-[#946B1E]'
                        : 'bg-[#EDF2F8] text-[#0F2D59]'
                    }`}
                  >
                    {item.mode === 'llm_polished' ? 'AI润色' : '规则稿'}
                  </span>
                </div>
                <div className="text-[10px] text-[#7B8AA0]">
                  归档人：{item.createdByName} · 来源 {item.stats.totalSourceCount} 条
                </div>
              </div>
            ))}
            {archives.length === 0 && (
              <div className="py-10 text-center text-xs text-[#7B8AA0]">
                暂无历史周报归档，生成后点击「保存到归档」即可留存。
              </div>
            )}
          </div>
        </aside>
      </div>

      {/* Source Tasks Verification Drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 bg-black/35 flex justify-end">
          <div className="w-full max-w-lg bg-white h-full shadow-2xl flex flex-col">
            <div className="px-5 py-4 bg-[#0F2D59] text-white flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold">来源台账核验明细</h3>
                <p className="text-[11px] text-[#C2D4E8] tabular-nums">
                  {periodStart} 至 {periodEnd} · 共 {sourceTasks.length} 条真实记录
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="p-1.5 rounded hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-2">
              {sourceTasks.map((t) => (
                <div
                  key={t.id}
                  className="rounded-lg border border-[#DCE4EE] p-3 space-y-1 text-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-bold text-[#111D2E]">{t.title}</span>
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] font-bold shrink-0 ${
                        t.status === 'completed'
                          ? 'bg-[#ECF8F2] text-[#167A4B]'
                          : t.isOverdue
                            ? 'bg-[#FDF2F3] text-[#C9353F]'
                            : 'bg-[#ECF3FC] text-[#1D5FB8]'
                      }`}
                    >
                      {t.isOverdue ? `已逾期${t.overdueDays}天` : TASK_STATUS_LABEL[t.status]}
                    </span>
                  </div>
                  <div className="text-[11px] text-[#4B5B73] tabular-nums">
                    {TASK_TYPE_LABEL[t.taskType]} · {t.assigneeName} · 时限 {t.dueDate ?? '未设定'}
                  </div>
                  {t.issueNote && (
                    <div className="text-[11px] text-[#B86E0B]">存在问题：{t.issueNote}</div>
                  )}
                </div>
              ))}
              {sourceTasks.length === 0 && (
                <div className="py-10 text-center text-xs text-[#7B8AA0]">
                  所选周期内无匹配台账记录
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
