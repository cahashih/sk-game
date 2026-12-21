import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export type AuthPlatform = 'vk' | 'yandex' | 'guest' | 'dev';

export interface SessionPayload {
  userId: string;
  platform: AuthPlatform;
  iat: number;
}

export function loadOrCreateSessionSecret(dataDir: string, envSecret?: string): string {
  if (envSecret && envSecret.trim().length >= 16) {
    return envSecret.trim();
  }
  if (dataDir === ':memory:') {
    return crypto.randomBytes(32).toString('hex');
  }
  try {
    fs.mkdirSync(dataDir, { recursive: true });
    const secretFile = path.join(dataDir, '.session_secret');
    if (fs.existsSync(secretFile)) {
      const existing = fs.readFileSync(secretFile, 'utf8').trim();
      if (existing.length >= 32) return existing;
    }
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(secretFile, generated, { mode: 0o600 });
    return generated;
  } catch {
    return crypto.randomBytes(32).toString('hex');
  }
}

export function verifyVkLaunchSignature(
  rawQuery: string,
  appSecret: string
): { valid: boolean; userId?: string } {
  if (!rawQuery || !appSecret) return { valid: false };
  try {
    const cleaned = rawQuery.startsWith('?') ? rawQuery.slice(1) : rawQuery;
    const params = new URLSearchParams(cleaned);
    const sign = params.get('sign');
    if (!sign) return { valid: false };

    const vkEntries: Array<[string, string]> = [];
    for (const [key, value] of params.entries()) {
      if (key.startsWith('vk_')) vkEntries.push([key, value]);
    }
    if (vkEntries.length === 0) return { valid: false };

    vkEntries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    const checkStr = vkEntries
      .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
      .join('&');

    const digest = crypto
      .createHmac('sha256', appSecret)
      .update(checkStr)
      .digest('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');

    const expectedBuf = Buffer.from(digest, 'utf8');
    const actualBuf = Buffer.from(sign, 'utf8');
    if (expectedBuf.length !== actualBuf.length) return { valid: false };
    if (!crypto.timingSafeEqual(expectedBuf, actualBuf)) return { valid: false };

    const vkUserId = params.get('vk_user_id');
    if (!vkUserId || !/^\d+$/.test(vkUserId)) return { valid: false };
    return { valid: true, userId: vkUserId };
  } catch {
    return { valid: false };
  }
}

export function signSessionToken(payload: SessionPayload, secret: string): string {
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifySessionToken(token: string | null | undefined, secret: string): SessionPayload | null {
  if (!token || typeof token !== 'string') return null;
  const dot = token.indexOf('.');
  if (dot <= 0) return null;
  const body = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  if (!body || !sig) return null;

  const expected = crypto.createHmac('sha256', secret).update(body).digest('base64url');
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(sig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as Partial<SessionPayload>;
    if (
      typeof parsed.userId !== 'string' ||
      !parsed.userId ||
      typeof parsed.platform !== 'string' ||
      typeof parsed.iat !== 'number'
    ) {
      return null;
    }
    return parsed as SessionPayload;
  } catch {
    return null;
  }
}

export function resolveSessionIdentity(opts: {
  rawVkQuery?: string;
  yandexUniqueId?: string;
  devUser?: string;
  existingToken?: string;
  displayName?: string;
  avatarUrl?: string;
  vkAppSecret?: string;
  allowDevBypass: boolean;
  sessionSecret: string;
}): { userId: string; platform: AuthPlatform; displayName: string; avatarUrl: string | null; token: string } {
  const displayName = (opts.displayName || 'Skater').trim().slice(0, 24) || 'Skater';
  const avatarUrl =
    opts.avatarUrl && /^https:\/\//i.test(opts.avatarUrl)
      ? opts.avatarUrl.slice(0, 256)
      : null;

  let userId: string | null = null;
  let platform: AuthPlatform = 'guest';

  if (opts.rawVkQuery && opts.vkAppSecret) {
    const vkCheck = verifyVkLaunchSignature(opts.rawVkQuery, opts.vkAppSecret);
    if (vkCheck.valid && vkCheck.userId) {
      userId = `vk_${vkCheck.userId}`;
      platform = 'vk';
    }
  }

  if (!userId && opts.yandexUniqueId && typeof opts.yandexUniqueId === 'string') {
    const clean = opts.yandexUniqueId.trim();
    if (clean.length >= 4 && clean.length <= 128) {
      const digest = crypto.createHash('sha256').update(clean).digest('hex').slice(0, 24);
      userId = `ya_${digest}`;
      platform = 'yandex';
    }
  }

  if (!userId && opts.allowDevBypass && opts.devUser) {
    const safeDev = opts.devUser.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24);
    if (safeDev) {
      userId = `dev_${safeDev}`;
      platform = 'dev';
    }
  }

  if (!userId && opts.existingToken) {
    const verified = verifySessionToken(opts.existingToken, opts.sessionSecret);
    if (verified) {
      userId = verified.userId;
      platform = verified.platform;
    }
  }

  if (!userId) {
    userId = `guest_${crypto.randomBytes(8).toString('hex')}`;
    platform = 'guest';
  }

  const token = signSessionToken({ userId, platform, iat: Date.now() }, opts.sessionSecret);
  return { userId, platform, displayName, avatarUrl, token };
}
