import { NavLink, Outlet } from 'react-router-dom';
import {
  LayoutDashboard,
  CheckSquare,
  ClipboardList,
  CalendarDays,
  FolderOpen,
  Sparkles,
  Settings,
  Plus,
  LogOut,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';

function getTodayLabel(): string {
  const now = new Date();
  const dateStr = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
  const weekday = new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    weekday: 'long',
  }).format(now);
  return `${dateStr} ${weekday}`;
}

export function Layout({
  onQuickAdd,
  syncMode = 'sse',
  lastSyncTime = '',
  todoCount = 0,
  supervisionCount = 0,
}: {
  onQuickAdd?: () => void;
  syncMode?: 'sse' | 'polling';
  lastSyncTime?: string;
  todoCount?: number;
  supervisionCount?: number;
}) {
  const { user, orgName, logout } = useAuth();
  const isAdmin = user?.role === 'admin';

  const navItems = [
    { to: '/', label: '工作台总览', icon: LayoutDashboard, end: true },
    { to: '/todos', label: '今日待办', icon: CheckSquare },
    { to: '/supervision', label: '重点督办台账', icon: ClipboardList },
    { to: '/calendar', label: '日历视图', icon: CalendarDays },
    { to: '/resources', label: '办公室资料速查', icon: FolderOpen },
    { to: '/summary', label: 'AI 本周工作小结', icon: Sparkles },
  ];

  const mobileTabs = [
    { to: '/', label: '总览', icon: LayoutDashboard, end: true },
    { to: '/todos', label: '待办', icon: CheckSquare },
    { to: '/supervision', label: '督办', icon: ClipboardList },
    { to: '/resources', label: '资料', icon: FolderOpen },
  ];

  return (
    <div className="min-h-screen flex flex-col bg-[#F4F6FA] overflow-x-hidden">
      {/* Desktop & Mobile Top Header */}
      <header className="sticky top-0 z-30 h-13 md:h-14 bg-[#0F2D59] border-b-2 border-[#C89B3C] px-4 md:px-6 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2.5 md:gap-3 min-w-0">
          <div className="w-6.5 h-6.5 rounded-md bg-[#C89B3C] flex items-center justify-center text-[#0F2D59] font-bold text-xs shrink-0">
            政
          </div>
          <span className="text-white font-bold text-[15px] md:text-base truncate">{orgName}</span>
          <span className="hidden lg:inline text-[#C2D4E8] text-xs shrink-0">
            | 日清日结 · 周调度 · 月复盘
          </span>
        </div>

        <div className="flex items-center gap-2 md:gap-3 shrink-0">
          <span className="hidden xl:inline text-[#D9E4F1] text-xs tabular-nums">
            {getTodayLabel()}
          </span>
          <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#1F456E] text-[#E6F5EE] text-[11px] font-medium tabular-nums">
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                syncMode === 'sse' ? 'bg-[#4AD37E] animate-pulse' : 'bg-[#F3B95F]'
              }`}
            />
            {syncMode === 'sse' ? '实时同步' : '轮询同步'}
            {lastSyncTime ? ` · ${lastSyncTime}` : ''}
          </span>
          <button
            type="button"
            onClick={onQuickAdd}
            className="inline-flex items-center gap-1 px-2.5 md:px-3 py-1.5 rounded-md bg-[#C89B3C] hover:bg-[#B88C30] text-[#0F2D59] text-xs font-bold transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">快速新增</span>
            <span className="sm:hidden">新增</span>
          </button>
          <div className="hidden md:flex items-center gap-2 pl-2 border-l border-white/15">
            <span className="text-white text-xs font-medium">
              {user?.displayName} · {isAdmin ? '管理员' : '科员'}
            </span>
            <button
              type="button"
              onClick={() => void logout()}
              title="退出登录"
              className="p-1.5 rounded-md text-[#C2D4E8] hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      <div className="flex flex-1 min-h-0">
        {/* Desktop Left Sidebar */}
        <aside className="hidden md:flex w-[220px] shrink-0 bg-white border-r border-[#DCE4EE] flex-col justify-between p-3">
          <nav className="space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  className={({ isActive }) =>
                    `flex items-center justify-between h-10 px-3 rounded-lg text-[13px] transition-colors ${
                      isActive
                        ? 'bg-[#E8F0FA] text-[#164687] font-bold border-l-[3px] border-[#164687]'
                        : 'text-[#4B5B73] hover:bg-[#F4F6FA] font-medium'
                    }`
                  }
                >
                  <span className="flex items-center gap-2.5 truncate">
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.to === '/todos' && todoCount > 0 && (
                    <span className="px-1.5 py-0.5 rounded-full bg-[#C9353F] text-white text-[10px] font-bold leading-none tabular-nums">
                      {todoCount}
                    </span>
                  )}
                  {item.to === '/supervision' && supervisionCount > 0 && (
                    <span className="text-[11px] text-[#7B8AA0] tabular-nums">{supervisionCount}</span>
                  )}
                </NavLink>
              );
            })}

            {isAdmin && (
              <>
                <div className="my-3 h-px bg-[#DCE4EE]" />
                <NavLink
                  to="/settings"
                  className={({ isActive }) =>
                    `flex items-center gap-2.5 h-10 px-3 rounded-lg text-xs transition-colors ${
                      isActive
                        ? 'bg-[#E8F0FA] text-[#164687] font-bold border-l-[3px] border-[#164687]'
                        : 'text-[#7B8AA0] hover:bg-[#F4F6FA] font-medium'
                    }`
                  }
                >
                  <Settings className="w-4 h-4 shrink-0" />
                  <span>系统设置（管理员）</span>
                </NavLink>
              </>
            )}
          </nav>

          <div className="rounded-lg bg-[#EDF2F8] p-3">
            <div className="text-[11px] font-bold text-[#0F2D59]">微信 H5 / 小程序就绪</div>
            <div className="text-[10px] text-[#7B8AA0] mt-0.5">REST API · 账号 + OpenID 预留</div>
          </div>
        </aside>

        {/* Main Content */}
        <main className="flex-1 min-w-0 p-4 md:p-6 pb-20 md:pb-6">
          {syncMode === 'polling' && (
            <div className="mb-3 rounded-lg bg-[#FEF6E8] border border-[#F0D3A0] px-3 py-1.5 text-[11px] font-medium text-[#B86E0B]">
              网络波动，已自动切换 15 秒轮询同步
            </div>
          )}
          <Outlet />
        </main>
      </div>

      {/* Mobile Bottom 4-Tab Bar */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-30 h-[60px] bg-white border-t border-[#DCE4EE] grid grid-cols-4">
        {mobileTabs.map((tab) => {
          const Icon = tab.icon;
          return (
            <NavLink
              key={tab.to}
              to={tab.to}
              end={tab.end}
              className={({ isActive }) =>
                `flex flex-col items-center justify-center gap-0.5 min-h-[44px] text-[11px] transition-colors ${
                  isActive ? 'text-[#164687] font-bold' : 'text-[#4B5B73] font-medium'
                }`
              }
            >
              <Icon className="w-5 h-5" />
              <span>{tab.label}</span>
            </NavLink>
          );
        })}
      </nav>
    </div>
  );
}
