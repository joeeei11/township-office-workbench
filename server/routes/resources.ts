import { Hono } from 'hono';
import { z } from 'zod';
import type { AppDb } from '../db/client.js';
import type { ResourceCategoryRow, ResourceEntryRow } from '../db/schema.js';
import { createRequireAuth, requireAdmin, type AppEnv } from '../auth/middleware.js';
import type { Clock } from '../clock.js';
import type { ResourceCategoryDto, ResourceEntryDto } from '../../shared/types.js';
import {
  StorageSizeError,
  StorageValidationError,
  type StorageAdapter,
} from '../services/storage.js';
import type { EventBus } from '../services/events.js';

const createEntrySchema = z.object({
  categoryId: z.number().int().positive(),
  payloadType: z.enum(['link', 'content']),
  title: z.string().trim().min(1, '标题不能为空').max(200),
  description: z.string().trim().max(500).optional().default(''),
  url: z.string().trim().max(1000).optional().default(''),
  contentText: z.string().max(50000).optional().default(''),
  sortOrder: z.number().int().optional().default(0),
});

const updateEntrySchema = z.object({
  categoryId: z.number().int().positive().optional(),
  title: z.string().trim().min(1, '标题不能为空').max(200).optional(),
  description: z.string().trim().max(500).optional(),
  url: z.string().trim().max(1000).optional(),
  contentText: z.string().max(50000).optional(),
  sortOrder: z.number().int().optional(),
});

function toEntryDto(row: ResourceEntryRow): ResourceEntryDto {
  return {
    id: row.id,
    categoryId: row.category_id,
    payloadType: row.payload_type,
    title: row.title,
    description: row.description,
    url: row.url,
    contentText: row.content_text,
    originalName: row.original_name,
    mimeType: row.mime_type,
    sizeBytes: row.size_bytes,
    sortOrder: row.sort_order,
    updatedBy: row.updated_by,
    updatedAt: row.updated_at,
  };
}

function isSafeHttpUrl(url: string): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function createResourceRoutes(
  db: AppDb,
  clock: Clock,
  storage: StorageAdapter,
  eventBus?: EventBus,
): Hono<AppEnv> {
  const router = new Hono<AppEnv>();
  const requireAuth = createRequireAuth(db, clock);

  router.use('*', requireAuth);

  router.get('/categories', (c) => {
    const cats = db
      .prepare('SELECT * FROM resource_categories ORDER BY sort_order ASC, id ASC')
      .all() as unknown as ResourceCategoryRow[];

    const counts = db
      .prepare('SELECT category_id, COUNT(*) AS cnt FROM resource_entries GROUP BY category_id')
      .all() as unknown as Array<{ category_id: number; cnt: number }>;
    const countMap = new Map(counts.map((r) => [r.category_id, Number(r.cnt)]));

    const activeUsers = (
      db.prepare('SELECT COUNT(*) AS cnt FROM users WHERE active = 1').get() as unknown as {
        cnt: number;
      }
    ).cnt;

    const items: ResourceCategoryDto[] = cats.map((cat) => {
      const entryCount = countMap.get(cat.id) ?? 0;
      return {
        id: cat.id,
        slug: cat.slug,
        name: cat.name,
        description: cat.description,
        sortOrder: cat.sort_order,
        entryCount: cat.slug === 'contacts' ? entryCount + Number(activeUsers) : entryCount,
      };
    });

    return c.json({ items });
  });

  router.get('/', (c) => {
    const categoryIdParam = c.req.query('categoryId');
    const categorySlug = c.req.query('categorySlug')?.trim();
    const q = c.req.query('q')?.trim() ?? '';

    const clauses: string[] = [];
    const params: Array<string | number> = [];

    if (categoryIdParam) {
      const catId = Number(categoryIdParam);
      if (Number.isInteger(catId) && catId > 0) {
        clauses.push('e.category_id = ?');
        params.push(catId);
      }
    } else if (categorySlug) {
      clauses.push('c.slug = ?');
      params.push(categorySlug);
    }

    if (q) {
      const pattern = `%${q}%`;
      clauses.push(
        '(e.title LIKE ? OR e.description LIKE ? OR e.content_text LIKE ? OR COALESCE(e.original_name, \'\') LIKE ?)',
      );
      params.push(pattern, pattern, pattern, pattern);
    }

    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = db
      .prepare(`
        SELECT e.* FROM resource_entries e
        JOIN resource_categories c ON c.id = e.category_id
        ${whereSql}
        ORDER BY e.sort_order ASC, e.id DESC
      `)
      .all(...params) as unknown as ResourceEntryRow[];

    return c.json({ items: rows.map(toEntryDto) });
  });

  router.post('/', requireAdmin, async (c) => {
    const raw = await c.req.json().catch(() => null);
    const parsed = createEntrySchema.safeParse(raw);
    if (!parsed.success) {
      return c.json(
        { error: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? '参数无效' },
        400,
      );
    }

    const data = parsed.data;
    const cat = db
      .prepare('SELECT id FROM resource_categories WHERE id = ?')
      .get(data.categoryId) as { id: number } | undefined;
    if (!cat) {
      return c.json({ error: 'NOT_FOUND', message: '资料分类不存在' }, 404);
    }

    if (data.payloadType === 'link' && !isSafeHttpUrl(data.url)) {
      return c.json({ error: 'VALIDATION_ERROR', message: '请填写有效的 http:// 或 https:// 链接' }, 400);
    }

    const user = c.get('user');
    const nowIso = clock.nowIso();
    const res = db
      .prepare(`
        INSERT INTO resource_entries (
          category_id, payload_type, title, description, url, content_text,
          sort_order, updated_by, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        data.categoryId,
        data.payloadType,
        data.title,
        data.description,
        data.payloadType === 'link' ? data.url : '',
        data.payloadType === 'content' ? data.contentText : '',
        data.sortOrder,
        user.id,
        nowIso,
      );

    const createdId = Number(res.lastInsertRowid);
    const created = db
      .prepare('SELECT * FROM resource_entries WHERE id = ?')
      .get(createdId) as unknown as ResourceEntryRow;

    eventBus?.emit({ type: 'create', entity: 'resource', id: createdId, ts: nowIso });
    return c.json({ entry: toEntryDto(created) }, 201);
  });

  router.post('/upload', requireAdmin, async (c) => {
    const formData = await c.req.formData().catch(() => null);
    if (!formData) {
      return c.json({ error: 'VALIDATION_ERROR', message: '无效的表单上传请求' }, 400);
    }

    const file = formData.get('file');
    if (!(file instanceof File)) {
      return c.json({ error: 'VALIDATION_ERROR', message: '请选择要上传的文件' }, 400);
    }

    const categoryId = Number(formData.get('categoryId'));
    if (!Number.isInteger(categoryId) || categoryId <= 0) {
      return c.json({ error: 'VALIDATION_ERROR', message: '请选择有效的资料分类' }, 400);
    }

    const cat = db
      .prepare('SELECT id FROM resource_categories WHERE id = ?')
      .get(categoryId) as { id: number } | undefined;
    if (!cat) {
      return c.json({ error: 'NOT_FOUND', message: '资料分类不存在' }, 404);
    }

    const rawTitle = String(formData.get('title') ?? '').trim();
    const title = rawTitle || file.name;
    const description = String(formData.get('description') ?? '').trim().slice(0, 500);

    try {
      const arrayBuf = await file.arrayBuffer();
      const buffer = Buffer.from(arrayBuf);
      const stored = await storage.put({
        buffer,
        originalName: file.name,
        mimeType: file.type,
      });

      const user = c.get('user');
      const nowIso = clock.nowIso();
      const res = db
        .prepare(`
          INSERT INTO resource_entries (
            category_id, payload_type, title, description, url, content_text,
            storage_key, original_name, mime_type, size_bytes, sort_order, updated_by, updated_at
          ) VALUES (?, 'file', ?, ?, '', '', ?, ?, ?, ?, 0, ?, ?)
        `)
        .run(
          categoryId,
          title.slice(0, 200),
          description,
          stored.storageKey,
          file.name.slice(0, 255),
          stored.mimeType,
          stored.sizeBytes,
          user.id,
          nowIso,
        );

      const createdId = Number(res.lastInsertRowid);
      const created = db
        .prepare('SELECT * FROM resource_entries WHERE id = ?')
        .get(createdId) as unknown as ResourceEntryRow;

      eventBus?.emit({ type: 'create', entity: 'resource', id: createdId, ts: nowIso });
      return c.json({ entry: toEntryDto(created) }, 201);
    } catch (err) {
      if (err instanceof StorageValidationError) {
        return c.json({ error: err.code, message: err.message }, 400);
      }
      if (err instanceof StorageSizeError) {
        return c.json({ error: err.code, message: err.message }, 413);
      }
      throw err;
    }
  });

  router.patch('/:id', requireAdmin, async (c) => {
    const id = Number(c.req.param('id'));
    const existing = db
      .prepare('SELECT * FROM resource_entries WHERE id = ?')
      .get(id) as unknown as ResourceEntryRow | undefined;
    if (!existing) {
      return c.json({ error: 'NOT_FOUND', message: '资料条目不存在' }, 404);
    }

    const raw = await c.req.json().catch(() => null);
    const parsed = updateEntrySchema.safeParse(raw);
    if (!parsed.success) {
      return c.json(
        { error: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? '参数无效' },
        400,
      );
    }

    const data = parsed.data;
    if (data.categoryId !== undefined) {
      const cat = db
        .prepare('SELECT id FROM resource_categories WHERE id = ?')
        .get(data.categoryId) as { id: number } | undefined;
      if (!cat) {
        return c.json({ error: 'NOT_FOUND', message: '目标分类不存在' }, 404);
      }
    }

    if (existing.payload_type === 'link' && data.url !== undefined && !isSafeHttpUrl(data.url)) {
      return c.json({ error: 'VALIDATION_ERROR', message: '请填写有效的 http:// 或 https:// 链接' }, 400);
    }

    const user = c.get('user');
    const nowIso = clock.nowIso();
    db.prepare(`
      UPDATE resource_entries SET
        category_id = ?,
        title = ?,
        description = ?,
        url = ?,
        content_text = ?,
        sort_order = ?,
        updated_by = ?,
        updated_at = ?
      WHERE id = ?
    `).run(
      data.categoryId ?? existing.category_id,
      data.title ?? existing.title,
      data.description ?? existing.description,
      data.url ?? existing.url,
      data.contentText ?? existing.content_text,
      data.sortOrder ?? existing.sort_order,
      user.id,
      nowIso,
      id,
    );

    const updated = db
      .prepare('SELECT * FROM resource_entries WHERE id = ?')
      .get(id) as unknown as ResourceEntryRow;

    eventBus?.emit({ type: 'update', entity: 'resource', id, ts: nowIso });
    return c.json({ entry: toEntryDto(updated) });
  });

  router.delete('/:id', requireAdmin, async (c) => {
    const id = Number(c.req.param('id'));
    const existing = db
      .prepare('SELECT * FROM resource_entries WHERE id = ?')
      .get(id) as unknown as ResourceEntryRow | undefined;
    if (!existing) {
      return c.json({ error: 'NOT_FOUND', message: '资料条目不存在' }, 404);
    }

    db.prepare('DELETE FROM resource_entries WHERE id = ?').run(id);
    if (existing.storage_key) {
      await storage.delete(existing.storage_key);
    }

    eventBus?.emit({ type: 'delete', entity: 'resource', id, ts: clock.nowIso() });
    return c.json({ ok: true });
  });

  router.get('/:id/download', async (c) => {
    const id = Number(c.req.param('id'));
    const existing = db
      .prepare('SELECT * FROM resource_entries WHERE id = ?')
      .get(id) as unknown as ResourceEntryRow | undefined;
    if (!existing || existing.payload_type !== 'file' || !existing.storage_key) {
      return c.json({ error: 'NOT_FOUND', message: '附件不存在' }, 404);
    }

    try {
      const buffer = await storage.getBuffer(existing.storage_key);
      const safeName = existing.original_name || `resource-${existing.id}`;
      return new Response(new Uint8Array(buffer), {
        status: 200,
        headers: {
          'Content-Type': existing.mime_type || 'application/octet-stream',
          'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(safeName)}`,
          'Content-Length': String(buffer.byteLength),
          'X-Content-Type-Options': 'nosniff',
        },
      });
    } catch {
      return c.json({ error: 'NOT_FOUND', message: '附件文件丢失' }, 404);
    }
  });

  return router;
}
