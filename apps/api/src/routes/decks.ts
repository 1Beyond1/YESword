import { Hono } from 'hono';
import type { DeckWordsResponse } from '@yesword/shared';
import {
  getAllDeckSummaries,
  getDeckSummaryById,
  getUserProfileById,
  joinedRowToStudyWordItem,
  toPlainRow,
  toPlainRows,
  WORD_PROGRESS_SELECT,
} from '../db/queries.js';
import { createRequireAuth } from '../middleware/auth.js';
import type { AppBindings, AppDeps } from '../types.js';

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
    const limit = Number.isFinite(rawLimit) ? Math.min(200, Math.max(1, Math.floor(rawLimit))) : 100;
    const offset = Number.isFinite(rawOffset) ? Math.max(0, Math.floor(rawOffset)) : 0;

    const whereClauses: string[] = ['w.deck_id = ?'];
    const whereParams: Array<string | number> = [deckId];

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
          WHERE p.is_favorite = 1
          ORDER BY COALESCE(p.last_review_at, p.due_at) DESC, w.frequency_rank ASC
        `
        )
        .all(userId)
    );

    const words = rows.map((row) => joinedRowToStudyWordItem(row, now));
    return c.json({ words });
  });

  app.post('/:wordId/favorite', (c) => {
    const userId = c.get('userId');
    const wordId = c.req.param('wordId');

    const wordExists = db.prepare('SELECT id FROM words WHERE id = ?').get(wordId);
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
          scheduled_days, reps, lapses, due_at, last_review_at, is_favorite, is_mastered
        )
        VALUES (?, ?, 'new', 0, 0, 0, 0, 0, 0, ?, NULL, 1, 0)
      `).run(userId, wordId, new Date().toISOString());
    } else {
      nextFavorite = Number(existing.is_favorite ?? 0) !== 1;
      db.prepare(
        'UPDATE user_word_progress SET is_favorite = ? WHERE user_id = ? AND word_id = ?'
      ).run(nextFavorite ? 1 : 0, userId, wordId);
    }

    return c.json({ wordId, isFavorite: nextFavorite });
  });

  return app;
}
