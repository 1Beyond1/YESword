import { randomUUID } from 'node:crypto';
import { Hono } from 'hono';
import {
  changePasswordSchema,
  DEFAULT_USER_SETTINGS,
  loginSchema,
  registerSchema,
  updateSettingsSchema,
  type AuthResponse,
  type UserSettings,
} from '@yesword/shared';
import { getUserProfileById, rowToUserProfile, toPlainRow } from '../db/queries.js';
import {
  createRequireAuth,
  hashPassword,
  signToken,
  verifyPassword,
} from '../middleware/auth.js';
import { createRateLimiter } from '../middleware/rateLimit.js';
import type { AppBindings, AppDeps } from '../types.js';

const AVATAR_PALETTE = [
  '#5F7A61',
  '#C96F4B',
  '#4E7A8E',
  '#8B6F9C',
  '#B5893E',
  '#6E8B74',
  '#A65E4E',
  '#52796F',
] as const;

function pickAvatarColor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return AVATAR_PALETTE[hash % AVATAR_PALETTE.length];
}

async function readJsonBody(c: {
  req: { json: () => Promise<unknown> };
}): Promise<{ ok: true; data: unknown } | { ok: false }> {
  try {
    const data = await c.req.json();
    return { ok: true, data };
  } catch {
    return { ok: false };
  }
}

export function createAuthRoutes({ db, config }: AppDeps): Hono<AppBindings> {
  const app = new Hono<AppBindings>();
  const requireAuth = createRequireAuth(db, config.jwtSecret);

  const registerLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    maxRequests: 25,
    keyPrefix: 'auth-register',
    disabled: !config.enableRateLimit,
  });

  const loginLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    maxRequests: 25,
    keyPrefix: 'auth-login',
    disabled: !config.enableRateLimit,
  });

  app.post('/register', registerLimiter, async (c) => {
    const raw = await readJsonBody(c);
    if (!raw.ok) {
      return c.json({ error: '请求体 JSON 格式无效' }, 400);
    }

    const parsed = registerSchema.safeParse(raw.data);
    if (!parsed.success) {
      return c.json(
        {
          error: parsed.error.issues[0]?.message ?? '注册信息填写有误',
          details: parsed.error.flatten(),
        },
        400
      );
    }

    const { username, email, password, displayName, inviteCode } = parsed.data;

    if (config.inviteCode && inviteCode !== config.inviteCode) {
      return c.json({ error: '邀请码无效，请向管理员确认' }, 403);
    }

    const existingUsername = db
      .prepare('SELECT id FROM users WHERE LOWER(username) = LOWER(?)')
      .get(username);
    if (existingUsername) {
      return c.json({ error: '该用户名已被注册' }, 409);
    }

    const existingEmail = db
      .prepare('SELECT id FROM users WHERE LOWER(email) = LOWER(?)')
      .get(email);
    if (existingEmail) {
      return c.json({ error: '该邮箱已被注册' }, 409);
    }

    const userId = randomUUID();
    const nowIso = new Date().toISOString();
    const resolvedDisplayName = displayName && displayName.length > 0 ? displayName : username;
    const avatarColor = pickAvatarColor(username);
    const passwordHash = hashPassword(password);

    db.prepare(`
      INSERT INTO users (
        id, username, email, password_hash, display_name, bio,
        avatar_color, active_deck_id, settings_json, created_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      userId,
      username,
      email.toLowerCase(),
      passwordHash,
      resolvedDisplayName,
      '',
      avatarColor,
      'deck-ielts',
      JSON.stringify(DEFAULT_USER_SETTINGS),
      nowIso
    );

    const user = getUserProfileById(db, userId);
    if (!user) {
      return c.json({ error: '创建账号失败' }, 500);
    }

    const token = await signToken(userId, config.jwtSecret);
    const payload: AuthResponse = { token, user };
    return c.json(payload, 201);
  });

  app.post('/login', loginLimiter, async (c) => {
    const raw = await readJsonBody(c);
    if (!raw.ok) {
      return c.json({ error: '请求体 JSON 格式无效' }, 400);
    }

    const parsed = loginSchema.safeParse(raw.data);
    if (!parsed.success) {
      return c.json(
        {
          error: parsed.error.issues[0]?.message ?? '请填写账号和密码',
        },
        400
      );
    }

    const { account, password } = parsed.data;
    const row = toPlainRow(
      db
        .prepare(
          'SELECT * FROM users WHERE LOWER(email) = LOWER(?) OR LOWER(username) = LOWER(?)'
        )
        .get(account, account)
    );

    if (!row || !verifyPassword(password, String(row.password_hash))) {
      return c.json({ error: '账号或密码不正确' }, 401);
    }

    const user = rowToUserProfile(row);
    const token = await signToken(user.id, config.jwtSecret);
    const payload: AuthResponse = { token, user };
    return c.json(payload, 200);
  });

  app.get('/me', requireAuth, (c) => {
    const userId = c.get('userId');
    const user = getUserProfileById(db, userId);
    if (!user) {
      return c.json({ error: '用户不存在' }, 404);
    }
    return c.json({ user });
  });

  app.patch('/me', requireAuth, async (c) => {
    const userId = c.get('userId');
    const current = getUserProfileById(db, userId);
    if (!current) {
      return c.json({ error: '用户不存在' }, 404);
    }

    const raw = await readJsonBody(c);
    if (!raw.ok) {
      return c.json({ error: '请求体 JSON 格式无效' }, 400);
    }

    const parsed = updateSettingsSchema.safeParse(raw.data);
    if (!parsed.success) {
      return c.json(
        {
          error: parsed.error.issues[0]?.message ?? '设置参数无效',
          details: parsed.error.flatten(),
        },
        400
      );
    }

    const data = parsed.data;
    let nextActiveDeckId = current.activeDeckId;
    if (data.activeDeckId !== undefined) {
      const deckExists = db
        .prepare('SELECT id FROM decks WHERE id = ?')
        .get(data.activeDeckId);
      if (!deckExists) {
        return c.json({ error: '所选词书不存在' }, 404);
      }
      nextActiveDeckId = data.activeDeckId;
    }

    const nextDisplayName = data.displayName ?? current.displayName;
    const nextBio = data.bio ?? current.bio;
    const nextSettings: UserSettings = {
      ...current.settings,
      ...(data.settings ?? {}),
      appearance: {
        ...current.settings.appearance,
        ...(data.settings?.appearance ?? {}),
      },
    };

    db.prepare(`
      UPDATE users
      SET display_name = ?, bio = ?, active_deck_id = ?, settings_json = ?
      WHERE id = ?
    `).run(
      nextDisplayName,
      nextBio,
      nextActiveDeckId,
      JSON.stringify(nextSettings),
      userId
    );

    const updated = getUserProfileById(db, userId);
    return c.json({ user: updated });
  });

  app.post('/password', requireAuth, async (c) => {
    const userId = c.get('userId');
    const raw = await readJsonBody(c);
    if (!raw.ok) {
      return c.json({ error: '请求体 JSON 格式无效' }, 400);
    }

    const parsed = changePasswordSchema.safeParse(raw.data);
    if (!parsed.success) {
      return c.json(
        {
          error: parsed.error.issues[0]?.message ?? '密码参数无效',
          details: parsed.error.flatten(),
        },
        400
      );
    }

    const row = toPlainRow(
      db.prepare('SELECT username, password_hash FROM users WHERE id = ?').get(userId)
    );
    if (!row) {
      return c.json({ error: '用户不存在' }, 404);
    }

    if (String(row.username).toLowerCase() === 'demo') {
      return c.json({ error: '内置演示账号不支持修改密码，请注册个人账号使用' }, 403);
    }

    if (!verifyPassword(parsed.data.currentPassword, String(row.password_hash))) {
      return c.json({ error: '当前密码不正确' }, 401);
    }

    const nextHash = hashPassword(parsed.data.newPassword);
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(nextHash, userId);

    return c.json({ ok: true });
  });

  return app;
}
