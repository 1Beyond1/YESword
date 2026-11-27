import { Hono } from 'hono';
import type {
  ForecastDay,
  HeatmapDay,
  HourlyBucket,
  RatingBreakdown,
  RatingKey,
  RecentReviewItem,
  StatsOverviewResponse,
  StudyMode,
} from '@yesword/shared';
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
  addDaysToDateKey,
  endOfDayKeyInTimezone,
  getDayOfYear,
  getForecastLabel,
  getHourInTimezone,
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

function escapeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

const VALID_RATINGS = new Set<RatingKey>(['again', 'hard', 'good', 'easy']);
const VALID_MODES = new Set<StudyMode>(['card', 'spelling', 'listening']);

function toRatingKey(raw: unknown): RatingKey {
  const str = String(raw ?? '');
  return VALID_RATINGS.has(str as RatingKey) ? (str as RatingKey) : 'good';
}

function toStudyMode(raw: unknown): StudyMode {
  const str = String(raw ?? '');
  return VALID_MODES.has(str as StudyMode) ? (str as StudyMode) : 'card';
}

export function createStatsRoutes({ db, config }: AppDeps): Hono<AppBindings> {
  const app = new Hono<AppBindings>();
  const requireAuth = createRequireAuth(db, config.jwtSecret);
  const timeZone = config.timezone;

  app.use('*', requireAuth);

  app.get('/overview', (c) => {
    const userId = c.get('userId');
    const user = getUserProfileById(db, userId);
    if (!user) {
      return c.json({ error: '用户不存在' }, 404);
    }

    const now = new Date();
    const todayKey = toDateKey(now, timeZone);
    const { streakDays, longestStreak, totalCheckInDays } = computeStreakInfo(
      db,
      userId,
      now,
      timeZone
    );
    const today = getTodayCheckIn(db, userId, now, timeZone);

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

    // 112-day heatmap ending today in configured timezone
    const dateKeys = getLastNDaysKeys(112, now, timeZone);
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

    // 7-day FSRS due forecast using timezone-accurate end-of-day boundaries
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
      const targetKey = addDaysToDateKey(todayKey, offset);
      const dayEndIso = endOfDayKeyInTimezone(targetKey, timeZone).toISOString();
      const row =
        offset === 0
          ? toPlainRow(dueUpToStmt.get(userId, dayEndIso))
          : toPlainRow(dueWindowStmt.get(userId, prevEndIso, dayEndIso));
      forecast.push({
        date: targetKey,
        label: getForecastLabel(offset, targetKey, timeZone),
        dueCount: Number(row?.cnt ?? 0),
      });
      prevEndIso = dayEndIso;
    }

    // Mastery breakdown for the user's active deck (respecting private custom words)
    const deckTotalRow = toPlainRow(
      db
        .prepare(
          'SELECT COUNT(*) AS cnt FROM words WHERE deck_id = ? AND (owner_user_id IS NULL OR owner_user_id = ?)'
        )
        .get(user.activeDeckId, userId)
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
          FROM user_word_progress p
          INNER JOIN words w ON w.id = p.word_id
          WHERE p.user_id = ?
            AND w.deck_id = ?
            AND (w.owner_user_id IS NULL OR w.owner_user_id = ?)
        `
        )
        .get(userId, user.activeDeckId, userId)
    );

    const masteredCount = Number(deckBreakdownRow?.mastered_cnt ?? 0);
    const reviewCount = Number(deckBreakdownRow?.review_cnt ?? 0);
    const learningCount = Number(deckBreakdownRow?.learning_cnt ?? 0);
    const newCount = Math.max(0, deckTotalWords - masteredCount - reviewCount - learningCount);

    // Recent 12 reviews joined with words
    const recentRows = toPlainRows(
      db
        .prepare(
          `
          SELECT
            rl.id,
            rl.word_id,
            w.word,
            w.meaning_zh,
            w.pos,
            rl.rating,
            rl.mode,
            rl.reviewed_at
          FROM review_logs rl
          INNER JOIN words w ON w.id = rl.word_id
          WHERE rl.user_id = ?
          ORDER BY rl.reviewed_at DESC, rl.rowid DESC
          LIMIT 12
        `
        )
        .all(userId)
    );

    const recentReviews: RecentReviewItem[] = recentRows.map((row) => ({
      id: String(row.id),
      wordId: String(row.word_id),
      word: String(row.word),
      meaningZh: String(row.meaning_zh),
      pos: String(row.pos),
      rating: toRatingKey(row.rating),
      mode: toStudyMode(row.mode),
      reviewedAt: String(row.reviewed_at),
    }));

    // Last 30 days rating breakdown & 24-hour distribution in configured timezone
    const thirtyDaysAgoKey = addDaysToDateKey(todayKey, -29);
    const recent30Logs = toPlainRows(
      db
        .prepare(
          `
          SELECT rating, reviewed_at
          FROM review_logs
          WHERE user_id = ? AND review_date >= ?
        `
        )
        .all(userId, thirtyDaysAgoKey)
    );

    const ratingBreakdown: RatingBreakdown = {
      again: 0,
      hard: 0,
      good: 0,
      easy: 0,
    };
    const hourCounts = new Array<number>(24).fill(0);

    for (const log of recent30Logs) {
      const rating = toRatingKey(log.rating);
      ratingBreakdown[rating] += 1;

      const parsedDate = new Date(String(log.reviewed_at));
      if (!Number.isNaN(parsedDate.getTime())) {
        const h = getHourInTimezone(parsedDate, timeZone);
        hourCounts[h] += 1;
      }
    }

    const hourlyDistribution: HourlyBucket[] = hourCounts.map((count, hour) => ({
      hour,
      count,
    }));

    const todayMinutes =
      today.durationMs > 0
        ? Math.max(1, Math.round(today.durationMs / 60_000))
        : today.reviewedCount > 0
          ? 1
          : 0;

    const dueTodayCount = forecast[0]?.dueCount ?? 0;
    const dailyGoalTarget =
      user.settings.dailyNewLimit + Math.min(dueTodayCount, user.settings.dailyReviewLimit);

    const quote = DAILY_QUOTES[getDayOfYear(now, timeZone) % DAILY_QUOTES.length];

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
      recentReviews,
      ratingBreakdown,
      hourlyDistribution,
      timezone: timeZone,
    };

    return c.json(response);
  });

  // Vocabulary & learning backup export (CSV with UTF-8 BOM or JSON)
  app.get('/export', (c) => {
    const userId = c.get('userId');
    const user = getUserProfileById(db, userId);
    if (!user) {
      return c.json({ error: '用户不存在' }, 404);
    }

    const format = (c.req.query('format') ?? 'json').trim().toLowerCase();
    if (format !== 'json' && format !== 'csv') {
      return c.json({ error: '导出格式仅支持 json 或 csv' }, 400);
    }

    const now = new Date();
    const dateKey = toDateKey(now, timeZone);

    const wordRows = toPlainRows(
      db
        .prepare(
          `
          SELECT
            w.id AS word_id,
            w.deck_id,
            d.title AS deck_title,
            w.word,
            w.phonetic_us,
            w.phonetic_uk,
            w.pos,
            w.meaning_zh,
            p.state,
            p.stability,
            p.difficulty,
            p.reps,
            p.lapses,
            p.due_at,
            p.last_review_at,
            p.is_favorite,
            p.is_mastered,
            p.note
          FROM user_word_progress p
          INNER JOIN words w ON w.id = p.word_id
          LEFT JOIN decks d ON d.id = w.deck_id
          WHERE p.user_id = ?
          ORDER BY COALESCE(p.last_review_at, p.due_at) DESC, w.frequency_rank ASC
        `
        )
        .all(userId)
    );

    if (format === 'csv') {
      const headers = [
        'word',
        'phonetic_us',
        'pos',
        'meaning_zh',
        'state',
        'is_favorite',
        'is_mastered',
        'reps',
        'lapses',
        'stability_days',
        'due_at',
        'note',
      ];
      const lines = [headers.join(',')];
      for (const row of wordRows) {
        lines.push(
          [
            row.word,
            row.phonetic_us,
            row.pos,
            row.meaning_zh,
            row.state,
            Number(row.is_favorite ?? 0) === 1 ? 'true' : 'false',
            Number(row.is_mastered ?? 0) === 1 ? 'true' : 'false',
            Number(row.reps ?? 0),
            Number(row.lapses ?? 0),
            Number(row.stability ?? 0).toFixed(2),
            row.due_at,
            row.note ?? '',
          ]
            .map(escapeCsvCell)
            .join(',')
        );
      }

      const csvContent = `\uFEFF${lines.join('\r\n')}\r\n`;
      return new Response(csvContent, {
        status: 200,
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="yesword-vocabulary-${dateKey}.csv"`,
        },
      });
    }

    const dailyCheckins = toPlainRows(
      db
        .prepare(
          `
          SELECT date, reviewed_count, new_count, duration_ms
          FROM daily_checkins
          WHERE user_id = ?
          ORDER BY date DESC
        `
        )
        .all(userId)
    ).map((r) => ({
      date: String(r.date),
      reviewedCount: Number(r.reviewed_count ?? 0),
      newCount: Number(r.new_count ?? 0),
      durationMs: Number(r.duration_ms ?? 0),
    }));

    const words = wordRows.map((row) => ({
      wordId: String(row.word_id),
      deckId: String(row.deck_id),
      deckTitle: String(row.deck_title ?? ''),
      word: String(row.word),
      phoneticUs: String(row.phonetic_us),
      phoneticUk: String(row.phonetic_uk),
      pos: String(row.pos),
      meaningZh: String(row.meaning_zh),
      state: String(row.state),
      stabilityDays: Number(row.stability ?? 0),
      difficulty: Number(row.difficulty ?? 0),
      reps: Number(row.reps ?? 0),
      lapses: Number(row.lapses ?? 0),
      dueAt: String(row.due_at),
      lastReviewAt: row.last_review_at ? String(row.last_review_at) : null,
      isFavorite: Number(row.is_favorite ?? 0) === 1,
      isMastered: Number(row.is_mastered ?? 0) === 1,
      note: String(row.note ?? ''),
    }));

    const payload = {
      exportedAt: now.toISOString(),
      version: '0.3.0',
      user,
      words,
      dailyCheckins,
    };

    return new Response(JSON.stringify(payload, null, 2), {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename="yesword-backup-${dateKey}.json"`,
      },
    });
  });

  return app;
}
