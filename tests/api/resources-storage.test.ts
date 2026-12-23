import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDatabase, type DbHandle } from '../../server/db/client.js';
import { seedDatabase } from '../../server/db/seed.js';
import { createApp } from '../../server/app.js';
import { createFixedClock } from '../../server/clock.js';
import { LocalDiskStorageAdapter } from '../../server/services/storage.js';

describe('Seam 1: Resource Hub & LocalDiskStorageAdapter', () => {
  let tmpDir: string;
  let uploadsDir: string;
  let handle: DbHandle;
  let storage: LocalDiskStorageAdapter;
  const clock = createFixedClock('2026-12-21T02:00:00.000Z');

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'govern-res-'));
    uploadsDir = path.join(tmpDir, 'uploads');
    handle = openDatabase(path.join(tmpDir, 'test.db'));
    seedDatabase(handle.db, clock);
    storage = new LocalDiskStorageAdapter(uploadsDir, 1024 * 1024); // 1 MB limit in test
  });

  afterEach(() => {
    handle.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  async function login(app: ReturnType<typeof createApp>, username: string, password: string) {
    const res = await app.request('/api/v1/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
    });
    const data = (await res.json()) as { token: string };
    return data.token;
  }

  it('seeds five categories and exposes contact fields in user directory', async () => {
    const app = createApp({ db: handle.db, clock, storage });
    const staffToken = await login(app, 'sunyl', 'staff123');

    const catRes = await app.request('/api/v1/resources/categories', {
      headers: { Authorization: `Bearer ${staffToken}` },
    });
    expect(catRes.status).toBe(200);
    const catBody = (await catRes.json()) as { items: Array<{ slug: string; entryCount: number }> };
    expect(catBody.items.map((c) => c.slug)).toEqual([
      'handbook',
      'division',
      'contacts',
      'attendance',
      'templates',
    ]);
    expect(catBody.items.find((c) => c.slug === 'contacts')?.entryCount).toBe(7);

    const dirRes = await app.request('/api/v1/users/directory', {
      headers: { Authorization: `Bearer ${staffToken}` },
    });
    expect(dirRes.status).toBe(200);
    const dirBody = (await dirRes.json()) as {
      items: Array<{ displayName: string; officePhone?: string; mobilePhone?: string; abPartner?: string }>;
    };
    expect(dirBody.items[0]?.mobilePhone).toBeTruthy();
    expect(dirBody.items[0]?.officePhone).toBeTruthy();
    expect(dirBody.items[0]?.abPartner).toBeTruthy();
  });

  it('enforces RBAC and supports link/content CRUD plus keyword search', async () => {
    const app = createApp({ db: handle.db, clock, storage });
    const adminToken = await login(app, 'zhouht', 'admin123');
    const staffToken = await login(app, 'sunyl', 'staff123');

    const catRes = await app.request('/api/v1/resources/categories', {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    const cats = ((await catRes.json()) as { items: Array<{ id: number; slug: string }> }).items;
    const handbookId = cats.find((c) => c.slug === 'handbook')!.id;

    // Staff cannot create
    const deny = await app.request('/api/v1/resources', {
      method: 'POST',
      headers: { Authorization: `Bearer ${staffToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        categoryId: handbookId,
        payloadType: 'link',
        title: '越权外链',
        url: 'https://example.com',
      }),
    });
    expect(deny.status).toBe(403);

    // Admin creates link
    const createRes = await app.request('/api/v1/resources', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        categoryId: handbookId,
        payloadType: 'link',
        title: '乡镇政务公开参考指南',
        description: '在线文档',
        url: 'https://example.com/guide',
      }),
    });
    expect(createRes.status).toBe(201);
    const created = ((await createRes.json()) as { entry: { id: number } }).entry;

    // Keyword search finds it
    const searchRes = await app.request('/api/v1/resources?q=政务公开', {
      headers: { Authorization: `Bearer ${staffToken}` },
    });
    expect(searchRes.status).toBe(200);
    const found = ((await searchRes.json()) as { items: Array<{ id: number }> }).items;
    expect(found.some((e) => e.id === created.id)).toBe(true);

    // Patch & Delete
    const patchRes = await app.request(`/api/v1/resources/${created.id}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: '乡镇政务公开指南（更新）' }),
    });
    expect(patchRes.status).toBe(200);
    expect(((await patchRes.json()) as { entry: { title: string } }).entry.title).toBe(
      '乡镇政务公开指南（更新）',
    );

    const delRes = await app.request(`/api/v1/resources/${created.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(delRes.status).toBe(200);
  });

  it('handles valid upload/download round-trip, MIME 400, size 413, disk cleanup, and path traversal safety', async () => {
    const app = createApp({ db: handle.db, clock, storage });
    const adminToken = await login(app, 'zhouht', 'admin123');
    const staffToken = await login(app, 'sunyl', 'staff123');

    const catRes = await app.request('/api/v1/resources/categories', {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    const templatesId = ((await catRes.json()) as { items: Array<{ id: number; slug: string }> }).items.find(
      (c) => c.slug === 'templates',
    )!.id;

    // Disallowed MIME -> 400
    const badForm = new FormData();
    badForm.append('categoryId', String(templatesId));
    badForm.append('file', new File(['echo hi'], 'bad.sh', { type: 'application/x-sh' }));
    const badRes = await app.request('/api/v1/resources/upload', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: badForm,
    });
    expect(badRes.status).toBe(400);

    // Oversized -> 413
    const bigForm = new FormData();
    bigForm.append('categoryId', String(templatesId));
    bigForm.append(
      'file',
      new File([new Uint8Array(1024 * 1024 + 10)], 'huge.pdf', { type: 'application/pdf' }),
    );
    const bigRes = await app.request('/api/v1/resources/upload', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: bigForm,
    });
    expect(bigRes.status).toBe(413);

    // Valid PDF upload
    const pdfBytes = Buffer.from('%PDF-1.4\n%test\n');
    const goodForm = new FormData();
    goodForm.append('categoryId', String(templatesId));
    goodForm.append('title', '值班表模板.pdf');
    goodForm.append('file', new File([pdfBytes], 'duty.pdf', { type: 'application/pdf' }));
    const uploadRes = await app.request('/api/v1/resources/upload', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: goodForm,
    });
    expect(uploadRes.status).toBe(201);
    const uploaded = ((await uploadRes.json()) as { entry: { id: number } }).entry;
    expect(fs.readdirSync(uploadsDir).length).toBe(1);

    // Staff can download
    const dlRes = await app.request(`/api/v1/resources/${uploaded.id}/download`, {
      headers: { Authorization: `Bearer ${staffToken}` },
    });
    expect(dlRes.status).toBe(200);
    expect(dlRes.headers.get('Content-Type')).toContain('application/pdf');
    expect(Buffer.from(await dlRes.arrayBuffer()).equals(pdfBytes)).toBe(true);

    // Delete cleans up disk file
    const delRes = await app.request(`/api/v1/resources/${uploaded.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(delRes.status).toBe(200);
    expect(fs.readdirSync(uploadsDir).length).toBe(0);

    // Path traversal safety
    expect(() => storage.resolveSafePath('../secret.txt')).toThrow();
    expect(() => storage.resolveSafePath('a/b.pdf')).toThrow();
  });
});
