import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Users,
  Repeat,
  Building2,
  Sparkles,
  Plus,
  Pencil,
  KeyRound,
  Trash2,
  Check,
  AlertTriangle,
  X,
  Wifi,
} from 'lucide-react';
import type {
  AdminSettingsDto,
  PublicUser,
  RecurrenceFrequency,
  RecurrenceTemplateDto,
  UserRole,
} from '../../../shared/types';
import { apiFetch, ApiError } from '../lib/api';
import { useAuth } from '../context/AuthContext';

const FREQ_LABEL: Record<RecurrenceFrequency, string> = {
  daily: '每日',
  weekly: '每周',
  monthly: '每月',
};

const WEEKDAY_LABEL = ['-', '周一', '周二', '周三', '周四', '周五', '周六', '周日'];

export function AdminSettingsPage() {
  const { refreshOrgName } = useAuth();

  const [users, setUsers] = useState<PublicUser[]>([]);
  const [templates, setTemplates] = useState<RecurrenceTemplateDto[]>([]);
  const [settings, setSettings] = useState<AdminSettingsDto | null>(null);

  const [orgName, setOrgName] = useState('');
  const [llmBaseUrl, setLlmBaseUrl] = useState('');
  const [llmModel, setLlmModel] = useState('');
  const [llmApiKeyInput, setLlmApiKeyInput] = useState('');
  const [testingLlm, setTestingLlm] = useState(false);
  const [llmTestResult, setLlmTestResult] = useState<{ ok: boolean; message: string } | null>(null);

  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // User modal
  const [userModalOpen, setUserModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<PublicUser | null>(null);
  const [uUsername, setUUsername] = useState('');
  const [uPassword, setUPassword] = useState('');
  const [uDisplayName, setUDisplayName] = useState('');
  const [uRole, setURole] = useState<UserRole>('staff');
  const [uTitle, setUTitle] = useState('');
  const [uOfficePhone, setUOfficePhone] = useState('');
  const [uMobilePhone, setUMobilePhone] = useState('');
  const [uAbPartner, setUAbPartner] = useState('');
  const [uActive, setUActive] = useState(true);

  // Reset password modal
  const [pwdTarget, setPwdTarget] = useState<PublicUser | null>(null);
  const [newPassword, setNewPassword] = useState('');

  // Template modal
  const [tplModalOpen, setTplModalOpen] = useState(false);
  const [editingTpl, setEditingTpl] = useState<RecurrenceTemplateDto | null>(null);
  const [tTitle, setTTitle] = useState('');
  const [tFrequency, setTFrequency] = useState<RecurrenceFrequency>('weekly');
  const [tScheduleDay, setTScheduleDay] = useState(1);
  const [tAssigneeId, setTAssigneeId] = useState<number | ''>('');
  const [tEnabled, setTEnabled] = useState(true);

  const showToast = (text: string, type: 'ok' | 'err' = 'ok') => {
    setToast({ text, type });
    window.setTimeout(() => setToast((cur) => (cur?.text === text ? null : cur)), 3000);
  };

  const loadAll = useCallback(async () => {
    try {
      const [uRes, tRes, sRes] = await Promise.all([
        apiFetch<{ items: PublicUser[] }>('/users'),
        apiFetch<{ items: RecurrenceTemplateDto[] }>('/templates'),
        apiFetch<AdminSettingsDto>('/settings'),
      ]);
      setUsers(uRes.items);
      setTemplates(tRes.items);
      setSettings(sRes);
      setOrgName(sRes.orgName);
      setLlmBaseUrl(sRes.llmBaseUrl);
      setLlmModel(sRes.llmModel);
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : '加载设置失败', 'err');
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleSaveOrgName = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<AdminSettingsDto>('/settings', {
        method: 'PATCH',
        body: JSON.stringify({ orgName }),
      });
      setSettings(res);
      await refreshOrgName();
      showToast('单位名称已更新');
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : '保存失败', 'err');
    }
  };

  const handleSaveLlm = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const payload: Record<string, unknown> = {
        llmBaseUrl,
        llmModel,
      };
      if (llmApiKeyInput.trim()) {
        payload.llmApiKey = llmApiKeyInput.trim();
      }
      const res = await apiFetch<AdminSettingsDto>('/settings', {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      setSettings(res);
      setLlmApiKeyInput('');
      showToast('AI 模型配置已保存');
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : '保存失败', 'err');
    }
  };

  const handleClearLlmKey = async () => {
    try {
      const res = await apiFetch<AdminSettingsDto>('/settings', {
        method: 'PATCH',
        body: JSON.stringify({ clearLlmApiKey: true }),
      });
      setSettings(res);
      showToast('已清除已保存的 API Key');
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : '清除失败', 'err');
    }
  };

  const handleTestLlm = async () => {
    setTestingLlm(true);
    setLlmTestResult(null);
    try {
      const res = await apiFetch<{ ok: boolean; latencyMs: number; message: string }>(
        '/settings/llm-test',
        {
          method: 'POST',
          body: JSON.stringify({
            llmBaseUrl,
            llmModel,
            llmApiKey: llmApiKeyInput.trim() || undefined,
          }),
        },
      );
      setLlmTestResult({ ok: res.ok, message: res.message });
    } catch (err) {
      setLlmTestResult({
        ok: false,
        message: err instanceof ApiError ? err.message : '测试请求失败',
      });
    } finally {
      setTestingLlm(false);
    }
  };

  const openCreateUser = () => {
    setEditingUser(null);
    setUUsername('');
    setUPassword('');
    setUDisplayName('');
    setURole('staff');
    setUTitle('');
    setUOfficePhone('');
    setUMobilePhone('');
    setUAbPartner('');
    setUActive(true);
    setUserModalOpen(true);
  };

  const openEditUser = (u: PublicUser) => {
    setEditingUser(u);
    setUUsername(u.username);
    setUPassword('');
    setUDisplayName(u.displayName);
    setURole(u.role);
    setUTitle(u.title);
    setUOfficePhone(u.officePhone);
    setUMobilePhone(u.mobilePhone);
    setUAbPartner(u.abPartner);
    setUActive(u.active);
    setUserModalOpen(true);
  };

  const handleSubmitUser = async (e: FormEvent) => {
    e.preventDefault();
    try {
      if (editingUser) {
        await apiFetch(`/users/${editingUser.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            displayName: uDisplayName,
            role: uRole,
            title: uTitle,
            officePhone: uOfficePhone,
            mobilePhone: uMobilePhone,
            abPartner: uAbPartner,
            active: uActive,
          }),
        });
        showToast('人员信息已更新');
      } else {
        await apiFetch('/users', {
          method: 'POST',
          body: JSON.stringify({
            username: uUsername,
            password: uPassword,
            displayName: uDisplayName,
            role: uRole,
            title: uTitle,
            officePhone: uOfficePhone,
            mobilePhone: uMobilePhone,
            abPartner: uAbPartner,
          }),
        });
        showToast('新账号已创建');
      }
      setUserModalOpen(false);
      await loadAll();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : '操作失败', 'err');
    }
  };

  const handleResetPassword = async (e: FormEvent) => {
    e.preventDefault();
    if (!pwdTarget) return;
    try {
      await apiFetch(`/users/${pwdTarget.id}/reset-password`, {
        method: 'POST',
        body: JSON.stringify({ password: newPassword }),
      });
      setPwdTarget(null);
      setNewPassword('');
      showToast(`已重置「${pwdTarget.displayName}」的登录密码`);
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : '重置失败', 'err');
    }
  };

  const openCreateTpl = () => {
    setEditingTpl(null);
    setTTitle('');
    setTFrequency('weekly');
    setTScheduleDay(1);
    setTAssigneeId('');
    setTEnabled(true);
    setTplModalOpen(true);
  };

  const openEditTpl = (t: RecurrenceTemplateDto) => {
    setEditingTpl(t);
    setTTitle(t.title);
    setTFrequency(t.frequency);
    setTScheduleDay(t.scheduleDay);
    setTAssigneeId(t.defaultAssigneeId ?? '');
    setTEnabled(t.enabled);
    setTplModalOpen(true);
  };

  const handleSubmitTpl = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const payload = {
        title: tTitle,
        frequency: tFrequency,
        scheduleDay: Number(tScheduleDay),
        defaultAssigneeId: tAssigneeId === '' ? null : Number(tAssigneeId),
        enabled: tEnabled,
      };
      if (editingTpl) {
        await apiFetch(`/templates/${editingTpl.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        showToast('周期模板已更新');
      } else {
        await apiFetch('/templates', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        showToast('周期模板已创建');
      }
      setTplModalOpen(false);
      await loadAll();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : '保存失败', 'err');
    }
  };

  const handleDeleteTpl = async (t: RecurrenceTemplateDto) => {
    if (!window.confirm(`确认删除模板「${t.title}」吗？`)) return;
    try {
      await apiFetch(`/templates/${t.id}`, { method: 'DELETE' });
      showToast('模板已删除');
      await loadAll();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : '删除失败', 'err');
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-lg font-bold text-[#111D2E]">系统设置（管理员）</h1>
        <p className="text-xs text-[#7B8AA0] mt-0.5">
          管理办公室人员账号与权限、周期固定任务模板、单位名称与 AI 大模型润色接口
        </p>
      </div>

      {toast && (
        <div
          className={`fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-lg text-white text-xs font-medium shadow-lg inline-flex items-center gap-1.5 ${
            toast.type === 'ok' ? 'bg-[#0F2D59]' : 'bg-[#C9353F]'
          }`}
        >
          {toast.type === 'ok' ? (
            <Check className="w-3.5 h-3.5 text-[#4AD37E]" />
          ) : (
            <AlertTriangle className="w-3.5 h-3.5" />
          )}
          {toast.text}
        </div>
      )}

      {/* 1. Users Table (6 columns) */}
      <section className="bg-white border border-[#DCE4EE] rounded-xl p-4 md:p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-[#111D2E] flex items-center gap-2">
            <Users className="w-4 h-4 text-[#164687]" />
            人员账号与权限管理
          </h2>
          <button
            type="button"
            onClick={openCreateUser}
            className="h-8 px-3 rounded-lg bg-[#164687] hover:bg-[#0F2D59] text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            新增人员
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#EDF2F8] text-xs font-bold text-[#4B5B73]">
                <th className="py-2.5 px-3">姓名</th>
                <th className="py-2.5 px-3">登录账号</th>
                <th className="py-2.5 px-3">角色权限</th>
                <th className="py-2.5 px-3">微信 OpenID 绑定</th>
                <th className="py-2.5 px-3">状态</th>
                <th className="py-2.5 px-3 text-right">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#DCE4EE] text-xs">
              {users.map((u) => (
                <tr key={u.id} className="hover:bg-[#F4F6FA]">
                  <td className="py-2.5 px-3">
                    <div className="font-bold text-[#111D2E]">{u.displayName}</div>
                    <div className="text-[11px] text-[#7B8AA0]">{u.title || '科员'}</div>
                  </td>
                  <td className="py-2.5 px-3 font-mono text-[#4B5B73]">{u.username}</td>
                  <td className="py-2.5 px-3">
                    <span
                      className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                        u.role === 'admin'
                          ? 'bg-[#FBF5E6] text-[#946B1E] border border-[#C89B3C]'
                          : 'bg-[#EDF2F8] text-[#0F2D59]'
                      }`}
                    >
                      {u.role === 'admin' ? '管理员' : '普通科员'}
                    </span>
                  </td>
                  <td className="py-2.5 px-3">
                    {u.wechatOpenidBound ? (
                      <span className="text-[#167A4B] font-medium">已绑定</span>
                    ) : (
                      <span className="text-[#7B8AA0]">未绑定（预留）</span>
                    )}
                  </td>
                  <td className="py-2.5 px-3">
                    <span
                      className={`px-2 py-0.5 rounded text-[11px] font-medium ${
                        u.active ? 'bg-[#ECF8F2] text-[#167A4B]' : 'bg-[#FDF2F3] text-[#C9353F]'
                      }`}
                    >
                      {u.active ? '启用' : '停用'}
                    </span>
                  </td>
                  <td className="py-2.5 px-3 text-right space-x-2 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => openEditUser(u)}
                      className="text-[#164687] hover:underline font-medium inline-flex items-center gap-0.5 cursor-pointer"
                    >
                      <Pencil className="w-3 h-3" />
                      编辑
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPwdTarget(u);
                        setNewPassword('');
                      }}
                      className="text-[#4B5B73] hover:text-[#0F2D59] inline-flex items-center gap-0.5 cursor-pointer"
                    >
                      <KeyRound className="w-3 h-3" />
                      重置密码
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* 2. Recurrence Templates */}
      <section className="bg-white border border-[#DCE4EE] rounded-xl p-4 md:p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-[#111D2E] flex items-center gap-2">
            <Repeat className="w-4 h-4 text-[#164687]" />
            周期固定任务模板管理
          </h2>
          <button
            type="button"
            onClick={openCreateTpl}
            className="h-8 px-3 rounded-lg bg-[#EDF2F8] hover:bg-[#E8F0FA] text-[#0F2D59] text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            新增模板
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#EDF2F8] text-xs font-bold text-[#4B5B73]">
                <th className="py-2 px-3">任务名称</th>
                <th className="py-2 px-3 w-24">周期</th>
                <th className="py-2 px-3 w-28">触发日</th>
                <th className="py-2 px-3 w-28">默认责任人</th>
                <th className="py-2 px-3 w-20">状态</th>
                <th className="py-2 px-3 w-28 text-right">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#DCE4EE] text-xs">
              {templates.map((t) => (
                <tr key={t.id} className="hover:bg-[#F4F6FA]">
                  <td className="py-2.5 px-3 font-medium text-[#111D2E]">{t.title}</td>
                  <td className="py-2.5 px-3 text-[#4B5B73]">{FREQ_LABEL[t.frequency]}</td>
                  <td className="py-2.5 px-3 text-[#4B5B73] tabular-nums">
                    {t.frequency === 'daily'
                      ? '每日'
                      : t.frequency === 'weekly'
                        ? WEEKDAY_LABEL[t.scheduleDay] ?? `周${t.scheduleDay}`
                        : `每月${t.scheduleDay}日`}
                  </td>
                  <td className="py-2.5 px-3 text-[#4B5B73]">{t.defaultAssigneeName}</td>
                  <td className="py-2.5 px-3">
                    <span
                      className={`px-2 py-0.5 rounded text-[11px] font-medium ${
                        t.enabled ? 'bg-[#ECF8F2] text-[#167A4B]' : 'bg-[#EDF2F8] text-[#7B8AA0]'
                      }`}
                    >
                      {t.enabled ? '启用' : '暂停'}
                    </span>
                  </td>
                  <td className="py-2.5 px-3 text-right space-x-2 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => openEditTpl(t)}
                      className="text-[#164687] hover:underline cursor-pointer"
                    >
                      编辑
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteTpl(t)}
                      className="text-[#C9353F] hover:underline inline-flex items-center gap-0.5 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                      删除
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* 3 & 4: Org Name + AI Config */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="bg-white border border-[#DCE4EE] rounded-xl p-4 md:p-5 space-y-3 h-fit">
          <h2 className="text-sm font-bold text-[#111D2E] flex items-center gap-2">
            <Building2 className="w-4 h-4 text-[#164687]" />
            单位基础信息
          </h2>
          <form onSubmit={(e) => void handleSaveOrgName(e)} className="space-y-3">
            <label className="block space-y-1">
              <span className="text-xs font-bold text-[#4B5B73]">
                工作台名称（同步显示在顶部栏与登录页）
              </span>
              <input
                type="text"
                required
                value={orgName}
                onChange={(e) => setOrgName(e.target.value)}
                className="w-full h-9 px-3 rounded-lg border border-[#DCE4EE] text-xs"
              />
            </label>
            <button
              type="submit"
              className="h-9 px-4 rounded-lg bg-[#164687] hover:bg-[#0F2D59] text-white text-xs font-bold cursor-pointer"
            >
              保存单位信息
            </button>
          </form>
        </section>

        <section className="bg-white border border-[#DCE4EE] rounded-xl p-4 md:p-5 space-y-3">
          <h2 className="text-sm font-bold text-[#111D2E] flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[#C89B3C]" />
            AI 大模型润色接口配置（OpenAI 兼容）
          </h2>
          <p className="text-[11px] text-[#7B8AA0] leading-relaxed">
            未配置或网络异常时，系统自动回退为确定性规则初稿，不影响任何日常台账统计与周报生成。API Key 仅保存在服务端，页面永不回显明文。
          </p>
          <form onSubmit={(e) => void handleSaveLlm(e)} className="space-y-3">
            <label className="block space-y-1">
              <span className="text-xs font-bold text-[#4B5B73]">接口 Base URL</span>
              <input
                type="url"
                value={llmBaseUrl}
                onChange={(e) => setLlmBaseUrl(e.target.value)}
                placeholder="https://api.openai.com/v1"
                className="w-full h-9 px-3 rounded-lg border border-[#DCE4EE] text-xs"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-bold text-[#4B5B73]">模型名称 (Model)</span>
              <input
                type="text"
                value={llmModel}
                onChange={(e) => setLlmModel(e.target.value)}
                placeholder="gpt-4o-mini / deepseek-chat / qwen-plus"
                className="w-full h-9 px-3 rounded-lg border border-[#DCE4EE] text-xs"
              />
            </label>
            <label className="block space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-[#4B5B73]">
                  API Key（当前：{settings?.llmApiKeyConfigured ? `已配置 ${settings.llmApiKeyMasked}` : '未配置'}）
                </span>
                {settings?.llmApiKeyConfigured && (
                  <button
                    type="button"
                    onClick={() => void handleClearLlmKey()}
                    className="text-[11px] text-[#C9353F] hover:underline cursor-pointer"
                  >
                    清除 Key
                  </button>
                )}
              </div>
              <input
                type="password"
                value={llmApiKeyInput}
                onChange={(e) => setLlmApiKeyInput(e.target.value)}
                placeholder={settings?.llmApiKeyConfigured ? '留空保持现有 Key 不变' : 'sk-...'}
                className="w-full h-9 px-3 rounded-lg border border-[#DCE4EE] text-xs"
              />
            </label>

            {llmTestResult && (
              <div
                className={`rounded-lg px-3 py-2 text-xs font-medium ${
                  llmTestResult.ok
                    ? 'bg-[#ECF8F2] border border-[#BFE5D2] text-[#167A4B]'
                    : 'bg-[#FEF6E8] border border-[#F0D3A0] text-[#B86E0B]'
                }`}
              >
                {llmTestResult.message}
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              <button
                type="submit"
                className="h-9 px-4 rounded-lg bg-[#164687] hover:bg-[#0F2D59] text-white text-xs font-bold cursor-pointer"
              >
                保存配置
              </button>
              <button
                type="button"
                disabled={testingLlm}
                onClick={() => void handleTestLlm()}
                className="h-9 px-3 rounded-lg bg-[#FBF5E6] hover:bg-[#F5E9C9] border border-[#C89B3C] text-[#946B1E] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Wifi className="w-3.5 h-3.5" />
                {testingLlm ? '测试中...' : '测试连通性'}
              </button>
            </div>
          </form>
        </section>
      </div>

      {/* User Create/Edit Modal */}
      {userModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-[#DCE4EE] w-full max-w-md shadow-xl overflow-hidden">
            <div className="px-5 py-3.5 bg-[#0F2D59] text-white flex items-center justify-between">
              <h3 className="text-sm font-bold">{editingUser ? '编辑人员账号' : '新增人员账号'}</h3>
              <button type="button" onClick={() => setUserModalOpen(false)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={(e) => void handleSubmitUser(e)} className="p-5 space-y-3 text-xs">
              {!editingUser && (
                <div className="grid grid-cols-2 gap-3">
                  <label className="block space-y-1">
                    <span className="font-bold text-[#4B5B73]">登录账号</span>
                    <input
                      required
                      value={uUsername}
                      onChange={(e) => setUUsername(e.target.value)}
                      className="w-full h-9 px-2.5 rounded-lg border border-[#DCE4EE]"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="font-bold text-[#4B5B73]">初始密码</span>
                    <input
                      required
                      type="password"
                      minLength={6}
                      value={uPassword}
                      onChange={(e) => setUPassword(e.target.value)}
                      className="w-full h-9 px-2.5 rounded-lg border border-[#DCE4EE]"
                    />
                  </label>
                </div>
              )}
              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="font-bold text-[#4B5B73]">姓名</span>
                  <input
                    required
                    value={uDisplayName}
                    onChange={(e) => setUDisplayName(e.target.value)}
                    className="w-full h-9 px-2.5 rounded-lg border border-[#DCE4EE]"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="font-bold text-[#4B5B73]">角色权限</span>
                  <select
                    value={uRole}
                    onChange={(e) => setURole(e.target.value as UserRole)}
                    className="w-full h-9 px-2.5 rounded-lg border border-[#DCE4EE]"
                  >
                    <option value="staff">普通科员</option>
                    <option value="admin">管理员</option>
                  </select>
                </label>
              </div>
              <label className="block space-y-1">
                <span className="font-bold text-[#4B5B73]">职务与分工</span>
                <input
                  value={uTitle}
                  onChange={(e) => setUTitle(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-lg border border-[#DCE4EE]"
                />
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="font-bold text-[#4B5B73]">办公座机</span>
                  <input
                    value={uOfficePhone}
                    onChange={(e) => setUOfficePhone(e.target.value)}
                    className="w-full h-9 px-2.5 rounded-lg border border-[#DCE4EE]"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="font-bold text-[#4B5B73]">手机号码</span>
                  <input
                    value={uMobilePhone}
                    onChange={(e) => setUMobilePhone(e.target.value)}
                    className="w-full h-9 px-2.5 rounded-lg border border-[#DCE4EE]"
                  />
                </label>
              </div>
              <label className="block space-y-1">
                <span className="font-bold text-[#4B5B73]">AB岗协作对象</span>
                <input
                  value={uAbPartner}
                  onChange={(e) => setUAbPartner(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-lg border border-[#DCE4EE]"
                />
              </label>
              {editingUser && (
                <label className="flex items-center gap-2 pt-1">
                  <input
                    type="checkbox"
                    checked={uActive}
                    onChange={(e) => setUActive(e.target.checked)}
                  />
                  <span className="text-[#111D2E] font-medium">启用该账号</span>
                </label>
              )}
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setUserModalOpen(false)}
                  className="h-9 px-4 rounded-lg border border-[#DCE4EE] cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="submit"
                  className="h-9 px-4 rounded-lg bg-[#164687] text-white font-bold cursor-pointer"
                >
                  保存
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Reset Password Modal */}
      {pwdTarget && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-[#DCE4EE] w-full max-w-sm shadow-xl overflow-hidden">
            <div className="px-5 py-3.5 bg-[#0F2D59] text-white flex items-center justify-between">
              <h3 className="text-sm font-bold">重置密码：{pwdTarget.displayName}</h3>
              <button type="button" onClick={() => setPwdTarget(null)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={(e) => void handleResetPassword(e)} className="p-5 space-y-3 text-xs">
              <label className="block space-y-1">
                <span className="font-bold text-[#4B5B73]">新密码（至少 6 位）</span>
                <input
                  required
                  type="password"
                  minLength={6}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-[#DCE4EE]"
                />
              </label>
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setPwdTarget(null)}
                  className="h-9 px-4 rounded-lg border border-[#DCE4EE] cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="submit"
                  className="h-9 px-4 rounded-lg bg-[#164687] text-white font-bold cursor-pointer"
                >
                  确认重置
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Recurrence Template Modal */}
      {tplModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-[#DCE4EE] w-full max-w-md shadow-xl overflow-hidden">
            <div className="px-5 py-3.5 bg-[#0F2D59] text-white flex items-center justify-between">
              <h3 className="text-sm font-bold">{editingTpl ? '编辑周期模板' : '新增周期模板'}</h3>
              <button type="button" onClick={() => setTplModalOpen(false)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={(e) => void handleSubmitTpl(e)} className="p-5 space-y-3 text-xs">
              <label className="block space-y-1">
                <span className="font-bold text-[#4B5B73]">模板名称</span>
                <input
                  required
                  value={tTitle}
                  onChange={(e) => setTTitle(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-[#DCE4EE]"
                />
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="font-bold text-[#4B5B73]">周期</span>
                  <select
                    value={tFrequency}
                    onChange={(e) => setTFrequency(e.target.value as RecurrenceFrequency)}
                    className="w-full h-9 px-2.5 rounded-lg border border-[#DCE4EE]"
                  >
                    <option value="daily">每日</option>
                    <option value="weekly">每周</option>
                    <option value="monthly">每月</option>
                  </select>
                </label>
                <label className="block space-y-1">
                  <span className="font-bold text-[#4B5B73]">触发日（周1-7 / 月1-31）</span>
                  <input
                    type="number"
                    min={1}
                    max={tFrequency === 'weekly' ? 7 : 31}
                    value={tScheduleDay}
                    onChange={(e) => setTScheduleDay(Number(e.target.value))}
                    className="w-full h-9 px-2.5 rounded-lg border border-[#DCE4EE]"
                  />
                </label>
              </div>
              <label className="block space-y-1">
                <span className="font-bold text-[#4B5B73]">默认责任人</span>
                <select
                  value={tAssigneeId}
                  onChange={(e) => setTAssigneeId(e.target.value ? Number(e.target.value) : '')}
                  className="w-full h-9 px-2.5 rounded-lg border border-[#DCE4EE]"
                >
                  <option value="">未指派</option>
                  {users.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.displayName}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex items-center gap-2 pt-1">
                <input
                  type="checkbox"
                  checked={tEnabled}
                  onChange={(e) => setTEnabled(e.target.checked)}
                />
                <span className="text-[#111D2E] font-medium">启用自动生成</span>
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setTplModalOpen(false)}
                  className="h-9 px-4 rounded-lg border border-[#DCE4EE] cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="submit"
                  className="h-9 px-4 rounded-lg bg-[#164687] text-white font-bold cursor-pointer"
                >
                  保存
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
