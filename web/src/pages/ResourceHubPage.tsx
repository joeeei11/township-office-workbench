import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import {
  BookOpen,
  Users,
  Phone,
  ClipboardCheck,
  FileText,
  Search,
  Plus,
  Copy,
  Check,
  Download,
  ExternalLink,
  Trash2,
  Pencil,
  Upload,
  X,
} from 'lucide-react';
import type {
  ResourceCategoryDto,
  ResourceEntryDto,
  ResourcePayloadType,
  UserOption,
} from '../../../shared/types';
import { apiFetch, ApiError, getStoredToken } from '../lib/api';
import { useAuth } from '../context/AuthContext';

const CATEGORY_ICON: Record<string, typeof BookOpen> = {
  handbook: BookOpen,
  division: Users,
  contacts: Phone,
  attendance: ClipboardCheck,
  templates: FileText,
};

const PAYLOAD_BADGE: Record<ResourcePayloadType, { label: string; cls: string }> = {
  link: { label: '在线链接', cls: 'bg-[#ECF3FC] text-[#1D5FB8]' },
  content: { label: '在线文本', cls: 'bg-[#FBF5E6] text-[#946B1E]' },
  file: { label: '附件文件', cls: 'bg-[#ECF8F2] text-[#167A4B]' },
};

function formatFileSize(bytes: number | null): string {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function ResourceHubPage({ refreshKey }: { refreshKey: number }) {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [searchParams, setSearchParams] = useSearchParams();
  const selectedSlug = searchParams.get('category') ?? 'contacts';

  const [categories, setCategories] = useState<ResourceCategoryDto[]>([]);
  const [entries, setEntries] = useState<ResourceEntryDto[]>([]);
  const [contacts, setContacts] = useState<UserOption[]>([]);
  const [query, setQuery] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [localRefresh, setLocalRefresh] = useState(0);

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ResourceEntryDto | null>(null);
  const [payloadType, setPayloadType] = useState<ResourcePayloadType>('content');
  const [formCategoryId, setFormCategoryId] = useState<number>(0);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [url, setUrl] = useState('');
  const [contentText, setContentText] = useState('');
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 2500);
  };

  const load = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (selectedSlug) params.set('categorySlug', selectedSlug);
      if (query.trim()) params.set('q', query.trim());

      const [catRes, entryRes, dirRes] = await Promise.all([
        apiFetch<{ items: ResourceCategoryDto[] }>('/resources/categories'),
        apiFetch<{ items: ResourceEntryDto[] }>(`/resources?${params.toString()}`),
        apiFetch<{ items: UserOption[] }>('/users/directory'),
      ]);
      setCategories(catRes.items);
      setEntries(entryRes.items);
      setContacts(dirRes.items);
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '加载资料专区失败');
    }
  }, [selectedSlug, query]);

  useEffect(() => {
    void load();
  }, [load, refreshKey, localRefresh]);

  const activeCategory = useMemo(
    () => categories.find((c) => c.slug === selectedSlug) ?? categories[0] ?? null,
    [categories, selectedSlug],
  );

  const filteredContacts = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return contacts;
    return contacts.filter((c) =>
      [c.displayName, c.title, c.officePhone, c.mobilePhone, c.abPartner]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q)),
    );
  }, [contacts, query]);

  const handleSelectCategory = (slug: string) => {
    setSearchParams({ category: slug });
  };

  const handleCopy = async (text: string, label: string) => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      showToast(`已复制${label}：${text}`);
    } catch {
      showToast('复制失败，请手动选中复制');
    }
  };

  const handleDownload = async (entry: ResourceEntryDto) => {
    const token = getStoredToken();
    try {
      const res = await fetch(`/api/v1/resources/${entry.id}/download`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { message?: string } | null;
        throw new Error(body?.message ?? '下载失败');
      }
      const blob = await res.blob();
      const dlUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = dlUrl;
      a.download = entry.originalName || entry.title;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(dlUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : '附件下载失败');
    }
  };

  const openCreateModal = () => {
    setEditing(null);
    setPayloadType('content');
    setFormCategoryId(activeCategory?.id ?? categories[0]?.id ?? 0);
    setTitle('');
    setDescription('');
    setUrl('');
    setContentText('');
    setUploadFile(null);
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (entry: ResourceEntryDto) => {
    setEditing(entry);
    setPayloadType(entry.payloadType);
    setFormCategoryId(entry.categoryId);
    setTitle(entry.title);
    setDescription(entry.description);
    setUrl(entry.url);
    setContentText(entry.contentText);
    setUploadFile(null);
    setFormError(null);
    setModalOpen(true);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setSubmitting(true);
    try {
      if (editing) {
        await apiFetch(`/resources/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            categoryId: formCategoryId,
            title,
            description,
            url: editing.payloadType === 'link' ? url : undefined,
            contentText: editing.payloadType === 'content' ? contentText : undefined,
          }),
        });
        showToast('资料已更新');
      } else if (payloadType === 'file') {
        if (!uploadFile) {
          setFormError('请选择要上传的文件');
          setSubmitting(false);
          return;
        }
        const fd = new FormData();
        fd.append('file', uploadFile);
        fd.append('categoryId', String(formCategoryId));
        if (title.trim()) fd.append('title', title.trim());
        if (description.trim()) fd.append('description', description.trim());
        await apiFetch('/resources/upload', { method: 'POST', body: fd });
        showToast('附件上传成功');
      } else {
        await apiFetch('/resources', {
          method: 'POST',
          body: JSON.stringify({
            categoryId: formCategoryId,
            payloadType,
            title,
            description,
            url: payloadType === 'link' ? url : '',
            contentText: payloadType === 'content' ? contentText : '',
          }),
        });
        showToast('资料已添加');
      }
      setModalOpen(false);
      setLocalRefresh((n) => n + 1);
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : '保存失败');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (entry: ResourceEntryDto) => {
    if (!window.confirm(`确认删除「${entry.title}」吗？`)) return;
    try {
      await apiFetch(`/resources/${entry.id}`, { method: 'DELETE' });
      showToast('已删除资料');
      setLocalRefresh((n) => n + 1);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '删除失败');
    }
  };

  return (
    <div className="space-y-4 max-w-full overflow-x-hidden">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-[#111D2E]">办公室资料速查专区</h1>
          <p className="text-xs text-[#7B8AA0] mt-0.5">
            支持在线链接、结构化内容与附件文件（PDF / Office / 图片，上限 20 MB）
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="relative flex-1 sm:w-64">
            <Search className="w-4 h-4 text-[#7B8AA0] absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索标题、内容或联系人..."
              className="w-full h-9 pl-8 pr-3 rounded-lg bg-white border border-[#DCE4EE] text-xs text-[#111D2E] focus:outline-none focus:border-[#164687]"
            />
          </div>
          {isAdmin && (
            <button
              type="button"
              onClick={openCreateModal}
              className="h-9 px-3 rounded-lg bg-[#164687] hover:bg-[#0F2D59] text-white text-xs font-bold inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              新增资料
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-lg bg-[#FDF2F3] border border-[#F5C6CA] px-3 py-2 text-xs text-[#C9353F]">
          {error}
        </div>
      )}

      {toast && (
        <div className="fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-lg bg-[#0F2D59] text-white text-xs font-medium shadow-lg inline-flex items-center gap-1.5">
          <Check className="w-3.5 h-3.5 text-[#4AD37E]" />
          {toast}
        </div>
      )}

      {/* 5 Category Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 md:gap-3">
        {categories.map((cat) => {
          const Icon = CATEGORY_ICON[cat.slug] ?? FileText;
          const active = cat.slug === selectedSlug;
          return (
            <button
              key={cat.id}
              type="button"
              onClick={() => handleSelectCategory(cat.slug)}
              className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                active
                  ? 'bg-[#E8F0FA] border-[#164687] shadow-sm'
                  : 'bg-white border-[#DCE4EE] hover:border-[#164687]/40'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`w-8 h-8 rounded-lg flex items-center justify-center ${
                    active ? 'bg-[#164687] text-white' : 'bg-[#EDF2F8] text-[#0F2D59]'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                </span>
                <span className="text-[11px] font-bold text-[#4B5B73] tabular-nums">
                  {cat.entryCount} 条
                </span>
              </div>
              <div className={`text-[13px] font-bold mt-2 truncate ${active ? 'text-[#0F2D59]' : 'text-[#111D2E]'}`}>
                {cat.name}
              </div>
              <div className="text-[11px] text-[#7B8AA0] mt-0.5 line-clamp-1">{cat.description}</div>
            </button>
          );
        })}
      </div>

      {/* Contacts Structured Directory (Desktop 6-col table, Mobile tel: cards) */}
      {selectedSlug === 'contacts' && (
        <section className="bg-white border border-[#DCE4EE] rounded-xl p-4 md:p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-[#111D2E]">
              单位内部通讯录 · {filteredContacts.length} 人
            </h2>
            {isAdmin && (
              <Link
                to="/settings"
                className="text-xs font-medium text-[#164687] hover:underline"
              >
                前往系统设置维护人员 &gt;
              </Link>
            )}
          </div>

          {/* Desktop 6-column table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#EDF2F8] text-xs font-bold text-[#4B5B73]">
                  <th className="py-2.5 px-3 w-28">姓名</th>
                  <th className="py-2.5 px-3">职务与分工</th>
                  <th className="py-2.5 px-3 w-36">办公座机</th>
                  <th className="py-2.5 px-3 w-36">手机号码</th>
                  <th className="py-2.5 px-3 w-28">AB岗协作</th>
                  <th className="py-2.5 px-3 w-36 text-right">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DCE4EE] text-xs">
                {filteredContacts.map((c) => (
                  <tr key={c.id} className="hover:bg-[#F4F6FA]">
                    <td className="py-2.5 px-3 font-bold text-[#111D2E]">{c.displayName}</td>
                    <td className="py-2.5 px-3 text-[#4B5B73]">{c.title || '科员'}</td>
                    <td className="py-2.5 px-3 tabular-nums text-[#111D2E]">{c.officePhone || '-'}</td>
                    <td className="py-2.5 px-3 tabular-nums text-[#111D2E] font-medium">
                      {c.mobilePhone || '-'}
                    </td>
                    <td className="py-2.5 px-3 text-[#4B5B73]">{c.abPartner || '-'}</td>
                    <td className="py-2.5 px-3 text-right space-x-2 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => void handleCopy(c.mobilePhone || c.officePhone || '', '号码')}
                        className="text-[#164687] hover:underline font-medium cursor-pointer"
                      >
                        复制号码
                      </button>
                      {isAdmin && (
                        <>
                          <span className="text-[#DCE4EE]">·</span>
                          <Link to="/settings" className="text-[#4B5B73] hover:text-[#0F2D59]">
                            编辑
                          </Link>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
                {filteredContacts.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-[#7B8AA0]">
                      未找到匹配的联系人
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {/* Mobile touch-friendly dial cards */}
          <div className="md:hidden space-y-2.5">
            {filteredContacts.map((c) => (
              <div
                key={c.id}
                className="rounded-xl border border-[#DCE4EE] bg-[#F8FAFC] p-3 space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-[#111D2E]">{c.displayName}</div>
                    <div className="text-xs text-[#4B5B73] truncate">{c.title || '科员'}</div>
                  </div>
                  {c.abPartner && (
                    <span className="px-2 py-0.5 rounded bg-[#EDF2F8] text-[#0F2D59] text-[10px] font-medium shrink-0">
                      AB岗：{c.abPartner}
                    </span>
                  )}
                </div>
                <div className="text-xs text-[#4B5B73] space-y-0.5 tabular-nums">
                  {c.officePhone && <div>座机：{c.officePhone}</div>}
                  {c.mobilePhone && <div>手机：{c.mobilePhone}</div>}
                </div>
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <a
                    href={c.mobilePhone ? `tel:${c.mobilePhone.replace(/[^+\d]/g, '')}` : '#'}
                    className="h-9 rounded-lg bg-[#164687] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5"
                  >
                    <Phone className="w-3.5 h-3.5" />
                    一键拨号
                  </a>
                  <button
                    type="button"
                    onClick={() => void handleCopy(c.mobilePhone || c.officePhone || '', '号码')}
                    className="h-9 rounded-lg bg-white border border-[#DCE4EE] text-[#0F2D59] text-xs font-bold inline-flex items-center justify-center gap-1.5"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    复制号码
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Entries List */}
      <section className="space-y-3">
        {entries.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {entries.map((entry) => {
              const badge = PAYLOAD_BADGE[entry.payloadType];
              return (
                <article
                  key={entry.id}
                  className="bg-white border border-[#DCE4EE] rounded-xl p-4 flex flex-col justify-between gap-3"
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-sm font-bold text-[#111D2E]">{entry.title}</h3>
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold shrink-0 ${badge.cls}`}>
                        {badge.label}
                      </span>
                    </div>
                    {entry.description && (
                      <p className="text-xs text-[#7B8AA0]">{entry.description}</p>
                    )}
                    {entry.payloadType === 'content' && entry.contentText && (
                      <pre className="whitespace-pre-wrap break-words rounded-lg bg-[#F4F6FA] border border-[#DCE4EE] p-3 text-xs text-[#111D2E] font-sans leading-relaxed max-h-48 overflow-y-auto">
                        {entry.contentText}
                      </pre>
                    )}
                    {entry.payloadType === 'link' && entry.url && (
                      <div className="text-xs text-[#1D5FB8] truncate">{entry.url}</div>
                    )}
                    {entry.payloadType === 'file' && (
                      <div className="text-xs text-[#4B5B73] tabular-nums">
                        {entry.originalName}
                        {entry.sizeBytes ? ` · ${formatFileSize(entry.sizeBytes)}` : ''}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#EDF2F8]">
                    <div className="flex items-center gap-2">
                      {entry.payloadType === 'link' && (
                        <a
                          href={entry.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="h-8 px-3 rounded-md bg-[#164687] hover:bg-[#0F2D59] text-white text-xs font-bold inline-flex items-center gap-1"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          打开链接
                        </a>
                      )}
                      {entry.payloadType === 'content' && (
                        <button
                          type="button"
                          onClick={() => void handleCopy(entry.contentText, '文本')}
                          className="h-8 px-3 rounded-md bg-[#EDF2F8] hover:bg-[#E8F0FA] text-[#0F2D59] text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Copy className="w-3.5 h-3.5" />
                          复制正文
                        </button>
                      )}
                      {entry.payloadType === 'file' && (
                        <button
                          type="button"
                          onClick={() => void handleDownload(entry)}
                          className="h-8 px-3 rounded-md bg-[#167A4B] hover:bg-[#12623D] text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          下载附件
                        </button>
                      )}
                    </div>

                    {isAdmin && (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEditModal(entry)}
                          className="p-1.5 rounded-md text-[#4B5B73] hover:bg-[#F4F6FA] cursor-pointer"
                          title="编辑"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDelete(entry)}
                          className="p-1.5 rounded-md text-[#C9353F] hover:bg-[#FDF2F3] cursor-pointer"
                          title="删除"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}

        {selectedSlug !== 'contacts' && entries.length === 0 && (
          <div className="bg-white border border-[#DCE4EE] rounded-xl p-10 text-center text-xs text-[#7B8AA0]">
            当前分类暂无匹配资料
          </div>
        )}
      </section>

      {/* Create / Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-[#DCE4EE] w-full max-w-lg shadow-xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3.5 bg-[#0F2D59] text-white">
              <h3 className="text-sm font-bold">{editing ? '编辑资料' : '新增资料'}</h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1 rounded hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSubmit(e)} className="p-5 space-y-3.5">
              {formError && (
                <div className="rounded-lg bg-[#FDF2F3] border border-[#F5C6CA] px-3 py-2 text-xs text-[#C9353F]">
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-xs font-bold text-[#4B5B73]">所属分类</span>
                  <select
                    value={formCategoryId}
                    onChange={(e) => setFormCategoryId(Number(e.target.value))}
                    className="w-full h-9 px-2.5 rounded-lg border border-[#DCE4EE] text-xs"
                  >
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </label>

                {!editing && (
                  <label className="block space-y-1">
                    <span className="text-xs font-bold text-[#4B5B73]">资料类型</span>
                    <select
                      value={payloadType}
                      onChange={(e) => setPayloadType(e.target.value as ResourcePayloadType)}
                      className="w-full h-9 px-2.5 rounded-lg border border-[#DCE4EE] text-xs"
                    >
                      <option value="content">在线文本 / 说明</option>
                      <option value="link">外部在线链接</option>
                      <option value="file">上传附件文件</option>
                    </select>
                  </label>
                )}
              </div>

              <label className="block space-y-1">
                <span className="text-xs font-bold text-[#4B5B73]">
                  标题 {payloadType === 'file' && !editing ? '（留空默认文件名）' : ''}
                </span>
                <input
                  type="text"
                  required={payloadType !== 'file' || Boolean(editing)}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-[#DCE4EE] text-xs"
                  placeholder="请输入资料标题"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-bold text-[#4B5B73]">简要说明</span>
                <input
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-[#DCE4EE] text-xs"
                  placeholder="可选，用于快速检索与识别"
                />
              </label>

              {payloadType === 'link' && (
                <label className="block space-y-1">
                  <span className="text-xs font-bold text-[#4B5B73]">链接地址 (http/https)</span>
                  <input
                    type="url"
                    required
                    value={url}
                    onChange={(e) => setUrl(e.target.value)}
                    className="w-full h-9 px-3 rounded-lg border border-[#DCE4EE] text-xs"
                    placeholder="https://docs.qq.com/..."
                  />
                </label>
              )}

              {payloadType === 'content' && (
                <label className="block space-y-1">
                  <span className="text-xs font-bold text-[#4B5B73]">正文内容</span>
                  <textarea
                    rows={6}
                    value={contentText}
                    onChange={(e) => setContentText(e.target.value)}
                    className="w-full p-3 rounded-lg border border-[#DCE4EE] text-xs leading-relaxed"
                    placeholder="输入规范、分工表或公文模板内容..."
                  />
                </label>
              )}

              {payloadType === 'file' && !editing && (
                <label className="block space-y-1">
                  <span className="text-xs font-bold text-[#4B5B73]">
                    选择文件（PDF/DOC/DOCX/XLS/XLSX/PNG/JPG，≤20MB）
                  </span>
                  <div className="flex items-center gap-2 rounded-lg border border-dashed border-[#164687]/40 bg-[#F4F6FA] p-3">
                    <Upload className="w-4 h-4 text-[#164687] shrink-0" />
                    <input
                      type="file"
                      accept=".pdf,.doc,.docx,.xls,.xlsx,.png,.jpg,.jpeg"
                      onChange={(e) => setUploadFile(e.target.files?.[0] ?? null)}
                      className="text-xs w-full"
                    />
                  </div>
                </label>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="h-9 px-4 rounded-lg border border-[#DCE4EE] text-xs font-medium text-[#4B5B73] cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="h-9 px-4 rounded-lg bg-[#164687] hover:bg-[#0F2D59] disabled:opacity-60 text-white text-xs font-bold cursor-pointer"
                >
                  {submitting ? '保存中...' : editing ? '保存修改' : '确认提交'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
