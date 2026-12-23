import crypto from 'node:crypto';
import type { AppDb } from '../db/client.js';
import type { WechatBindTicketRow } from '../db/schema.js';
import type { Clock } from '../clock.js';

export const BIND_TICKET_TTL_MS = 5 * 60 * 1000; // 5 minutes

export interface WechatSessionResult {
  openid: string;
  unionid?: string | null;
}

export class WechatAuthError extends Error {
  readonly status: 400 | 501 | 502;
  readonly code: string;

  constructor(code: string, message: string, status: 400 | 501 | 502 = 502) {
    super(message);
    this.name = 'WechatAuthError';
    this.code = code;
    this.status = status;
  }
}

export interface WechatAuthClient {
  isConfigured(): boolean;
  code2Session(code: string): Promise<WechatSessionResult>;
}

export class HttpWechatAuthClient implements WechatAuthClient {
  private readonly appId: string;
  private readonly appSecret: string;

  constructor(
    appId = process.env.WECHAT_APPID ?? '',
    appSecret = process.env.WECHAT_APPSECRET ?? '',
  ) {
    this.appId = appId.trim();
    this.appSecret = appSecret.trim();
  }

  isConfigured(): boolean {
    return Boolean(this.appId && this.appSecret);
  }

  async code2Session(code: string): Promise<WechatSessionResult> {
    if (!this.isConfigured()) {
      throw new WechatAuthError(
        'WECHAT_NOT_CONFIGURED',
        '微信登录未配置，请设置 WECHAT_APPID 与 WECHAT_APPSECRET',
        501,
      );
    }

    const url = new URL('https://api.weixin.qq.com/sns/jscode2session');
    url.searchParams.set('appid', this.appId);
    url.searchParams.set('secret', this.appSecret);
    url.searchParams.set('js_code', code);
    url.searchParams.set('grant_type', 'authorization_code');

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    try {
      const res = await fetch(url.toString(), { signal: controller.signal });
      if (!res.ok) {
        throw new WechatAuthError('WECHAT_API_FAILED', `微信鉴权接口返回 HTTP ${res.status}`, 502);
      }
      const data = (await res.json()) as {
        openid?: string;
        unionid?: string;
        errcode?: number;
        errmsg?: string;
      };
      if (data.errcode || !data.openid) {
        throw new WechatAuthError(
          'WECHAT_CODE_INVALID',
          data.errmsg || '微信登录凭证无效或已过期',
          400,
        );
      }
      return { openid: data.openid, unionid: data.unionid ?? null };
    } catch (err) {
      if (err instanceof WechatAuthError) throw err;
      throw new WechatAuthError('WECHAT_API_FAILED', '微信鉴权服务连接失败', 502);
    } finally {
      clearTimeout(timer);
    }
  }
}

export function createBindTicket(
  db: AppDb,
  clock: Clock,
  openid: string,
  unionid: string | null = null,
): { bindTicket: string; expiresAt: string } {
  const bindTicket = crypto.randomBytes(24).toString('hex');
  const now = clock.now();
  const expiresAt = new Date(now.getTime() + BIND_TICKET_TTL_MS).toISOString();
  db.prepare(`
    INSERT INTO wechat_bind_tickets (ticket, openid, unionid, expires_at, used_at, created_at)
    VALUES (?, ?, ?, ?, NULL, ?)
  `).run(bindTicket, openid, unionid, expiresAt, now.toISOString());
  return { bindTicket, expiresAt };
}

export function consumeBindTicket(
  db: AppDb,
  clock: Clock,
  ticket: string,
): WechatSessionResult | null {
  const row = db
    .prepare('SELECT * FROM wechat_bind_tickets WHERE ticket = ?')
    .get(ticket) as unknown as WechatBindTicketRow | undefined;
  if (!row || row.used_at !== null) return null;
  if (row.expires_at <= clock.nowIso()) return null;

  const res = db
    .prepare('UPDATE wechat_bind_tickets SET used_at = ? WHERE ticket = ? AND used_at IS NULL')
    .run(clock.nowIso(), ticket);
  if (Number(res.changes) === 0) return null;

  return { openid: row.openid, unionid: row.unionid };
}
