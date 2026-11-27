import { Hono } from 'hono';
import type { ForecastDay, HeatmapDay, StatsOverviewResponse } from '@yesword/shared';
import { DAILY_QUOTES } from '../data/quotes.js';
import {
  computeStreakInfo,
  getTodayCheckIn,
  getUserProfileById,
  toPlainRow,
  toPlainRows,
} from '../db/queries.js';
import { createRequireAuth } from '../middleware/auth.js';
import type { AppBindings, AppDeps } from '../types.js';
import {
  addDays,
  endOfDay,
  getDayOfYear,
  getForecastLabel,
  getLastNDaysKeys,
  toDateKey,
} from '../utils/date.js';

function countToHeatmapLevel(count: number): 0 | 1 | 2 | 3 | 4 {
  if (count <= 0) return 0;
  if (count <= 10) return 1;
  if (count <= 25) return 2;
  if (count <= 45) return 3;
  return 4;
}

export function createStatsRoutes({ db, config }: AppDeps): Hono<AppBindings> {
  const app = new Hono<AppBindings>();
  const requireAuth = createRequireAuth(db, config.jwtSecret);

  app.use('*', requireAuth);

  app.get('/overview', (c) => {
    const userId = c.get('userId');
    const user = getUserProfileById(db, userId);
    if (!user) {
      return c.json({ error: '用户不存在' }, 404);
    }

    const now = new Date();
    const { streakDays, longestStreak, totalCheckInDays } = computeStreakInfo(db, userId, now);
    const today = getTodayCheckIn(db, userId, now);

    const progressTotals = toPlainRow(
      db
        .prepare(
          `
          SELECT
            SUM(CASE WHEN state != 'new' THEN 1 ELSE 0 END) AS total_learned,
            SUM(CASE WHEN is_mastered = 1 THEN 1 ELSE 0 END) AS total_mastered
          FROM user_word_progress
          WHERE user_id = ?
        `
        )
        .get(userId)
    );
    const totalLearned = Number(progressTotals?.total_learned ?? 0);
    const totalMastered = Number(progressTotals?.total_mastered ?? 0);

    const checkinTotals = toPlainRow(
      db
        .prepare(
          'SELECT COALESCE(SUM(reviewed_count), 0) AS total_reviews FROM daily_checkins WHERE user_id = ?'
        )
        .get(userId)
    );
    const reviewStats = toPlainRow(
      db
        .prepare(
          `
          SELECT
            COUNT(*) AS log_count,
            SUM(CASE WHEN rating != 'again' THEN 1 ELSE 0 END) AS retained_count
          FROM review_logs
          WHERE user_id = ?
        `
        )
        .get(userId)
    );

    const logCount = Number(reviewStats?.log_count ?? 0);
    const retainedCount = Number(reviewStats?.retained_count ?? 0);
    const totalReviews = Math.max(Number(checkinTotals?.total_reviews ?? 0), logCount);
    const retentionRate = logCount > 0 ? Math.round((retainedCount / logCount) * 100) : 0;

    // 112-day heatmap ending today
    const dateKeys = getLastNDaysKeys(112, now);
    const earliestKey = dateKeys[0];
    const checkinRows = toPlainRows(
      db
        .prepare(
          `
          SELECT date, reviewed_count, new_count
          FROM daily_checkins
          WHERE user_id = ? AND date >= ?
        `
        )
        .all(userId, earliestKey)
    );

    const checkinMap = new Map<string, { reviewed: number; newCount: number }>();
    for (const row of checkinRows) {
      checkinMap.set(String(row.date), {
        reviewed: Number(row.reviewed_count ?? 0),
        newCount: Number(row.new_count ?? 0),
      });
    }

    const heatmap: HeatmapDay[] = dateKeys.map((date) => {
      const entry = checkinMap.get(date);
      const count = entry?.reviewed ?? 0;
      const newCount = entry?.newCount ?? 0;
      const reviewCount = Math.max(0, count - newCount);
      return {
        date,
        count,
        newCount,
        reviewCount,
        level: countToHeatmapLevel(count),
      };
    });

    // 7-day FSRS due forecast (day 0 = overdue + due today; days 1..6 = scheduled each day)
    const forecast: ForecastDay[] = [];
    const dueUpToStmt = db.prepare(
      `
      SELECT COUNT(*) AS cnt
      FROM user_word_progress
      WHERE user_id = ? AND state != 'new' AND due_at <= ?
    `
    );
    const dueWindowStmt = db.prepare(
      `
      SELECT COUNT(*) AS cnt
      FROM user_word_progress
      WHERE user_id = ? AND state != 'new' AND due_at > ? AND due_at <= ?
    `
    );

    let prevEndIso = '';
    for (let offset = 0; offset < 7; offset += 1) {
      const targetDate = addDays(now, offset);
      const dayEndIso = endOfDay(targetDate).toISOString();
      const row =
        offset === 0
          ? toPlainRow(dueUpToStmt.get(userId, dayEndIso))
          : toPlainRow(dueWindowStmt.get(userId, prevEndIso, dayEndIso));
      forecast.push({
        date: toDateKey(targetDate),
        label: getForecastLabel(offset, targetDate),
        dueCount: Number(row?.cnt ?? 0),
      });
      prevEndIso = dayEndIso;
    }

    // Mastery breakdown for the user's active deck
    const deckTotalRow = toPlainRow(
      db.prepare('SELECT COUNT(*) AS cnt FROM words WHERE deck_id = ?').get(user.activeDeckId)
    );
    const deckTotalWords = Number(deckTotalRow?.cnt ?? 0);

    const deckBreakdownRow = toPlainRow(
      db
        .prepare(
          `
          SELECT
            SUM(CASE WHEN p.is_mastered = 1 THEN 1 ELSE 0 END) AS mastered_cnt,
            SUM(CASE WHEN p.is_mastered = 0 AND p.state = 'review' THEN 1 ELSE 0 END) AS review_cnt,
            SUM(CASE WHEN p.is_mastered = 0 AND p.state IN ('learning', 'relearning') THEN 1 ELSE 0 END) AS learning_cnt
          FROM words w
          INNER JOIN user_word_progress p ON p.word_id = w.id AND p.user_id = ?
          WHERE w.deck_id = ?
        `
        )
        .get(userId, user.activeDeckId)
    );

    const masteredCount = Number(deckBreakdownRow?.mastered_cnt ?? 0);
    const reviewCount = Number(deckBreakdownRow?.review_cnt ?? 0);
    const learningCount = Number(deckBreakdownRow?.learning_cnt ?? 0);
    const newCount = Math.max(0, deckTotalWords - masteredCount - reviewCount - learningCount);

    const todayMinutes =
      today.durationMs > 0
        ? Math.max(1, Math.round(today.durationMs / 60_000))
        : today.reviewedCount > 0
          ? 1
          : 0;

    const dueTodayCount = forecast[0]?.dueCount ?? 0;
    const dailyGoalTarget =
      user.settings.dailyNewLimit + Math.min(dueTodayCount, user.settings.dailyReviewLimit);

    const quote = DAILY_QUOTES[getDayOfYear(now) % DAILY_QUOTES.length];

    const response: StatsOverviewResponse = {
      streakDays,
      longestStreak,
      totalCheckInDays,
      totalLearned,
      totalMastered,
      totalReviews,
      retentionRate,
      todayReviewed: today.reviewedCount,
      todayNewLearned: today.newCount,
      todayMinutes,
      dailyGoalTarget,
      heatmap,
      forecast,
      masteryBreakdown: {
        newCount,
        learningCount,
        reviewCount,
        masteredCount,
      },
      recentQuote: quote,
    };

    return c.json(response);
  });

  return app;
}
