import { useState, type FormEvent } from 'react';
import { ShieldCheck, Lock, User } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { ApiError } from '../lib/api';

export function LoginPage() {
  const { login, orgName } = useAuth();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [wechatNotice, setWechatNotice] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setWechatNotice(null);
    if (!username.trim() || !password) {
      setError('请输入登录账号和密码');
      return;
    }
    setSubmitting(true);
    try {
      await login(username.trim(), password);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '登录失败，请稍后重试');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F4F6FA] flex flex-col">
      <header className="h-14 bg-[#0F2D59] border-b-2 border-[#C89B3C] px-6 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-7 h-7 rounded-md bg-[#C89B3C] flex items-center justify-center text-[#0F2D59] font-bold text-sm">
            政
          </div>
          <span className="text-white font-bold text-base tracking-wide">{orgName}</span>
          <span className="hidden sm:inline text-[#C2D4E8] text-xs">| 日清日结 · 周调度 · 月复盘</span>
        </div>
        <span className="text-[#C2D4E8] text-xs">30 天免登录 · 账号安全鉴权</span>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 py-10">
        <div className="w-full max-w-md bg-white border border-[#DCE4EE] rounded-2xl overflow-hidden shadow-sm">
          <div className="h-1 bg-[#164687]" />
          <div className="p-8">
            <div className="flex items-center gap-2.5 mb-2">
              <ShieldCheck className="w-5 h-5 text-[#164687]" />
              <h1 className="text-xl font-bold text-[#111D2E]">工作台登录</h1>
            </div>
            <p className="text-xs text-[#7B8AA0] mb-6">
              乡镇党政办公室多人协同督办与 AI 周小结系统
            </p>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-[#4B5B73] mb-1.5" htmlFor="login-username">
                  登录账号
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-[#7B8AA0] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    id="login-username"
                    type="text"
                    autoComplete="username"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="请输入账号（如 zhouht）"
                    className="w-full h-11 pl-9 pr-3 rounded-lg bg-[#EDF2F8]/60 border border-[#DCE4EE] text-sm text-[#111D2E] focus:outline-none focus:border-[#164687] focus:bg-white transition-colors"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#4B5B73] mb-1.5" htmlFor="login-password">
                  登录密码
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-[#7B8AA0] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    id="login-password"
                    type="password"
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="请输入密码"
                    className="w-full h-11 pl-9 pr-3 rounded-lg bg-[#EDF2F8]/60 border border-[#DCE4EE] text-sm text-[#111D2E] focus:outline-none focus:border-[#164687] focus:bg-white transition-colors"
                  />
                </div>
              </div>

              {error && (
                <div className="rounded-lg bg-[#FDF2F3] border border-[#F5C6CA] px-3 py-2 text-xs text-[#C9353F]">
                  {error}
                </div>
              )}

              {wechatNotice && (
                <div className="rounded-lg bg-[#ECF8F2] border border-[#B7E0C9] px-3 py-2 text-xs text-[#167A4B]">
                  {wechatNotice}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full h-11 rounded-lg bg-[#164687] hover:bg-[#0F2D59] disabled:opacity-60 text-white text-sm font-bold transition-colors cursor-pointer"
              >
                {submitting ? '正在登录...' : '登录工作台'}
              </button>

              <button
                type="button"
                onClick={() =>
                  setWechatNotice('微信扫码 / 授权登录为 V2 预留能力，配置 AppID 与备案域名后即可启用。')
                }
                className="w-full h-11 rounded-lg bg-[#ECF8F2] hover:bg-[#DFF3E8] border border-[#A8DBBF] text-[#167A4B] text-xs font-bold transition-colors cursor-pointer"
              >
                微信扫码 / 授权登录（V2 预留）
              </button>
            </form>

            <div className="mt-6 pt-4 border-t border-[#DCE4EE] text-[11px] text-[#7B8AA0] leading-relaxed">
              默认演示账号：管理员 <code className="text-[#4B5B73]">zhouht / admin123</code> · 科员{' '}
              <code className="text-[#4B5B73]">sunyl / staff123</code>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
