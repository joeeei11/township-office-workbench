import crypto from 'node:crypto';
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppDb } from '../db/client.js';
import type { UserRow } from '../db/schema.js';
import { toPublicUser } from '../db/seed.js';
import { verifyPassword } from '../auth/password.js';
import { createRequireAuth, type AppEnv } from '../auth/middleware.js';
import {
  consumeBindTicket,
  createBindTicket,
  HttpWechatAuthClient,
  WechatAuthError,
  type WechatAuthClient,
} from '../auth/wechat.js';
import type { Clock } from '../clock.js';

const SESSION_DAYS = 30;

const loginSchema = z.object({
  username: z.string().trim().min(1, '请输入账号'),
  password: z.string().min(1, '请输入密码'),
});

const wechatLoginSchema = z.object({
  code: z.string().trim().min(1, '缺少微信登录凭证 code'),
});

const wechatBindSchema = z.object({
  bindTicket: z.string().trim().min(1, '缺少微信绑定票据'),
  username: z.string().trim().min(1, '请输入账号'),
  password: z.string().min(1, '请输入密码'),
});

function issueSession(db: AppDb, clock: Clock, userId: number): { token: string; expiresAt: string } {
  const token = crypto.randomBytes(32).toString('hex');
  const createdAt = clock.now();
  const expiresAt = new Date(createdAt.getTime() + SESSION_DAYS * 24 * 60 * 60 * 1000).toISOString();
  db.prepare(
    'INSERT INTO sessions (token, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)',
  ).run(token, userId, expiresAt, createdAt.toISOString());
  return { token, expiresAt };
}

export function createAuthRoutes(
  db: AppDb,
  clock: Clock,
  wechatClient: WechatAuthClient = new HttpWechatAuthClient(),
): Hono<AppEnv> {
  const router = new Hono<AppEnv>();
  const requireAuth = createRequireAuth(db, clock);

  router.post('/login', async (c) => {
    const raw = await c.req.json().catch(() => null);
    const parsed = loginSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: 'VALIDATION_ERROR', message: '请输入正确的账号和密码' }, 400);
    }

    const { username, password } = parsed.data;
    const user = db
      .prepare('SELECT * FROM users WHERE username = ?')
      .get(username) as unknown as UserRow | undefined;
    if (!user || user.active !== 1 || !verifyPassword(password, user.password_hash)) {
      return c.json({ error: 'INVALID_CREDENTIALS', message: '账号或密码错误' }, 401);
    }

    const { token, expiresAt } = issueSession(db, clock, user.id);
    return c.json({
      token,
      expiresAt,
      user: toPublicUser(user),
    });
  });

  router.post('/logout', requireAuth, (c) => {
    const token = c.get('sessionToken');
    db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    return c.json({ ok: true });
  });

  router.get('/me', requireAuth, (c) => {
    return c.json({ user: c.get('user') });
  });

  router.post('/wechat', async (c) => {
    if (!wechatClient.isConfigured()) {
      return c.json(
        {
          error: 'WECHAT_NOT_CONFIGURED',
          message: '微信登录尚未配置 AppID/AppSecret，请先使用账号密码登录',
        },
        501,
      );
    }

    const raw = await c.req.json().catch(() => null);
    const parsed = wechatLoginSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json(
        { error: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? '参数无效' },
        400,
      );
    }

    try {
      const wx = await wechatClient.code2Session(parsed.data.code);
      const user = db
        .prepare('SELECT * FROM users WHERE wechat_openid = ?')
        .get(wx.openid) as unknown as UserRow | undefined;

      if (user) {
        if (user.active !== 1) {
          return c.json({ error: 'ACCOUNT_DISABLED', message: '该账号已停用，请联系管理员' }, 403);
        }
        const { token, expiresAt } = issueSession(db, clock, user.id);
        return c.json({
          status: 'authenticated' as const,
          token,
          expiresAt,
          user: toPublicUser(user),
        });
      }

      const { bindTicket, expiresAt } = createBindTicket(db, clock, wx.openid, wx.unionid ?? null);
      return c.json({
        status: 'unbound' as const,
        bindTicket,
        expiresAt,
      });
    } catch (err) {
      if (err instanceof WechatAuthError) {
        return c.json({ error: err.code, message: err.message }, err.status);
      }
      return c.json({ error: 'WECHAT_API_FAILED', message: '微信登录失败，请稍后重试' }, 502);
    }
  });

  router.post('/wechat/bind', async (c) => {
    const raw = await c.req.json().catch(() => null);
    const parsed = wechatBindSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json(
        { error: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? '绑定参数无效' },
        400,
      );
    }

    const { bindTicket, username, password } = parsed.data;
    const user = db
      .prepare('SELECT * FROM users WHERE username = ?')
      .get(username) as unknown as UserRow | undefined;
    if (!user || user.active !== 1 || !verifyPassword(password, user.password_hash)) {
      return c.json({ error: 'INVALID_CREDENTIALS', message: '账号或密码错误' }, 401);
    }

    const wx = consumeBindTicket(db, clock, bindTicket);
    if (!wx) {
      return c.json(
        { error: 'INVALID_BIND_TICKET', message: '绑定票据无效或已过期，请重新点击微信登录' },
        400,
      );
    }

    const existingOwner = db
      .prepare('SELECT id FROM users WHERE wechat_openid = ? AND id != ?')
      .get(wx.openid, user.id) as unknown as { id: number } | undefined;
    if (existingOwner) {
      return c.json(
        { error: 'DUPLICATE_OPENID', message: '该微信已绑定其他账号，请先解绑后再试' },
        409,
      );
    }

    db.prepare(
      'UPDATE users SET wechat_openid = ?, wechat_unionid = COALESCE(?, wechat_unionid), updated_at = ? WHERE id = ?',
    ).run(wx.openid, wx.unionid ?? null, clock.nowIso(), user.id);

    const updated = db
      .prepare('SELECT * FROM users WHERE id = ?')
      .get(user.id) as unknown as UserRow;
    const { token, expiresAt } = issueSession(db, clock, updated.id);
    return c.json({
      status: 'authenticated' as const,
      token,
      expiresAt,
      user: toPublicUser(updated),
    });
  });

  router.delete('/wechat/bind', requireAuth, (c) => {
    const user = c.get('user');
    db.prepare(
      'UPDATE users SET wechat_openid = NULL, wechat_unionid = NULL, updated_at = ? WHERE id = ?',
    ).run(clock.nowIso(), user.id);
    return c.json({ ok: true });
  });

  return router;
}
