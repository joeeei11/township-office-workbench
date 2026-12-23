import { Hono } from 'hono';
import { z } from 'zod';
import type { AppDb } from '../db/client.js';
import type { UserRow } from '../db/schema.js';
import { toPublicUser } from '../db/seed.js';
import { hashPassword } from '../auth/password.js';
import { createRequireAuth, requireAdmin, type AppEnv } from '../auth/middleware.js';
import type { Clock } from '../clock.js';

const createUserSchema = z.object({
  username: z
    .string()
    .trim()
    .min(2, '登录账号至少 2 位')
    .max(40)
    .regex(/^[a-zA-Z0-9._-]+$/, '登录账号仅支持字母、数字、点、下划线和连字符'),
  password: z.string().min(6, '初始密码至少 6 位').max(100),
  displayName: z.string().trim().min(1, '姓名不能为空').max(40),
  role: z.enum(['admin', 'staff']).default('staff'),
  title: z.string().trim().max(100).optional().default(''),
  officePhone: z.string().trim().max(40).optional().default(''),
  mobilePhone: z.string().trim().max(40).optional().default(''),
  abPartner: z.string().trim().max(40).optional().default(''),
});

const updateUserSchema = z.object({
  displayName: z.string().trim().min(1, '姓名不能为空').max(40).optional(),
  role: z.enum(['admin', 'staff']).optional(),
  title: z.string().trim().max(100).optional(),
  officePhone: z.string().trim().max(40).optional(),
  mobilePhone: z.string().trim().max(40).optional(),
  abPartner: z.string().trim().max(40).optional(),
  wechatOpenid: z.string().trim().max(120).nullable().optional(),
  active: z.boolean().optional(),
});

const resetPasswordSchema = z.object({
  password: z.string().min(6, '新密码至少 6 位').max(100),
});

export function createUserRoutes(db: AppDb, clock: Clock): Hono<AppEnv> {
  const router = new Hono<AppEnv>();
  const requireAuth = createRequireAuth(db, clock);

  router.use('*', requireAuth);

  router.get('/directory', (c) => {
    const rows = db
      .prepare(
        'SELECT id, display_name, title, role, office_phone, mobile_phone, ab_partner FROM users WHERE active = 1 ORDER BY id ASC',
      )
      .all() as unknown as Array<
      Pick<
        UserRow,
        'id' | 'display_name' | 'title' | 'role' | 'office_phone' | 'mobile_phone' | 'ab_partner'
      >
    >;
    return c.json({
      items: rows.map((r) => ({
        id: r.id,
        displayName: r.display_name,
        title: r.title,
        role: r.role,
        officePhone: r.office_phone,
        mobilePhone: r.mobile_phone,
        abPartner: r.ab_partner,
      })),
    });
  });

  // Admin-only user management
  router.get('/', requireAdmin, (c) => {
    const rows = db
      .prepare('SELECT * FROM users ORDER BY id ASC')
      .all() as unknown as UserRow[];
    return c.json({ items: rows.map(toPublicUser) });
  });

  router.post('/', requireAdmin, async (c) => {
    const raw = await c.req.json().catch(() => null);
    const parsed = createUserSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json(
        { error: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? '参数无效' },
        400,
      );
    }

    const data = parsed.data;
    const dup = db.prepare('SELECT id FROM users WHERE username = ?').get(data.username) as
      | { id: number }
      | undefined;
    if (dup) {
      return c.json({ error: 'DUPLICATE_USERNAME', message: '该登录账号已存在' }, 409);
    }

    const nowIso = clock.nowIso();
    const res = db
      .prepare(`
        INSERT INTO users (
          username, password_hash, display_name, role, title,
          office_phone, mobile_phone, ab_partner, active, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
      `)
      .run(
        data.username,
        hashPassword(data.password),
        data.displayName,
        data.role,
        data.title,
        data.officePhone,
        data.mobilePhone,
        data.abPartner,
        nowIso,
        nowIso,
      );

    const created = db
      .prepare('SELECT * FROM users WHERE id = ?')
      .get(Number(res.lastInsertRowid)) as unknown as UserRow;
    return c.json({ user: toPublicUser(created) }, 201);
  });

  router.patch('/:id', requireAdmin, async (c) => {
    const id = Number(c.req.param('id'));
    const existing = db
      .prepare('SELECT * FROM users WHERE id = ?')
      .get(id) as unknown as UserRow | undefined;
    if (!existing) {
      return c.json({ error: 'NOT_FOUND', message: '人员账号不存在' }, 404);
    }

    const raw = await c.req.json().catch(() => null);
    const parsed = updateUserSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json(
        { error: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? '参数无效' },
        400,
      );
    }

    const data = parsed.data;
    const nextRole = data.role ?? existing.role;
    const nextActive = data.active === undefined ? existing.active : data.active ? 1 : 0;

    // Guard against removing the last active admin
    if (existing.role === 'admin' && existing.active === 1 && (nextRole !== 'admin' || nextActive === 0)) {
      const otherAdmins = (
        db
          .prepare("SELECT COUNT(*) AS cnt FROM users WHERE role = 'admin' AND active = 1 AND id != ?")
          .get(id) as unknown as { cnt: number }
      ).cnt;
      if (Number(otherAdmins) === 0) {
        return c.json(
          { error: 'LAST_ADMIN', message: '系统至少保留一名启用中的管理员账号' },
          400,
        );
      }
    }

    let nextOpenid = existing.wechat_openid;
    if (data.wechatOpenid !== undefined) {
      const cleaned = data.wechatOpenid?.trim() || null;
      if (cleaned) {
        const dupOpenid = db
          .prepare('SELECT id FROM users WHERE wechat_openid = ? AND id != ?')
          .get(cleaned, id) as { id: number } | undefined;
        if (dupOpenid) {
          return c.json({ error: 'DUPLICATE_OPENID', message: '该微信 OpenID 已被其他账号绑定' }, 409);
        }
      }
      nextOpenid = cleaned;
    }

    const nowIso = clock.nowIso();
    db.prepare(`
      UPDATE users SET
        display_name = ?,
        role = ?,
        title = ?,
        office_phone = ?,
        mobile_phone = ?,
        ab_partner = ?,
        wechat_openid = ?,
        active = ?,
        updated_at = ?
      WHERE id = ?
    `).run(
      data.displayName ?? existing.display_name,
      nextRole,
      data.title ?? existing.title,
      data.officePhone ?? existing.office_phone,
      data.mobilePhone ?? existing.mobile_phone,
      data.abPartner ?? existing.ab_partner,
      nextOpenid,
      nextActive,
      nowIso,
      id,
    );

    if (nextActive === 0) {
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
    }

    const updated = db
      .prepare('SELECT * FROM users WHERE id = ?')
      .get(id) as unknown as UserRow;
    return c.json({ user: toPublicUser(updated) });
  });

  router.post('/:id/reset-password', requireAdmin, async (c) => {
    const id = Number(c.req.param('id'));
    const existing = db.prepare('SELECT id FROM users WHERE id = ?').get(id) as
      | { id: number }
      | undefined;
    if (!existing) {
      return c.json({ error: 'NOT_FOUND', message: '人员账号不存在' }, 404);
    }

    const raw = await c.req.json().catch(() => null);
    const parsed = resetPasswordSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json(
        { error: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? '密码无效' },
        400,
      );
    }

    db.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?').run(
      hashPassword(parsed.data.password),
      clock.nowIso(),
      id,
    );
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);

    return c.json({ ok: true });
  });

  return router;
}
