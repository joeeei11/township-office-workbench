import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDatabase, type DbHandle } from '../../server/db/client.js';
import { seedDatabase } from '../../server/db/seed.js';
import { createApp } from '../../server/app.js';
import { createFixedClock } from '../../server/clock.js';
import { EventBus } from '../../server/services/events.js';
import type { DashboardSummaryDto, KpiDetailResponse, KpiMetricKey } from '../../shared/types.js';

async function loginAs(app: ReturnType<typeof createApp>, username: string, password: string): Promise<string> {
  const res = await app.request('/api/v1/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  const body = (await res.json()) as { token: string };
  return body.token;
}

describe('Seam 1: Overview KPIs, Calendar View & SSE Live Sync', () => {
  let tmpDir: string;
  let handle: DbHandle;
  const baseClock = createFixedClock('2026-12-21T02:00:00.000Z');

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'govern-dash-test-'));
    handle = openDatabase(path.join(tmpDir, 'test.db'));
    seedDatabase(handle.db, baseClock);
  });

  afterEach(() => {
    handle.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('maintains strict parity between summary counts and kpi-detail lists for all 6 metrics', async () => {
    const app = createApp({ db: handle.db, clock: baseClock });
    const token = await loginAs(app, 'zhouht', 'admin123');

    const sumRes = await app.request('/api/v1/dashboard/summary?month=2026-12', {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(sumRes.status).toBe(200);
    const summary = (await sumRes.json()) as DashboardSummaryDto;

    const metrics: KpiMetricKey[] = [
      'totalMonth',
      'supervisionMonth',
      'todayTodoCount',
      'completedMonth',
      'incompleteMonth',
      'overdueCount',
    ];

    for (const metric of metrics) {
      const detailRes = await app.request(`/api/v1/dashboard/kpi-detail?metric=${metric}&month=2026-12`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(detailRes.status).toBe(200);
      const detail = (await detailRes.json()) as KpiDetailResponse;
      expect(detail.items.length).toBe(summary.kpis[metric]);
    }
    expect(summary.kpis.completedMonth + summary.kpis.incompleteMonth).toBe(summary.kpis.totalMonth);
  });

  it('generates routine instances for calendar month and groups tasks by dueDate', async () => {
    const app = createApp({ db: handle.db, clock: baseClock });
    const token = await loginAs(app, 'zhouht', 'admin123');

    const res = await app.request('/api/v1/tasks/calendar?month=2026-12', {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { month: string; days: Record<string, Array<{ title: string }>> };
    expect(body.month).toBe('2026-12');
    expect(body.days['2026-12-21']?.length).toBeGreaterThanOrEqual(1);
    expect(body.days['2026-12-25']?.some((t) => t.title.includes('中心组'))).toBe(true);
  });

  it('enforces auth on /api/v1/events and emits sync events on task mutations', async () => {
    const eventBus = new EventBus();
    const app = createApp({ db: handle.db, clock: baseClock, eventBus });

    expect((await app.request('/api/v1/events')).status).toBe(401);

    const token = await loginAs(app, 'zhouht', 'admin123');
    const received: Array<{ type: string; entity: string }> = [];
    const unsub = eventBus.subscribe((evt) => received.push({ type: evt.type, entity: evt.entity }));

    const createRes = await app.request('/api/v1/tasks', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ taskType: 'adhoc', title: 'SSE 广播测试任务', dueDate: '2026-12-21' }),
    });
    expect(createRes.status).toBe(201);
    const { task } = (await createRes.json()) as { task: { id: number } };

    await app.request(`/api/v1/tasks/${task.id}/toggle-complete`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });

    unsub();
    expect(received).toEqual([
      { type: 'create', entity: 'task' },
      { type: 'toggle', entity: 'task' },
    ]);
  });
});
