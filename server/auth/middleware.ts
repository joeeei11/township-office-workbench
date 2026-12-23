import type { Context, MiddlewareHandler } from 'hono';
import type { AppDb } from '../db/client.js';
import type { UserRow } from '../db/schema.js';
import { toPublicUser } from '../db/seed.js';
import type { Clock } from '../clock.js';
import type { PublicUser } from '../../shared/types.js';

export interface AppVariables {
  user: PublicUser;
  sessionToken: string;
}

export interface AppEnv {
  Variables: AppVariables;
}

export function extractBearerToken(c: Context): string | null {
  const auth = c.req.header('Authorization');
  if (auth && auth.startsWith('Bearer ')) {
    const token = auth.slice('Bearer '.length).trim();
    if (token) return token;
  }
  const queryToken = c.req.query('token')?.trim();
  if (queryToken) return queryToken;
  return null;
}

export function createRequireAuth(db: AppDb, clock: Clock): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const token = extractBearerToken(c);
    if (!token) {
      return c.json({ error: 'UNAUTHORIZED', message: '请先登录' }, 401);
    }

    const nowIso = clock.nowIso();
    const row = db
      .prepare(`
        SELECT s.token AS session_token, u.*
        FROM sessions s
        INNER JOIN users u ON s.user_id = u.id
        WHERE s.token = ? AND s.expires_at > ?
      `)
      .get(token, nowIso) as (UserRow & { session_token: string }) | undefined;

    if (!row || row.active !== 1) {
      return c.json({ error: 'UNAUTHORIZED', message: '登录状态已失效，请重新登录' }, 401);
    }

    c.set('user', toPublicUser(row));
    c.set('sessionToken', row.session_token);
    await next();
  };
}

export const requireAdmin: MiddlewareHandler<AppEnv> = async (c, next) => {
  const user = c.get('user');
  if (!user || user.role !== 'admin') {
    return c.json({ error: 'FORBIDDEN', message: '仅管理员可执行此操作' }, 403);
  }
  await next();
};
