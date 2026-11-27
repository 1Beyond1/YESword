import { Hono } from 'hono';
import type {
  LeaderboardEntry,
  LeaderboardPeriod,
  LeaderboardResponse,
} from '@yesword/shared';
import { computeStreakInfo, toPlainRows } from '../db/queries.js';
import { createRequireAuth } from '../middleware/auth.js';
import type { AppBindings, AppDeps } from '../types.js';
import { addDays, toDateKey } from '../utils/date.js';

const VALID_PERIODS = new Set<LeaderboardPeriod>(['today', 'week', 'streak', 'mastered']);

const PERIOD_UNITS: Record<LeaderboardPeriod, string> = {
  today: '词',
  week: '词',
  streak: '天',
  mastered: '词',
};

export function createLeaderboardRoutes({ db, config }: AppDeps): Hono<AppBindings> {
  const app = new Hono<AppBindings>();
  const requireAuth = createRequireAuth(db, config.jwtSecret);

  app.use('*', requireAuth);

  app.get('/', (c) => {
    const userId = c.get('userId');
    const rawPeriod = (c.req.query('period') ?? 'today').trim();
    if (!VALID_PERIODS.has(rawPeriod as LeaderboardPeriod)) {
      return c.json({ error: '排行榜维度仅支持 today / week / streak / mastered' }, 400);
    }
    const period = rawPeriod as LeaderboardPeriod;

    const now = new Date();
    const todayKey = toDateKey(now);
    const weekStartKey = toDateKey(addDays(now, -6));

    const userRows = toPlainRows(
      db
        .prepare(
          `
          SELECT
            u.id,
            u.username,
            u.display_name,
            u.bio,
            u.avatar_color,
            COALESCE((
              SELECT dc.reviewed_count
              FROM daily_checkins dc
              WHERE dc.user_id = u.id AND dc.date = ?
            ), 0) AS today_score,
            COALESCE((
              SELECT SUM(dc.reviewed_count)
              FROM daily_checkins dc
              WHERE dc.user_id = u.id AND dc.date >= ? AND dc.date <= ?
            ), 0) AS week_score,
            COALESCE((
              SELECT SUM(CASE WHEN p.is_mastered = 1 THEN 1 ELSE 0 END)
              FROM user_word_progress p
              WHERE p.user_id = u.id
            ), 0) AS total_mastered,
            COALESCE((
              SELECT SUM(CASE WHEN p.state != 'new' THEN 1 ELSE 0 END)
              FROM user_word_progress p
              WHERE p.user_id = u.id
            ), 0) AS total_learned
          FROM users u
        `
        )
        .all(todayKey, weekStartKey, todayKey)
    );

    const enriched = userRows.map((row) => {
      const uid = String(row.id);
      const { streakDays } = computeStreakInfo(db, uid, now);
      const todayScore = Number(row.today_score ?? 0);
      const weekScore = Number(row.week_score ?? 0);
      const totalMastered = Number(row.total_mastered ?? 0);
      const totalLearned = Number(row.total_learned ?? 0);

      let score = todayScore;
      if (period === 'week') score = weekScore;
      else if (period === 'streak') score = streakDays;
      else if (period === 'mastered') score = totalMastered;

      return {
        userId: uid,
        username: String(row.username),
        displayName: String(row.display_name),
        bio: String(row.bio ?? ''),
        avatarColor: String(row.avatar_color),
        score,
        unit: PERIOD_UNITS[period],
        streakDays,
        totalMastered,
        totalLearned,
        isCurrentUser: uid === userId,
      };
    });

    enriched.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (b.totalMastered !== a.totalMastered) return b.totalMastered - a.totalMastered;
      if (b.streakDays !== a.streakDays) return b.streakDays - a.streakDays;
      if (b.totalLearned !== a.totalLearned) return b.totalLearned - a.totalLearned;
      return a.username.localeCompare(b.username);
    });

    const ranked: LeaderboardEntry[] = enriched.map((item, idx) => ({
      rank: idx + 1,
      userId: item.userId,
      displayName: item.displayName,
      username: item.username,
      bio: item.bio,
      avatarColor: item.avatarColor,
      score: item.score,
      unit: item.unit,
      streakDays: item.streakDays,
      totalMastered: item.totalMastered,
      isCurrentUser: item.isCurrentUser,
    }));

    const currentUserRank = ranked.find((entry) => entry.isCurrentUser) ?? null;

    const response: LeaderboardResponse = {
      period,
      entries: ranked.slice(0, 30),
      currentUserRank,
      updatedAt: now.toISOString(),
    };

    return c.json(response);
  });

  return app;
}
