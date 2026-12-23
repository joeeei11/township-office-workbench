import { Hono } from 'hono';
import type { AppDb } from '../db/client.js';
import { createRequireAuth, type AppEnv } from '../auth/middleware.js';
import type { Clock } from '../clock.js';
import type { KpiMetricKey } from '../../shared/types.js';
import { getDashboardSummary, getKpiDetailResponse } from '../services/dashboard.js';

const VALID_METRICS: KpiMetricKey[] = [
  'totalMonth',
  'supervisionMonth',
  'todayTodoCount',
  'completedMonth',
  'incompleteMonth',
  'overdueCount',
];

export function createDashboardRoutes(db: AppDb, clock: Clock): Hono<AppEnv> {
  const router = new Hono<AppEnv>();
  const requireAuth = createRequireAuth(db, clock);

  router.use('*', requireAuth);

  router.get('/summary', (c) => {
    const month = c.req.query('month') || undefined;
    return c.json(getDashboardSummary(db, clock, month));
  });

  router.get('/kpi-detail', (c) => {
    const metric = c.req.query('metric') as KpiMetricKey | undefined;
    const month = c.req.query('month') || undefined;
    if (!metric || !VALID_METRICS.includes(metric)) {
      return c.json({ error: 'BAD_REQUEST', message: '无效的 KPI 指标名称' }, 400);
    }
    return c.json(getKpiDetailResponse(db, clock, metric, month));
  });

  return router;
}
