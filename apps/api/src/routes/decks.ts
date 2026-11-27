import { randomUUID } from 'node:crypto';
import { Hono } from 'hono';
import {
  createCustomWordSchema,
  masterWordSchema,
  previewFsrsIntervals,
  progressToFsrsState,
  wordNoteSchema,
  type DeckWordsResponse,
  type GlobalWordSearchResponse,
  type StudyWordItem,
  type UserWordProgressDTO,
  type WordExample,
} from '@yesword/shared';
import { runInTransaction } from '../db/index.js';
import {
  getAllDeckSummaries,
  getDeckSummaryById,
  getStudyWordItemById,
  getUserProfileById,
  joinedRowToStudyWordItem,
  rowToProgressDTO,
  toPlainRow,
  toPlainRows,
  WORD_PROGRESS_SELECT,
} from '../db/queries.js';
import { createRequireAuth } from '../middleware/auth.js';
import type { AppBindings, AppDeps } from '../types.js';
import { addDays } from '../utils/date.js';

function normalizeCustomPhonetic(raw: string): string {
  const cleaned = raw.trim().replace(/^[/[\s]+|[/\]\s]+$/g, '');
  if (!cleaned) return '';
  return `/${cleaned}/`;
}

function normalizeCustomPos(raw: string): string {
  const cleaned = raw.trim();
  if (!cleaned) return 'n.';
  if (/^[a-zA-Z]+$/.test(cleaned)) {
    return `${cleaned.toLowerCase()}.`;
  }
  return cleaned;
}

export function createDeckRoutes({ db, config }: AppDeps): Hono<AppBindings> {
  const app = new Hono<AppBindings>();
  const requireAuth = createRequireAuth(db, config.jwtSecret);

  app.use('*', requireAuth);

  app.get('/', (c) => {
    const userId = c.get('userId');
    const user = getUserProfileById(db, userId);
    if (!user) {
      return c.json({ error: '用户不存在' }, 404);
    }
    const decks = getAllDeckSummaries(db, userId, user.activeDeckId);
    return c.json({ decks });
  });

  app.post('/:deckId/select', (c) => {
    const userId = c.get('userId');
    const deckId = c.req.param('deckId');
    const exists = db.prepare('SELECT id FROM decks WHERE id = ?').get(deckId);
    if (!exists) {
      return c.json({ error: '词书不存在' }, 404);
    }

    db.prepare('UPDATE users SET active_deck_id = ? WHERE id = ?').run(deckId, userId);

    const user = getUserProfileById(db, userId);
    const deck = getDeckSummaryById(db, userId, deckId, deckId);
    return c.json({ user, deck });
  });

  app.get('/:deckId/words', (c) => {
    const userId = c.get('userId');
    const deckId = c.req.param('deckId');
    const user = getUserProfileById(db, userId);
    if (!user) {
      return c.json({ error: '用户不存在' }, 404);
    }

    const now = new Date();
    const deck = getDeckSummaryById(db, userId, deckId, user.activeDeckId, now.toISOString());
    if (!deck) {
      return c.json({ error: '词书不存在' }, 404);
    }

    const q = (c.req.query('q') ?? '').trim();
    const filter = (c.req.query('filter') ?? 'all').trim();
    const rawLimit = Number(c.req.query('limit') ?? 100);
    const rawOffset = Number(c.req.query('offset') ?? 0);
    const limit = Number.isFinite(rawLimit)
      ? Math.min(200, Math.max(1, Math.floor(rawLimit)))
      : 100;
    const offset = Number.isFinite(rawOffset) ? Math.max(0, Math.floor(rawOffset)) : 0;

    const whereClauses: string[] = [
      'w.deck_id = ?',
      '(w.owner_user_id IS NULL OR w.owner_user_id = ?)',
    ];
    const whereParams: Array<string | number> = [deckId, userId];

    if (q) {
      const pattern = `%${q}%`;
      whereClauses.push(
        '(LOWER(w.word) LIKE LOWER(?) OR w.meaning_zh LIKE ? OR LOWER(w.meaning_en) LIKE LOWER(?) OR w.etymology LIKE ? OR w.tags_json LIKE ?)'
      );
      whereParams.push(pattern, pattern, pattern, pattern, pattern);
    }

    switch (filter) {
      case 'new':
        whereClauses.push("(p.word_id IS NULL OR p.state = 'new')");
        break;
      case 'learning':
        whereClauses.push(
          "p.word_id IS NOT NULL AND p.is_mastered = 0 AND p.state IN ('learning', 'review', 'relearning')"
        );
        break;
      case 'mastered':
        whereClauses.push('p.is_mastered = 1');
        break;
      case 'favorite':
        whereClauses.push('p.is_favorite = 1');
        break;
      case 'all':
      default:
        break;
    }

    const whereSql = whereClauses.join(' AND ');

    const countRow = toPlainRow(
      db
        .prepare(
          `
          SELECT COUNT(*) AS total
          FROM words w
          LEFT JOIN user_word_progress p ON p.word_id = w.id AND p.user_id = ?
          WHERE ${whereSql}
        `
        )
        .get(userId, ...whereParams)
    );
    const total = Number(countRow?.total ?? 0);

    const rows = toPlainRows(
      db
        .prepare(
          `
          SELECT ${WORD_PROGRESS_SELECT}
          FROM words w
          LEFT JOIN user_word_progress p ON p.word_id = w.id AND p.user_id = ?
          WHERE ${whereSql}
          ORDER BY w.frequency_rank ASC
          LIMIT ? OFFSET ?
        `
        )
        .all(userId, ...whereParams, limit, offset)
    );

    const words = rows.map((row) => joinedRowToStudyWordItem(row, now));
    const response: DeckWordsResponse = { deck, words, total };
    return c.json(response);
  });

  return app;
}

export function createWordRoutes({ db, config }: AppDeps): Hono<AppBindings> {
  const app = new Hono<AppBindings>();
  const requireAuth = createRequireAuth(db, config.jwtSecret);

  app.use('*', requireAuth);

  // Global cross-deck quick dictionary search (including user's own private custom words)
  app.get('/search', (c) => {
    const userId = c.get('userId');
    const q = (c.req.query('q') ?? '').trim();
    if (!q) {
      const empty: GlobalWordSearchResponse = { query: '', words: [] };
      return c.json(empty);
    }

    const user = getUserProfileById(db, userId);
    const activeDeckId = user?.activeDeckId ?? 'deck-ielts';

    const rawLimit = Number(c.req.query('limit') ?? 20);
    const limit = Number.isFinite(rawLimit)
      ? Math.min(40, Math.max(1, Math.floor(rawLimit)))
      : 20;

    const containsPattern = `%${q}%`;
    const prefixPattern = `${q}%`;
    const fetchLimit = limit * 6;
    const now = new Date();

    const rows = toPlainRows(
      db
        .prepare(
          `
          SELECT ${WORD_PROGRESS_SELECT}
          FROM words w
          LEFT JOIN user_word_progress p ON p.word_id = w.id AND p.user_id = ?
          WHERE (w.owner_user_id IS NULL OR w.owner_user_id = ?)
            AND (
              LOWER(w.word) LIKE LOWER(?)
              OR w.meaning_zh LIKE ?
              OR LOWER(w.meaning_en) LIKE LOWER(?)
            )
          ORDER BY
            CASE
              WHEN LOWER(w.word) = LOWER(?) THEN 0
              WHEN LOWER(w.word) LIKE LOWER(?) THEN 1
              ELSE 2
            END ASC,
            CASE WHEN w.deck_id = ? THEN 0 ELSE 1 END ASC,
            w.frequency_rank ASC
          LIMIT ?
        `
        )
        .all(
          userId,
          userId,
          containsPattern,
          containsPattern,
          containsPattern,
          q,
          prefixPattern,
          activeDeckId,
          fetchLimit
        )
    );

    const deduped: StudyWordItem[] = [];
    const seenWords = new Set<string>();
    for (const row of rows) {
      if (deduped.length >= limit) break;
      const key = String(row.word ?? '').toLowerCase();
      if (!key || seenWords.has(key)) continue;
      seenWords.add(key);
      deduped.push(joinedRowToStudyWordItem(row, now));
    }

    const response: GlobalWordSearchResponse = {
      query: q,
      words: deduped,
    };
    return c.json(response);
  });

  app.get('/favorites', (c) => {
    const userId = c.get('userId');
    const now = new Date();
    const rows = toPlainRows(
      db
        .prepare(
          `
          SELECT ${WORD_PROGRESS_SELECT}
          FROM words w
          INNER JOIN user_word_progress p ON p.word_id = w.id AND p.user_id = ?
          WHERE p.is_favorite = 1 AND (w.owner_user_id IS NULL OR w.owner_user_id = ?)
          ORDER BY COALESCE(p.last_review_at, p.due_at) DESC, w.frequency_rank ASC
        `
        )
        .all(userId, userId)
    );

    const words = rows.map((row) => joinedRowToStudyWordItem(row, now));
    return c.json({ words });
  });

  // Private Custom Word CRUD
  app.post('/custom', async (c) => {
    const userId = c.get('userId');

    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: '请求体 JSON 格式无效' }, 400);
    }

    const parsed = createCustomWordSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        {
          error: parsed.error.issues[0]?.message ?? '自定义词条参数无效',
          details: parsed.error.flatten(),
        },
        400
      );
    }

    const data = parsed.data;
    const duplicate = db
      .prepare(
        "SELECT id FROM words WHERE deck_id = 'deck-custom' AND owner_user_id = ? AND LOWER(word) = LOWER(?)"
      )
      .get(userId, data.word);

    if (duplicate) {
      return c.json({ error: '该词条已在你的私人词库中' }, 409);
    }

    const phoneticUs = normalizeCustomPhonetic(data.phoneticUs);
    const phoneticUk = normalizeCustomPhonetic(data.phoneticUk) || phoneticUs;
    const pos = normalizeCustomPos(data.pos);
    const examples: WordExample[] = data.exampleEn
      ? [
          {
            en: data.exampleEn,
            zh: data.exampleZh,
            source: '自定义例句',
          },
        ]
      : [];

    const wordId = `custom-${randomUUID().slice(0, 12)}`;
    const now = new Date();

    runInTransaction(db, () => {
      const rankRow = toPlainRow(
        db
          .prepare(
            "SELECT COALESCE(MAX(frequency_rank), 0) + 1 AS next_rank FROM words WHERE deck_id = 'deck-custom' AND owner_user_id = ?"
          )
          .get(userId)
      );
      const nextRank = Number(rankRow?.next_rank ?? 1);

      db.prepare(`
        INSERT INTO words (
          id, deck_id, word, phonetic_us, phonetic_uk, pos,
          meaning_zh, meaning_en, examples_json, etymology,
          derivatives_json, synonyms_json, frequency_rank, tags_json, owner_user_id
        )
        VALUES (?, 'deck-custom', ?, ?, ?, ?, ?, ?, ?, ?, '[]', '[]', ?, ?, ?)
      `).run(
        wordId,
        data.word,
        phoneticUs,
        phoneticUk,
        pos,
        data.meaningZh,
        data.meaningEn,
        JSON.stringify(examples),
        data.etymology,
        nextRank,
        JSON.stringify(['自定义']),
        userId
      );

      if (data.note.length > 0) {
        db.prepare(`
          INSERT INTO user_word_progress (
            user_id, word_id, state, stability, difficulty, elapsed_days,
            scheduled_days, reps, lapses, due_at, last_review_at, is_favorite, is_mastered, note
          )
          VALUES (?, ?, 'new', 0, 0, 0, 0, 0, 0, ?, NULL, 0, 0, ?)
        `).run(userId, wordId, now.toISOString(), data.note);
      }
    });

    const word = getStudyWordItemById(db, userId, wordId, now);
    if (!word) {
      return c.json({ error: '创建自定义词条失败' }, 500);
    }

    return c.json({ word }, 201);
  });

  app.delete('/custom/:wordId', (c) => {
    const userId = c.get('userId');
    const wordId = c.req.param('wordId');

    const owned = db
      .prepare('SELECT id FROM words WHERE id = ? AND owner_user_id = ?')
      .get(wordId, userId);

    if (!owned) {
      return c.json({ error: '未找到该自定义词条' }, 404);
    }

    runInTransaction(db, () => {
      db.prepare('DELETE FROM review_logs WHERE word_id = ?').run(wordId);
      db.prepare('DELETE FROM user_word_progress WHERE word_id = ?').run(wordId);
      db.prepare('DELETE FROM words WHERE id = ? AND owner_user_id = ?').run(wordId, userId);
    });

    return c.json({ deletedWordId: wordId });
  });

  // Single word detail fetch (mounted AFTER /search, /favorites, /custom)
  app.get('/:wordId', (c) => {
    const userId = c.get('userId');
    const wordId = c.req.param('wordId');
    const word = getStudyWordItemById(db, userId, wordId, new Date());
    if (!word) {
      return c.json({ error: '单词不存在' }, 404);
    }
    return c.json({ word });
  });

  app.post('/:wordId/favorite', (c) => {
    const userId = c.get('userId');
    const wordId = c.req.param('wordId');

    const wordExists = db
      .prepare('SELECT id FROM words WHERE id = ? AND (owner_user_id IS NULL OR owner_user_id = ?)')
      .get(wordId, userId);
    if (!wordExists) {
      return c.json({ error: '单词不存在' }, 404);
    }

    const existing = toPlainRow(
      db
        .prepare('SELECT is_favorite FROM user_word_progress WHERE user_id = ? AND word_id = ?')
        .get(userId, wordId)
    );

    let nextFavorite: boolean;
    if (!existing) {
      nextFavorite = true;
      db.prepare(`
        INSERT INTO user_word_progress (
          user_id, word_id, state, stability, difficulty, elapsed_days,
          scheduled_days, reps, lapses, due_at, last_review_at, is_favorite, is_mastered, note
        )
        VALUES (?, ?, 'new', 0, 0, 0, 0, 0, 0, ?, NULL, 1, 0, '')
      `).run(userId, wordId, new Date().toISOString());
    } else {
      nextFavorite = Number(existing.is_favorite ?? 0) !== 1;
      db.prepare(
        'UPDATE user_word_progress SET is_favorite = ? WHERE user_id = ? AND word_id = ?'
      ).run(nextFavorite ? 1 : 0, userId, wordId);
    }

    return c.json({ wordId, isFavorite: nextFavorite });
  });

  // One-click master ("斩词") & unmaster
  app.post('/:wordId/master', async (c) => {
    const userId = c.get('userId');
    const wordId = c.req.param('wordId');

    const wordExists = db
      .prepare('SELECT id FROM words WHERE id = ? AND (owner_user_id IS NULL OR owner_user_id = ?)')
      .get(wordId, userId);
    if (!wordExists) {
      return c.json({ error: '单词不存在' }, 404);
    }

    let body: unknown = {};
    try {
      const text = await c.req.text();
      if (text.trim()) {
        body = JSON.parse(text);
      }
    } catch {
      return c.json({ error: '请求体 JSON 格式无效' }, 400);
    }

    const parsed = masterWordSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        { error: parsed.error.issues[0]?.message ?? '参数无效' },
        400
      );
    }

    const existingRow = toPlainRow(
      db
        .prepare('SELECT * FROM user_word_progress WHERE user_id = ? AND word_id = ?')
        .get(userId, wordId)
    );
    const existing = existingRow ? rowToProgressDTO(existingRow) : null;
    const isFavorite = existing?.isFavorite ?? false;
    const note = existing?.note ?? '';

    const now = new Date();
    const nowIso = now.toISOString();

    let progress: UserWordProgressDTO;
    if (parsed.data.mastered) {
      const dueAt = addDays(now, 90).toISOString();
      progress = {
        wordId,
        state: 'review',
        stability: 90,
        difficulty: 2,
        elapsedDays: 0,
        scheduledDays: 90,
        reps: Math.max(existing?.reps ?? 0, 3),
        lapses: existing?.lapses ?? 0,
        dueAt,
        lastReviewAt: nowIso,
        isFavorite,
        isMastered: true,
        note,
      };
    } else {
      progress = {
        wordId,
        state: 'learning',
        stability: 1,
        difficulty: existing && existing.difficulty > 0 ? existing.difficulty : 5,
        elapsedDays: 0,
        scheduledDays: 0,
        reps: existing?.reps ?? 0,
        lapses: existing?.lapses ?? 0,
        dueAt: nowIso,
        lastReviewAt: existing?.lastReviewAt ?? nowIso,
        isFavorite,
        isMastered: false,
        note,
      };
    }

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
      progress.state,
      progress.stability,
      progress.difficulty,
      progress.elapsedDays,
      progress.scheduledDays,
      progress.reps,
      progress.lapses,
      progress.dueAt,
      progress.lastReviewAt,
      progress.isFavorite ? 1 : 0,
      progress.isMastered ? 1 : 0,
      progress.note
    );

    const intervals = previewFsrsIntervals(progressToFsrsState(progress), now);
    return c.json({ wordId, progress, intervals });
  });

  // Personal word memory note
  app.put('/:wordId/note', async (c) => {
    const userId = c.get('userId');
    const wordId = c.req.param('wordId');

    const wordExists = db
      .prepare('SELECT id FROM words WHERE id = ? AND (owner_user_id IS NULL OR owner_user_id = ?)')
      .get(wordId, userId);
    if (!wordExists) {
      return c.json({ error: '单词不存在' }, 404);
    }

    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: '请求体 JSON 格式无效' }, 400);
    }

    const parsed = wordNoteSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        { error: parsed.error.issues[0]?.message ?? '笔记格式无效' },
        400
      );
    }

    const note = parsed.data.note;
    const existing = db
      .prepare('SELECT word_id FROM user_word_progress WHERE user_id = ? AND word_id = ?')
      .get(userId, wordId);

    if (!existing) {
      if (note.length > 0) {
        db.prepare(`
          INSERT INTO user_word_progress (
            user_id, word_id, state, stability, difficulty, elapsed_days,
            scheduled_days, reps, lapses, due_at, last_review_at, is_favorite, is_mastered, note
          )
          VALUES (?, ?, 'new', 0, 0, 0, 0, 0, 0, ?, NULL, 0, 0, ?)
        `).run(userId, wordId, new Date().toISOString(), note);
      }
    } else {
      db.prepare(
        'UPDATE user_word_progress SET note = ? WHERE user_id = ? AND word_id = ?'
      ).run(note, userId, wordId);
    }

    return c.json({ wordId, note });
  });

  return app;
}
