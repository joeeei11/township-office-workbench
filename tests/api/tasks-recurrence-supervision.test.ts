import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as XLSX from 'xlsx';
import { openDatabase, type DbHandle } from '../../server/db/client.js';
import { seedDatabase } from '../../server/db/seed.js';
import { createApp } from '../../server/app.js';
import { createFixedClock } from '../../server/clock.js';
import { ensureInstancesForRange } from '../../server/services/recurrence.js';

async function loginAs(app: ReturnType<typeof createApp>, username: string, password: string): Promise<string> {
  const res = await app.request('/api/v1/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  const body = (await res.json()) as { token: string };
  return body.token;
}

describe('Seam 1: Tasks, Recurrence Engine & Supervision Ledger', () => {
  let tmpDir: string;
  let handle: DbHandle;
  const baseClock = createFixedClock('2026-12-21T02:00:00.000Z'); // 2026-12-21 10:00 Asia/Shanghai

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'govern-tasks-test-'));
    handle = openDatabase(path.join(tmpDir, 'test.db'));
    seedDatabase(handle.db, baseClock);
  });

  afterEach(() => {
    handle.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('enforces RBAC, calculates overdueDays via Clock, and restores previousStatus on undo with audit logs', async () => {
    const app = createApp({ db: handle.db, clock: baseClock });
    const adminToken = await loginAs(app, 'zhouht', 'admin123');
    const staffToken = await loginAs(app, 'sunyl', 'staff123');

    // Staff cannot create supervision task
    const forbidSup = await app.request('/api/v1/tasks', {
      method: 'POST',
      headers: { Authorization: `Bearer ${staffToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ taskType: 'supervision', title: '越权督办', dueDate: '2026-12-25' }),
    });
    expect(forbidSup.status).toBe(403);

    // Admin creates overdue delayed supervision task
    const createRes = await app.request('/api/v1/tasks', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        taskType: 'supervision',
        title: '测试滞后督办',
        dueDate: '2026-12-18',
        status: 'delayed',
        issueNote: '协调中',
      }),
    });
    expect(createRes.status).toBe(201);
    const { task } = (await createRes.json()) as {
      task: { id: number; isOverdue: boolean; overdueDays: number; status: string };
    };
    expect(task.isOverdue).toBe(true);
    expect(task.overdueDays).toBe(3);
    expect(task.status).toBe('delayed');

    // Staff cannot edit admin's unowned task
    const forbidEdit = await app.request(`/api/v1/tasks/${task.id}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${staffToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ remark: '越权备注' }),
    });
    expect(forbidEdit.status).toBe(403);

    // Admin toggles complete -> status becomes completed
    const completeRes = await app.request(`/api/v1/tasks/${task.id}/toggle-complete`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(completeRes.status).toBe(200);
    const completed = (await completeRes.json()) as { task: { status: string; isOverdue: boolean } };
    expect(completed.task.status).toBe('completed');
    expect(completed.task.isOverdue).toBe(false);

    // Undo toggle -> restores previousStatus ('delayed')
    const undoRes = await app.request(`/api/v1/tasks/${task.id}/toggle-complete`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    const undone = (await undoRes.json()) as {
      task: { status: string; isOverdue: boolean };
      auditLogs: Array<{ action: string }>;
    };
    expect(undone.task.status).toBe('delayed');
    expect(undone.task.isOverdue).toBe(true);
    expect(undone.auditLogs.length).toBeGreaterThanOrEqual(3);
    expect(undone.auditLogs[0]?.action).toBe('reopen');
  });

  it('generates idempotent daily, weekly, and month-end-clamped monthly routine instances', async () => {
    const app = createApp({ db: handle.db, clock: baseClock });
    const adminToken = await loginAs(app, 'zhouht', 'admin123');
    const staffToken = await loginAs(app, 'sunyl', 'staff123');

    // Staff cannot create recurrence templates
    expect(
      (
        await app.request('/api/v1/templates', {
          method: 'POST',
          headers: { Authorization: `Bearer ${staffToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ title: '越权模板', frequency: 'daily', scheduleDay: 1 }),
        })
      ).status,
    ).toBe(403);

    // Admin creates monthly template on day 31
    const tplRes = await app.request('/api/v1/templates', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: '月末报表归档', frequency: 'monthly', scheduleDay: 31 }),
    });
    expect(tplRes.status).toBe(201);
    const { template } = (await tplRes.json()) as { template: { id: number } };

    // Running generation twice in Feb 2026 creates exactly ONE row clamped to 2026-02-28
    const first = ensureInstancesForRange(handle.db, baseClock.nowIso(), '2026-02-01', '2026-02-28');
    const second = ensureInstancesForRange(handle.db, baseClock.nowIso(), '2026-02-01', '2026-02-28');
    expect(first).toBeGreaterThan(0);
    expect(second).toBe(0);

    const febRow = handle.db
      .prepare('SELECT due_date, period_key FROM tasks WHERE template_id = ? AND period_key = ?')
      .get(template.id, '2026-02') as { due_date: string; period_key: string } | undefined;
    expect(febRow?.due_date).toBe('2026-02-28');

    // Disable template -> March does NOT generate new instance, February remains intact
    await app.request(`/api/v1/templates/${template.id}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled: false }),
    });
    ensureInstancesForRange(handle.db, baseClock.nowIso(), '2026-03-01', '2026-03-31');

    const marRow = handle.db
      .prepare('SELECT id FROM tasks WHERE template_id = ? AND period_key = ?')
      .get(template.id, '2026-03');
    expect(marRow).toBeUndefined();
    const febStill = handle.db
      .prepare('SELECT id FROM tasks WHERE template_id = ? AND period_key = ?')
      .get(template.id, '2026-02');
    expect(febStill).toBeDefined();
  });

  it('surfaces supervision tasks within 3 days into Today Todos and excludes day+4', async () => {
    const app = createApp({ db: handle.db, clock: baseClock });
    const adminToken = await loginAs(app, 'zhouht', 'admin123');

    await app.request('/api/v1/tasks', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ taskType: 'supervision', title: '三天后到期督办', dueDate: '2026-12-24' }),
    });
    await app.request('/api/v1/tasks', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ taskType: 'supervision', title: '四天后到期督办', dueDate: '2026-12-25' }),
    });

    const todayRes = await app.request('/api/v1/tasks/today?filter=supervision', {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(todayRes.status).toBe(200);
    const body = (await todayRes.json()) as { items: Array<{ title: string }> };
    const titles = body.items.map((i) => i.title);
    expect(titles).toContain('三天后到期督办');
    expect(titles).not.toContain('四天后到期督办');
  });

  it('exports filtered supervision ledger as valid parseable xlsx workbook', async () => {
    const app = createApp({ db: handle.db, clock: baseClock });
    const adminToken = await loginAs(app, 'zhouht', 'admin123');

    const res = await app.request('/api/v1/tasks/export/xlsx?taskType=supervision&status=delayed', {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toContain(
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );

    const buf = Buffer.from(await res.arrayBuffer());
    const wb = XLSX.read(buf, { type: 'buffer' });
    const ws = wb.Sheets['重点工作督办台账'];
    expect(ws).toBeDefined();
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws!);
    expect(rows.length).toBeGreaterThanOrEqual(1);
    const first = rows[0]!;
    for (const col of ['序号', '任务内容', '办结时限', '责任人', '任务频率', '当前推进状态', '存在问题', '备注']) {
      expect(col in first).toBe(true);
    }
    expect(first['当前推进状态']).toBe('进度滞后');
  });
});
