import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { MiddlewareHandler } from 'hono';
import { sign, verify } from 'hono/jwt';
import type { AppBindings } from '../types.js';

const SCRYPT_KEYLEN = 64;
const TOKEN_TTL_SECONDS = 30 * 24 * 60 * 60;

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex');
  const derived = scryptSync(password, salt, SCRYPT_KEYLEN).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;

  try {
    const expected = Buffer.from(keyHex, 'hex');
    if (expected.length !== SCRYPT_KEYLEN) return false;
    const actual = scryptSync(password, salt, SCRYPT_KEYLEN);
    return timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}

export async function signToken(userId: string, jwtSecret: string): Promise<string> {
  const nowSec = Math.floor(Date.now() / 1000);
  return sign(
    {
      sub: userId,
      iat: nowSec,
      exp: nowSec + TOKEN_TTL_SECONDS,
    },
    jwtSecret,
    'HS256'
  );
}

export async function verifyToken(
  token: string,
  jwtSecret: string
): Promise<{ sub: string } | null> {
  try {
    const payload = await verify(token, jwtSecret, 'HS256');
    if (typeof payload.sub !== 'string' || !payload.sub) {
      return null;
    }
    return { sub: payload.sub };
  } catch {
    return null;
  }
}

export function createRequireAuth(
  db: DatabaseSync,
  jwtSecret: string
): MiddlewareHandler<AppBindings> {
  const checkUserStmt = db.prepare('SELECT id FROM users WHERE id = ?');

  return async (c, next) => {
    const authHeader = c.req.header('Authorization') ?? '';
    if (!authHeader.startsWith('Bearer ')) {
      return c.json({ error: '请先登录' }, 401);
    }

    const token = authHeader.slice(7).trim();
    if (!token) {
      return c.json({ error: '登录凭证缺失' }, 401);
    }

    const payload = await verifyToken(token, jwtSecret);
    if (!payload) {
      return c.json({ error: '登录已过期，请重新登录' }, 401);
    }

    const exists = checkUserStmt.get(payload.sub);
    if (!exists) {
      return c.json({ error: '账号不存在，请重新登录' }, 401);
    }

    c.set('userId', payload.sub);
    await next();
  };
}
