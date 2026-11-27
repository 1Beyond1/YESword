import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { Hono } from 'hono';
import {
  computeNextFsrsState,
  progressToFsrsState,
  reviewBatchSchema,
  reviewSubmissionSchema,
  type PracticeDistractor,
  type PracticeItem,
  type PracticeSessionResponse,
  type ReviewResultResponse,
  type ReviewSubmission,
  type StudySessionResponse,
  type StudyWordItem,
  type UserWordProgressDTO,
} from '@yesword/shared';
import { runInTransaction } from '../db/index.js';
import {
  computeStreakInfo,
  getDeckSummaryById,
  getTodayCheckIn,
  getUserProfileById,
  joinedRowToStudyWordItem,
  rowToProgressDTO,
  toPlainRow,
  toPlainRows,
  WORD_PROGRESS_SELECT,
} from '../db/queries.js';
import { createRequireAuth } from '../middleware/auth.js';
import type { AppBindings, AppDeps } from '../types.js';
import { toDateKey } from '../utils/date.js';

function shuffleInPlace<T>(arr: T[]): T[] {
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function processSingleReview(
  db: DatabaseSync,
  userId: string,
  submission: ReviewSubmission,
  fallbackNow: Date
): ReviewResultResponse | { error: string; status: 404 } {
  const wordExists = db.prepare('SELECT id FROM words WHERE id = ?').get(submission.wordId);
  if (!wordExists) {
    return { error: `单词 ${submission.wordId} 不存在`, status: 404 };
  }

  const reviewTime = submission.clientReviewedAt
    ? new Date(submission.clientReviewedAt)
    : fallbackNow;
  const effectiveNow = Number.isNaN(reviewTime.getTime()) ? fallbackNow : reviewTime;
  const reviewDate = toDateKey(effectiveNow);
  const durationMs = Math.max(0, Math.floor(submission.durationMs ?? 0));

  const existingRow = toPlainRow(
    db
      .prepare('SELECT * FROM user_word_progress WHERE user_id = ? AND word_id = ?')
      .get(userId, submission.wordId)
  );
  const existingProgress = existingRow ? rowToProgressDTO(existingRow) : null;
  const isFavorite = existingProgress ? existingProgress.isFavorite : false;
  const wasNew = !existingProgress || existingProgress.state === 'new';

  const fsrsInput =
    existingProgress && existingProgress.state !== 'new'
      ? progressToFsrsState(existingProgress)
      : null;

  const { next, isMastered, intervals } = computeNextFsrsState(
    fsrsInput,
    submission.rating,
    effectiveNow
  );

  db.prepare(`
    INSERT INTO user_word_progress (
      user_id, word_id, state, stability, difficulty, elapsed_days,
      scheduled_days, reps, lapses, due_at, last_review_at, is_favorite, is_mastered
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id, word_id) DO UPDATE SET
      state = excluded.state,
      stability = excluded.stability,
      difficulty = excluded.difficulty,
      elapsed_days = excluded.elapsed_days,
      scheduled_days = excluded.scheduled_days,
      reps = excluded.reps,
      lapses = excluded.lapses,
      due_at = excluded.due_at,
      last_review_at = excluded.last_review_at,
      is_favorite = excluded.is_favorite,
      is_mastered = excluded.is_mastered
  `).run(
    userId,
    submission.wordId,
    next.state,
    next.stability,
    next.difficulty,
    next.elapsedDays,
    next.scheduledDays,
    next.reps,
    next.lapses,
    next.dueAt,
    next.lastReviewAt,
    isFavorite ? 1 : 0,
    isMastered ? 1 : 0
  );

  db.prepare(`
    INSERT INTO review_logs (
      id, user_id, word_id, rating, mode, is_new, duration_ms, reviewed_at, review_date
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    randomUUID(),
    userId,
    submission.wordId,
    submission.rating,
    submission.mode,
    wasNew ? 1 : 0,
    durationMs,
    effectiveNow.toISOString(),
    reviewDate
  );

  db.prepare(`
    INSERT INTO daily_checkins (user_id, date, reviewed_count, new_count, duration_ms)
    VALUES (?, ?, 1, ?, ?)
    ON CONFLICT(user_id, date) DO UPDATE SET
      reviewed_count = daily_checkins.reviewed_count + 1,
      new_count = daily_checkins.new_count + excluded.new_count,
      duration_ms = daily_checkins.duration_ms + excluded.duration_ms
  `).run(userId, reviewDate, wasNew ? 1 : 0, durationMs);

  const today = getTodayCheckIn(db, userId, fallbackNow);
  const { streakDays } = computeStreakInfo(db, userId, fallbackNow);

  const progress: UserWordProgressDTO = {
    wordId: submission.wordId,
    state: next.state,
    stability: next.stability,
    difficulty: next.difficulty,
    elapsedDays: next.elapsedDays,
    scheduledDays: next.scheduledDays,
    reps: next.reps,
    lapses: next.lapses,
    dueAt: next.dueAt,
    lastReviewAt: next.lastReviewAt,
    isFavorite,
    isMastered,
  };

  return {
    wordId: submission.wordId,
    progress,
    intervals,
    todayReviewed: today.reviewedCount,
    todayNewLearned: today.newCount,
    streakDays,
  };
}

export function createStudyRoutes({ db, config }: AppDeps): Hono<AppBindings> {
  const app = new Hono<AppBindings>();
  const requireAuth = createRequireAuth(db, config.jwtSecret);

  app.use('*', requireAuth);

  app.get('/session', (c) => {
    const userId = c.get('userId');
    const user = getUserProfileById(db, userId);
    if (!user) {
      return c.json({ error: '用户不存在' }, 404);
    }

    const deckId = (c.req.query('deckId') ?? '').trim() || user.activeDeckId;
    const now = new Date();
    const nowIso = now.toISOString();
    const deck = getDeckSummaryById(db, userId, deckId, user.activeDeckId, nowIso);
    if (!deck) {
      return c.json({ error: '词书不存在' }, 404);
    }

    const today = getTodayCheckIn(db, userId, now);
    const { streakDays } = computeStreakInfo(db, userId, now);

    const { dailyNewLimit, dailyReviewLimit } = user.settings;
    const extraNewRaw = c.req.query('extraNew');
    const hasExtraNew = extraNewRaw !== undefined && extraNewRaw !== '';
    const extraNewNum = hasExtraNew ? Number(extraNewRaw) : 0;

    const todayReviewOnly = Math.max(0, today.reviewedCount - today.newCount);
    const remainingReviews = Math.max(0, dailyReviewLimit - todayReviewOnly);
    const newAllowance =
      hasExtraNew && Number.isFinite(extraNewNum) && extraNewNum > 0
        ? Math.min(50, Math.floor(extraNewNum))
        : Math.max(0, dailyNewLimit - today.newCount);

    const totalDueRow = toPlainRow(
      db
        .prepare(
          `
          SELECT COUNT(*) AS cnt
          FROM words w
          INNER JOIN user_word_progress p ON p.word_id = w.id AND p.user_id = ?
          WHERE w.deck_id = ? AND p.state != 'new' AND p.due_at <= ?
        `
        )
        .get(userId, deckId, nowIso)
    );
    const totalDue = Number(totalDueRow?.cnt ?? 0);

    const dueRows =
      remainingReviews > 0
        ? toPlainRows(
            db
              .prepare(
                `
                SELECT ${WORD_PROGRESS_SELECT}
                FROM words w
                INNER JOIN user_word_progress p ON p.word_id = w.id AND p.user_id = ?
                WHERE w.deck_id = ? AND p.state != 'new' AND p.due_at <= ?
                ORDER BY p.due_at ASC
                LIMIT ?
              `
              )
              .all(userId, deckId, nowIso, remainingReviews)
          )
        : [];

    const newRows =
      newAllowance > 0
        ? toPlainRows(
            db
              .prepare(
                `
                SELECT ${WORD_PROGRESS_SELECT}
                FROM words w
                LEFT JOIN user_word_progress p ON p.word_id = w.id AND p.user_id = ?
                WHERE w.deck_id = ? AND (p.word_id IS NULL OR p.state = 'new')
                ORDER BY w.frequency_rank ASC
                LIMIT ?
              `
              )
              .all(userId, deckId, newAllowance)
          )
        : [];

    const queue: StudyWordItem[] = [
      ...dueRows.map((row) => joinedRowToStudyWordItem(row, now)),
      ...newRows.map((row) => joinedRowToStudyWordItem(row, now)),
    ];

    const response: StudySessionResponse = {
      deck,
      queue,
      todayReviewed: today.reviewedCount,
      todayNewLearned: today.newCount,
      dailyNewLimit,
      dailyReviewLimit,
      streakDays,
      totalDue,
    };
    return c.json(response);
  });

  app.post('/review', async (c) => {
    const userId = c.get('userId');
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: '请求体 JSON 格式无效' }, 400);
    }

    const parsed = reviewSubmissionSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        {
          error: parsed.error.issues[0]?.message ?? '复习提交参数无效',
          details: parsed.error.flatten(),
        },
        400
      );
    }

    const now = new Date();
    const outcome = runInTransaction(db, () =>
      processSingleReview(db, userId, parsed.data, now)
    );

    if ('error' in outcome) {
      return c.json({ error: outcome.error }, outcome.status);
    }
    return c.json(outcome);
  });

  app.post('/review/batch', async (c) => {
    const userId = c.get('userId');
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: '请求体 JSON 格式无效' }, 400);
    }

    const parsed = reviewBatchSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        {
          error: parsed.error.issues[0]?.message ?? '批量提交参数无效',
          details: parsed.error.flatten(),
        },
        400
      );
    }

    const now = new Date();
    const outcome = runInTransaction(db, () => {
      const results: ReviewResultResponse[] = [];
      for (const item of parsed.data.reviews) {
        const res = processSingleReview(db, userId, item, now);
        if ('error' in res) {
          throw Object.assign(new Error(res.error), { status: res.status });
        }
        results.push(res);
      }
      return results;
    });

    return c.json({ results: outcome });
  });

  app.get('/practice', (c) => {
    const userId = c.get('userId');
    const user = getUserProfileById(db, userId);
    if (!user) {
      return c.json({ error: '用户不存在' }, 404);
    }

    const modeParam = (c.req.query('mode') ?? 'listening').trim();
    if (modeParam !== 'spelling' && modeParam !== 'listening') {
      return c.json({ error: '练习模式仅支持 spelling 或 listening' }, 400);
    }

    const deckId = (c.req.query('deckId') ?? '').trim() || user.activeDeckId;
    const rawCount = Number(c.req.query('count') ?? 12);
    const count = Number.isFinite(rawCount)
      ? Math.min(30, Math.max(1, Math.floor(rawCount)))
      : 12;

    const deckRow = toPlainRow(db.prepare('SELECT id, title FROM decks WHERE id = ?').get(deckId));
    if (!deckRow) {
      return c.json({ error: '词书不存在' }, 404);
    }

    const now = new Date();
    const learnedRows = toPlainRows(
      db
        .prepare(
          `
          SELECT ${WORD_PROGRESS_SELECT}
          FROM words w
          INNER JOIN user_word_progress p ON p.word_id = w.id AND p.user_id = ?
          WHERE w.deck_id = ? AND p.state != 'new'
          ORDER BY RANDOM()
          LIMIT ?
        `
        )
        .all(userId, deckId, count)
    );

    const remaining = Math.max(0, count - learnedRows.length);
    const unseenRows =
      remaining > 0
        ? toPlainRows(
            db
              .prepare(
                `
                SELECT ${WORD_PROGRESS_SELECT}
                FROM words w
                LEFT JOIN user_word_progress p ON p.word_id = w.id AND p.user_id = ?
                WHERE w.deck_id = ? AND (p.word_id IS NULL OR p.state = 'new')
                ORDER BY w.frequency_rank ASC
                LIMIT ?
              `
              )
              .all(userId, deckId, remaining * 3)
          )
        : [];

    shuffleInPlace(unseenRows);
    const selectedRows = [...learnedRows, ...unseenRows.slice(0, remaining)];
    const selected = selectedRows.map((row) => joinedRowToStudyWordItem(row, now));

    // Fetch a compact distractor candidate pool directly via SQL (scales cleanly to 5,000+ word decks)
    const poolSize = Math.max(40, selected.length * 6);
    const distractorPool = toPlainRows(
      db
        .prepare(
          `
          SELECT id, word, meaning_zh, pos
          FROM words
          WHERE deck_id = ?
          ORDER BY RANDOM()
          LIMIT ?
        `
        )
        .all(deckId, poolSize)
    ).map((r) => ({
      wordId: String(r.id),
      word: String(r.word),
      meaningZh: String(r.meaning_zh),
      pos: String(r.pos),
    }));

    const items: PracticeItem[] = selected.map((target) => {
      const candidates = distractorPool.filter(
        (candidate) =>
          candidate.wordId !== target.id && candidate.meaningZh !== target.meaningZh
      );
      shuffleInPlace(candidates);

      const distractors: PracticeDistractor[] = [];
      const seenMeanings = new Set<string>([target.meaningZh]);
      for (const candidate of candidates) {
        if (distractors.length >= 3) break;
        if (seenMeanings.has(candidate.meaningZh)) continue;
        seenMeanings.add(candidate.meaningZh);
        distractors.push(candidate);
      }

      return {
        word: target,
        distractors,
      };
    });

    const response: PracticeSessionResponse = {
      mode: modeParam,
      deckTitle: String(deckRow.title),
      items,
    };
    return c.json(response);
  });

  return app;
}
