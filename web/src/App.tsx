import { useCallback, useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import type { DashboardSummaryDto, UserOption } from '../../shared/types';
import { AuthProvider, useAuth } from './context/AuthContext';
import { LoginPage } from './pages/LoginPage';
import { Layout } from './components/Layout';
import { OverviewPage } from './pages/OverviewPage';
import { TodayTodosPage } from './pages/TodayTodosPage';
import { SupervisionLedgerPage } from './pages/SupervisionLedgerPage';
import { CalendarPage } from './pages/CalendarPage';
import { ResourceHubPage } from './pages/ResourceHubPage';
import { WeeklySummaryPage } from './pages/WeeklySummaryPage';
import { AdminSettingsPage } from './pages/AdminSettingsPage';
import { QuickAddModal } from './components/QuickAddModal';
import { useLiveSync } from './hooks/useLiveSync';
import { apiFetch } from './lib/api';

function AppRoutes() {
  const { user, loading } = useAuth();
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [users, setUsers] = useState<UserOption[]>([]);
  const [todoCount, setTodoCount] = useState(0);
  const [supervisionCount, setSupervisionCount] = useState(0);

  const bumpSync = useCallback(() => {
    setRefreshKey((k) => k + 1);
  }, []);

  const { syncMode, lastSyncTime } = useLiveSync(Boolean(user), bumpSync);

  useEffect(() => {
    if (!user) return;
    apiFetch<{ items: UserOption[] }>('/users/directory')
      .then((res) => setUsers(res.items))
      .catch(() => null);
    apiFetch<DashboardSummaryDto>('/dashboard/summary')
      .then((sum) => {
        setTodoCount(sum.kpis.todayTodoCount);
        setSupervisionCount(sum.kpis.supervisionMonth);
      })
      .catch(() => null);
  }, [user, refreshKey]);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F4F6FA] flex items-center justify-center text-sm text-[#4B5B73]">
        正在加载工作台...
      </div>
    );
  }

  if (!user) {
    return <LoginPage />;
  }

  return (
    <>
      <Routes>
        <Route
          element={
            <Layout
              onQuickAdd={() => setQuickAddOpen(true)}
              syncMode={syncMode}
              lastSyncTime={lastSyncTime}
              todoCount={todoCount}
              supervisionCount={supervisionCount}
            />
          }
        >
          <Route path="/" element={<OverviewPage refreshKey={refreshKey} />} />
          <Route path="/todos" element={<TodayTodosPage refreshKey={refreshKey} />} />
          <Route path="/supervision" element={<SupervisionLedgerPage refreshKey={refreshKey} />} />
          <Route path="/calendar" element={<CalendarPage refreshKey={refreshKey} />} />
          <Route path="/resources" element={<ResourceHubPage refreshKey={refreshKey} />} />
          <Route path="/summary" element={<WeeklySummaryPage refreshKey={refreshKey} />} />
          {user.role === 'admin' && (
            <Route path="/settings" element={<AdminSettingsPage />} />
          )}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>

      <QuickAddModal
        open={quickAddOpen}
        users={users}
        onClose={() => setQuickAddOpen(false)}
        onCreated={() => setRefreshKey((k) => k + 1)}
      />
    </>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <AppRoutes />
      </AuthProvider>
    </BrowserRouter>
  );
}
