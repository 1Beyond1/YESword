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
  type PracticeSource,
  type ReviewResultResponse,
  type ReviewSubmission,
  type StudySessionResponse,
  type StudyWordItem,
  type UndoReviewResponse,
  type UserWordProgressDTO,
} from '@yesword/shared';
import { runInTransaction } from '../db/index.js';
import {
  computeStreakInfo,
  getDeckSummaryById,
  getStudyWordItemById,
  getTodayCheckIn,
  getUserProfileById,
  joinedRowToStudyWordItem,
  rowToProgressDTO,
  safeParseJson,
  toPlainRow,
  toPlainRows,
  WORD_PROGRESS_SELECT,
} from '../db/queries.js';
import { createRequireAuth } from '../middleware/auth.js';
import type { AppBindings, AppDeps } from '../types.js';
import { toDateKey } from '../utils/date.js';

const MAX_CLIENT_REVIEW_SKEW_MS = 24 * 60 * 60 * 1000;
const UNDO_WINDOW_MS = 24 * 60 * 60 * 1000;
const VALID_PRACTICE_SOURCES = new Set<PracticeSource>(['deck', 'favorites', 'mistakes']);

function shuffleInPlace<T>(arr: T[]): T[] {
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function resolveEffectiveReviewTime(
  clientReviewedAt: string | undefined,
  fallbackNow: Date
): Date {
  if (!clientReviewedAt) return fallbackNow;
  const parsed = new Date(clientReviewedAt);
  if (Number.isNaN(parsed.getTime())) return fallbackNow;
  if (Math.abs(parsed.getTime() - fallbackNow.getTime()) > MAX_CLIENT_REVIEW_SKEW_MS) {
    return fallbackNow;
  }
  return parsed;
}

function processSingleReview(
  db: DatabaseSync,
  userId: string,
  submission: ReviewSubmission,
  fallbackNow: Date,
  timeZone: string
): ReviewResultResponse | { error: string; status: 404 } {
  const wordExists = db
    .prepare('SELECT id FROM words WHERE id = ? AND (owner_user_id IS NULL OR owner_user_id = ?)')
    .get(submission.wordId, userId);
  if (!wordExists) {
    return { error: `单词 ${submission.wordId} 不存在`, status: 404 };
  }

  const effectiveNow = resolveEffectiveReviewTime(submission.clientReviewedAt, fallbackNow);
  const reviewDate = toDateKey(effectiveNow, timeZone);
  const durationMs = Math.max(0, Math.floor(submission.durationMs ?? 0));

  const existingRow = toPlainRow(
    db
      .prepare('SELECT * FROM user_word_progress WHERE user_id = ? AND word_id = ?')
      .get(userId, submission.wordId)
  );
  const existingProgress = existingRow ? rowToProgressDTO(existingRow) : null;
  const isFavorite = existingProgress ? existingProgress.isFavorite : false;
  const note = existingProgress ? existingProgress.note : '';
  const wasNew = !existingProgress || existingProgress.state === 'new';

  const prevProgressJson = existingProgress ? JSON.stringify(existingProgress) : 'null';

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
      scheduled_days, reps, lapses, due_at, last_review_at, is_favorite, is_mastered, note
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
      is_mastered = excluded.is_mastered,
      note = excluded.note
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
    isMastered ? 1 : 0,
    note
  );

  db.prepare(`
    INSERT INTO review_logs (
      id, user_id, word_id, rating, mode, is_new, duration_ms, reviewed_at, review_date, prev_progress_json
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    randomUUID(),
    userId,
    submission.wordId,
    submission.rating,
    submission.mode,
    wasNew ? 1 : 0,
    durationMs,
    effectiveNow.toISOString(),
    reviewDate,
    prevProgressJson
  );

  db.prepare(`
    INSERT INTO daily_checkins (user_id, date, reviewed_count, new_count, duration_ms)
    VALUES (?, ?, 1, ?, ?)
    ON CONFLICT(user_id, date) DO UPDATE SET
      reviewed_count = daily_checkins.reviewed_count + 1,
      new_count = daily_checkins.new_count + excluded.new_count,
      duration_ms = daily_checkins.duration_ms + excluded.duration_ms
  `).run(userId, reviewDate, wasNew ? 1 : 0, durationMs);

  const today = getTodayCheckIn(db, userId, fallbackNow, timeZone);
  const { streakDays } = computeStreakInfo(db, userId, fallbackNow, timeZone);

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
    note,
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
  const timeZone = config.timezone;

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

    const today = getTodayCheckIn(db, userId, now, timeZone);
    const { streakDays } = computeStreakInfo(db, userId, now, timeZone);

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
          WHERE w.deck_id = ?
            AND (w.owner_user_id IS NULL OR w.owner_user_id = ?)
            AND p.state != 'new'
            AND p.due_at <= ?
        `
        )
        .get(userId, deckId, userId, nowIso)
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
                WHERE w.deck_id = ?
                  AND (w.owner_user_id IS NULL OR w.owner_user_id = ?)
                  AND p.state != 'new'
                  AND p.due_at <= ?
                ORDER BY p.due_at ASC
                LIMIT ?
              `
              )
              .all(userId, deckId, userId, nowIso, remainingReviews)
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
                WHERE w.deck_id = ?
                  AND (w.owner_user_id IS NULL OR w.owner_user_id = ?)
                  AND (p.word_id IS NULL OR p.state = 'new')
                ORDER BY w.frequency_rank ASC
                LIMIT ?
              `
              )
              .all(userId, deckId, userId, newAllowance)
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
      processSingleReview(db, userId, parsed.data, now, timeZone)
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
        const res = processSingleReview(db, userId, item, now, timeZone);
        if ('error' in res) {
          throw Object.assign(new Error(res.error), { status: res.status });
        }
        results.push(res);
      }
      return results;
    });

    return c.json({ results: outcome });
  });

  // True server-side undo of the most recent review within 24 hours
  app.post('/undo', (c) => {
    const userId = c.get('userId');
    const now = new Date();
    const cutoffIso = new Date(now.getTime() - UNDO_WINDOW_MS).toISOString();

    const lastLog = toPlainRow(
      db
        .prepare(
          `
          SELECT id, word_id, is_new, duration_ms, review_date, prev_progress_json
          FROM review_logs
          WHERE user_id = ? AND prev_progress_json IS NOT NULL AND reviewed_at >= ?
          ORDER BY reviewed_at DESC, rowid DESC
          LIMIT 1
        `
        )
        .get(userId, cutoffIso)
    );

    if (!lastLog) {
      return c.json({ error: '暂无可撤销的复习记录' }, 404);
    }

    const logId = String(lastLog.id);
    const wordId = String(lastLog.word_id);
    const isNew = Number(lastLog.is_new ?? 0);
    const durationMs = Number(lastLog.duration_ms ?? 0);
    const reviewDate = String(lastLog.review_date);
    const prevRaw = String(lastLog.prev_progress_json);

    runInTransaction(db, () => {
      const currentMeta = toPlainRow(
        db
          .prepare(
            'SELECT is_favorite, note FROM user_word_progress WHERE user_id = ? AND word_id = ?'
          )
          .get(userId, wordId)
      );
      const currentFav = Number(currentMeta?.is_favorite ?? 0) === 1;
      const currentNote = String(currentMeta?.note ?? '');

      if (prevRaw === 'null') {
        if (!currentFav && !currentNote) {
          db.prepare('DELETE FROM user_word_progress WHERE user_id = ? AND word_id = ?').run(
            userId,
            wordId
          );
        } else {
          db.prepare(`
            UPDATE user_word_progress
            SET state = 'new',
                stability = 0,
                difficulty = 0,
                elapsed_days = 0,
                scheduled_days = 0,
                reps = 0,
                lapses = 0,
                due_at = ?,
                last_review_at = NULL,
                is_mastered = 0,
                is_favorite = ?,
                note = ?
            WHERE user_id = ? AND word_id = ?
          `).run(now.toISOString(), currentFav ? 1 : 0, currentNote, userId, wordId);
        }
      } else {
        const snapshot = safeParseJson<UserWordProgressDTO | null>(prevRaw, null);
        if (snapshot) {
          db.prepare(`
            INSERT INTO user_word_progress (
              user_id, word_id, state, stability, difficulty, elapsed_days,
              scheduled_days, reps, lapses, due_at, last_review_at, is_favorite, is_mastered, note
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
              is_mastered = excluded.is_mastered,
              note = excluded.note
          `).run(
            userId,
            wordId,
            snapshot.state,
            snapshot.stability,
            snapshot.difficulty,
            snapshot.elapsedDays,
            snapshot.scheduledDays,
            snapshot.reps,
            snapshot.lapses,
            snapshot.dueAt,
            snapshot.lastReviewAt,
            currentFav ? 1 : 0,
            snapshot.isMastered ? 1 : 0,
            currentNote
          );
        }
      }

      db.prepare('DELETE FROM review_logs WHERE id = ?').run(logId);

      const checkin = toPlainRow(
        db
          .prepare(
            'SELECT reviewed_count, new_count, duration_ms FROM daily_checkins WHERE user_id = ? AND date = ?'
          )
          .get(userId, reviewDate)
      );
      if (checkin) {
        const nextReviewed = Math.max(0, Number(checkin.reviewed_count ?? 0) - 1);
        const nextNew = Math.max(0, Number(checkin.new_count ?? 0) - isNew);
        const nextDuration = Math.max(0, Number(checkin.duration_ms ?? 0) - durationMs);
        if (nextReviewed === 0) {
          db.prepare('DELETE FROM daily_checkins WHERE user_id = ? AND date = ?').run(
            userId,
            reviewDate
          );
        } else {
          db.prepare(
            'UPDATE daily_checkins SET reviewed_count = ?, new_count = ?, duration_ms = ? WHERE user_id = ? AND date = ?'
          ).run(nextReviewed, nextNew, nextDuration, userId, reviewDate);
        }
      }
    });

    const restoredWord = getStudyWordItemById(db, userId, wordId, now);
    if (!restoredWord) {
      return c.json({ error: '单词不存在' }, 404);
    }

    const today = getTodayCheckIn(db, userId, now, timeZone);
    const { streakDays } = computeStreakInfo(db, userId, now, timeZone);

    const response: UndoReviewResponse = {
      undoneWordId: wordId,
      word: restoredWord,
      todayReviewed: today.reviewedCount,
      todayNewLearned: today.newCount,
      streakDays,
    };
    return c.json(response);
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

    const sourceParam = (c.req.query('source') ?? 'deck').trim();
    if (!VALID_PRACTICE_SOURCES.has(sourceParam as PracticeSource)) {
      return c.json({ error: '练习词源仅支持 deck / favorites / mistakes' }, 400);
    }
    const source = sourceParam as PracticeSource;

    const rawCount = Number(c.req.query('count') ?? 12);
    const count = Number.isFinite(rawCount)
      ? Math.min(30, Math.max(1, Math.floor(rawCount)))
      : 12;

    const now = new Date();
    let deckTitle = '';
    let selectedRows: ReturnType<typeof toPlainRows> = [];
    let distractorDeckIds: string[] = [];

    if (source === 'deck') {
      const deckId = (c.req.query('deckId') ?? '').trim() || user.activeDeckId;
      const deckRow = toPlainRow(db.prepare('SELECT id, title FROM decks WHERE id = ?').get(deckId));
      if (!deckRow) {
        return c.json({ error: '词书不存在' }, 404);
      }
      deckTitle = String(deckRow.title);
      distractorDeckIds = [deckId];

      const learnedRows = toPlainRows(
        db
          .prepare(
            `
            SELECT ${WORD_PROGRESS_SELECT}
            FROM words w
            INNER JOIN user_word_progress p ON p.word_id = w.id AND p.user_id = ?
            WHERE w.deck_id = ?
              AND (w.owner_user_id IS NULL OR w.owner_user_id = ?)
              AND p.state != 'new'
            ORDER BY RANDOM()
            LIMIT ?
          `
          )
          .all(userId, deckId, userId, count)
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
                  WHERE w.deck_id = ?
                    AND (w.owner_user_id IS NULL OR w.owner_user_id = ?)
                    AND (p.word_id IS NULL OR p.state = 'new')
                  ORDER BY w.frequency_rank ASC
                  LIMIT ?
                `
                )
                .all(userId, deckId, userId, remaining * 3)
            )
          : [];

      shuffleInPlace(unseenRows);
      selectedRows = [...learnedRows, ...unseenRows.slice(0, remaining)];
    } else if (source === 'favorites') {
      deckTitle = '收藏生词本';
      selectedRows = toPlainRows(
        db
          .prepare(
            `
            SELECT ${WORD_PROGRESS_SELECT}
            FROM words w
            INNER JOIN user_word_progress p ON p.word_id = w.id AND p.user_id = ?
            WHERE p.is_favorite = 1 AND (w.owner_user_id IS NULL OR w.owner_user_id = ?)
            ORDER BY RANDOM()
            LIMIT ?
          `
          )
          .all(userId, userId, count)
      );
      distractorDeckIds = Array.from(new Set(selectedRows.map((r) => String(r.deck_id))));
    } else {
      deckTitle = '易错强化本';
      selectedRows = toPlainRows(
        db
          .prepare(
            `
            SELECT ${WORD_PROGRESS_SELECT}
            FROM words w
            INNER JOIN user_word_progress p ON p.word_id = w.id AND p.user_id = ?
            WHERE (w.owner_user_id IS NULL OR w.owner_user_id = ?)
              AND (
                p.lapses > 0
                OR p.state = 'relearning'
                OR EXISTS (
                  SELECT 1 FROM review_logs rl
                  WHERE rl.user_id = ? AND rl.word_id = w.id AND rl.rating IN ('again', 'hard')
                )
              )
            ORDER BY p.lapses DESC, p.difficulty DESC, RANDOM()
            LIMIT ?
          `
          )
          .all(userId, userId, userId, count)
      );
      distractorDeckIds = Array.from(new Set(selectedRows.map((r) => String(r.deck_id))));
    }

    const selected = selectedRows.map((row) => joinedRowToStudyWordItem(row, now));

    let distractorPool: PracticeDistractor[] = [];
    if (selected.length > 0) {
      const targetDecks = distractorDeckIds.length > 0 ? distractorDeckIds : [user.activeDeckId];
      const placeholders = targetDecks.map(() => '?').join(', ');
      const poolSize = Math.max(48, selected.length * 6);
      distractorPool = toPlainRows(
        db
          .prepare(
            `
            SELECT id, word, meaning_zh, pos
            FROM words
            WHERE deck_id IN (${placeholders})
              AND (owner_user_id IS NULL OR owner_user_id = ?)
            ORDER BY RANDOM()
            LIMIT ?
          `
          )
          .all(...targetDecks, userId, poolSize)
      ).map((r) => ({
        wordId: String(r.id),
        word: String(r.word),
        meaningZh: String(r.meaning_zh),
        pos: String(r.pos),
      }));

      // If practicing a small private custom deck (< 8 words), top up distractors from public words
      if (distractorPool.length < 12) {
        const extraPublic = toPlainRows(
          db
            .prepare(
              `
              SELECT id, word, meaning_zh, pos
              FROM words
              WHERE owner_user_id IS NULL
              ORDER BY RANDOM()
              LIMIT 24
            `
            )
            .all()
        ).map((r) => ({
          wordId: String(r.id),
          word: String(r.word),
          meaningZh: String(r.meaning_zh),
          pos: String(r.pos),
        }));
        distractorPool.push(...extraPublic);
      }
    }

    const items: PracticeItem[] = selected.map((target) => {
      const candidates = distractorPool.filter(
        (candidate) =>
          candidate.wordId !== target.id &&
          candidate.word.toLowerCase() !== target.word.toLowerCase() &&
          candidate.meaningZh !== target.meaningZh
      );
      shuffleInPlace(candidates);

      const distractors: PracticeDistractor[] = [];
      const seenMeanings = new Set<string>([target.meaningZh]);
      const seenWords = new Set<string>([target.word.toLowerCase()]);
      for (const candidate of candidates) {
        if (distractors.length >= 3) break;
        const wordKey = candidate.word.toLowerCase();
        if (seenMeanings.has(candidate.meaningZh) || seenWords.has(wordKey)) continue;
        seenMeanings.add(candidate.meaningZh);
        seenWords.add(wordKey);
        distractors.push(candidate);
      }

      return {
        word: target,
        distractors,
      };
    });

    const response: PracticeSessionResponse = {
      mode: modeParam,
      source,
      deckTitle,
      items,
    };
    return c.json(response);
  });

  return app;
}
