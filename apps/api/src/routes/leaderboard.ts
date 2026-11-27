import { Hono } from 'hono';
import type {
  CheerResponse,
  LeaderboardEntry,
  LeaderboardPeriod,
  LeaderboardResponse,
} from '@yesword/shared';
import { runInTransaction } from '../db/index.js';
import { computeStreakInfo, toPlainRow, toPlainRows } from '../db/queries.js';
import { createRequireAuth } from '../middleware/auth.js';
import type { AppBindings, AppDeps } from '../types.js';
import { addDaysToDateKey, toDateKey } from '../utils/date.js';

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
  const timeZone = config.timezone;

  app.use('*', requireAuth);

  app.get('/', (c) => {
    const userId = c.get('userId');
    const rawPeriod = (c.req.query('period') ?? 'today').trim();
    if (!VALID_PERIODS.has(rawPeriod as LeaderboardPeriod)) {
      return c.json({ error: '排行榜维度仅支持 today / week / streak / mastered' }, 400);
    }
    const period = rawPeriod as LeaderboardPeriod;

    const now = new Date();
    const todayKey = toDateKey(now, timeZone);
    const weekStartKey = addDaysToDateKey(todayKey, -6);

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

    const totalCheerRows = toPlainRows(
      db
        .prepare('SELECT to_user_id, COUNT(*) AS cnt FROM leaderboard_cheers GROUP BY to_user_id')
        .all()
    );
    const cheerCountByUser = new Map<string, number>();
    for (const r of totalCheerRows) {
      cheerCountByUser.set(String(r.to_user_id), Number(r.cnt ?? 0));
    }

    const myTodayCheerRows = toPlainRows(
      db
        .prepare('SELECT to_user_id FROM leaderboard_cheers WHERE from_user_id = ? AND date = ?')
        .all(userId, todayKey)
    );
    const cheeredTodaySet = new Set<string>(myTodayCheerRows.map((r) => String(r.to_user_id)));

    const enriched = userRows.map((row) => {
      const uid = String(row.id);
      const { streakDays } = computeStreakInfo(db, uid, now, timeZone);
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
        cheersCount: cheerCountByUser.get(uid) ?? 0,
        cheeredByMe: cheeredTodaySet.has(uid),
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
      cheersCount: item.cheersCount,
      cheeredByMe: item.cheeredByMe,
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

  app.post('/:targetUserId/cheer', (c) => {
    const userId = c.get('userId');
    const targetUserId = c.req.param('targetUserId');

    if (targetUserId === userId) {
      return c.json({ error: '不能给自己点赞加油哦' }, 400);
    }

    const targetExists = db.prepare('SELECT id FROM users WHERE id = ?').get(targetUserId);
    if (!targetExists) {
      return c.json({ error: '用户不存在' }, 404);
    }

    const now = new Date();
    const todayKey = toDateKey(now, timeZone);

    const result: CheerResponse = runInTransaction(db, () => {
      const existing = db
        .prepare(
          'SELECT 1 FROM leaderboard_cheers WHERE from_user_id = ? AND to_user_id = ? AND date = ?'
        )
        .get(userId, targetUserId, todayKey);

      let cheeredByMe: boolean;
      if (existing) {
        db.prepare(
          'DELETE FROM leaderboard_cheers WHERE from_user_id = ? AND to_user_id = ? AND date = ?'
        ).run(userId, targetUserId, todayKey);
        cheeredByMe = false;
      } else {
        db.prepare(
          'INSERT INTO leaderboard_cheers (from_user_id, to_user_id, date, created_at) VALUES (?, ?, ?, ?)'
        ).run(userId, targetUserId, todayKey, now.toISOString());
        cheeredByMe = true;
      }

      const countRow = toPlainRow(
        db
          .prepare('SELECT COUNT(*) AS cnt FROM leaderboard_cheers WHERE to_user_id = ?')
          .get(targetUserId)
      );

      return {
        targetUserId,
        cheersCount: Number(countRow?.cnt ?? 0),
        cheeredByMe,
      };
    });

    return c.json(result);
  });

  return app;
}
