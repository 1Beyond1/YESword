import type { DatabaseSync } from 'node:sqlite';
import {
  DEFAULT_USER_SETTINGS,
  previewFsrsIntervals,
  progressToFsrsState,
  type CardState,
  type DeckSummary,
  type StudyWordItem,
  type UserProfile,
  type UserSettings,
  type UserWordProgressDTO,
  type WordDerivative,
  type WordDetail,
  type WordExample,
  type WordSynonym,
} from '@yesword/shared';
import { addDays, diffDaysBetweenKeys, toDateKey } from '../utils/date.js';

export type PlainRow = Record<string, unknown>;

export function toPlainRow(row: unknown): PlainRow | null {
  if (!row || typeof row !== 'object') return null;
  return Object.assign({}, row as Record<string, unknown>);
}

export function toPlainRows(rows: unknown[]): PlainRow[] {
  return rows.map((row) => Object.assign({}, row as Record<string, unknown>));
}

export function safeParseJson<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || !raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function parseUserSettings(raw: unknown): UserSettings {
  const parsed = safeParseJson<Partial<UserSettings>>(raw, {});
  return {
    dailyNewLimit:
      typeof parsed.dailyNewLimit === 'number'
        ? parsed.dailyNewLimit
        : DEFAULT_USER_SETTINGS.dailyNewLimit,
    dailyReviewLimit:
      typeof parsed.dailyReviewLimit === 'number'
        ? parsed.dailyReviewLimit
        : DEFAULT_USER_SETTINGS.dailyReviewLimit,
    accent: parsed.accent === 'uk' ? 'uk' : 'us',
    autoPlayAudio:
      typeof parsed.autoPlayAudio === 'boolean'
        ? parsed.autoPlayAudio
        : DEFAULT_USER_SETTINGS.autoPlayAudio,
    showPhonetic:
      typeof parsed.showPhonetic === 'boolean'
        ? parsed.showPhonetic
        : DEFAULT_USER_SETTINGS.showPhonetic,
    showContextTranslation:
      typeof parsed.showContextTranslation === 'boolean'
        ? parsed.showContextTranslation
        : DEFAULT_USER_SETTINGS.showContextTranslation,
    theme:
      parsed.theme === 'dark' || parsed.theme === 'system' || parsed.theme === 'light'
        ? parsed.theme
        : DEFAULT_USER_SETTINGS.theme,
  };
}

export function rowToUserProfile(row: PlainRow): UserProfile {
  return {
    id: String(row.id),
    username: String(row.username),
    email: String(row.email),
    displayName: String(row.display_name),
    bio: String(row.bio ?? ''),
    avatarColor: String(row.avatar_color),
    activeDeckId: String(row.active_deck_id),
    settings: parseUserSettings(row.settings_json),
    createdAt: String(row.created_at),
  };
}

export function getUserProfileById(db: DatabaseSync, userId: string): UserProfile | null {
  const row = toPlainRow(db.prepare('SELECT * FROM users WHERE id = ?').get(userId));
  return row ? rowToUserProfile(row) : null;
}

export function rowToWordDetail(row: PlainRow): WordDetail {
  return {
    id: String(row.id),
    deckId: String(row.deck_id),
    word: String(row.word),
    phoneticUs: String(row.phonetic_us),
    phoneticUk: String(row.phonetic_uk),
    pos: String(row.pos),
    meaningZh: String(row.meaning_zh),
    meaningEn: String(row.meaning_en),
    examples: safeParseJson<WordExample[]>(row.examples_json, []),
    etymology: String(row.etymology),
    derivatives: safeParseJson<WordDerivative[]>(row.derivatives_json, []),
    synonyms: safeParseJson<WordSynonym[]>(row.synonyms_json, []),
    frequencyRank: Number(row.frequency_rank ?? 0),
    tags: safeParseJson<string[]>(row.tags_json, []),
  };
}

const VALID_CARD_STATES = new Set<CardState>(['new', 'learning', 'review', 'relearning']);

function toCardState(value: unknown): CardState {
  if (typeof value === 'string' && VALID_CARD_STATES.has(value as CardState)) {
    return value as CardState;
  }
  return 'new';
}

export function rowToProgressDTO(row: PlainRow, prefix = ''): UserWordProgressDTO {
  const wordId = String(row[`${prefix}word_id`] ?? row.id);
  const lastReview = row[`${prefix}last_review_at`];

  return {
    wordId,
    state: toCardState(row[`${prefix}state`]),
    stability: Number(row[`${prefix}stability`] ?? 0),
    difficulty: Number(row[`${prefix}difficulty`] ?? 0),
    elapsedDays: Number(row[`${prefix}elapsed_days`] ?? 0),
    scheduledDays: Number(row[`${prefix}scheduled_days`] ?? 0),
    reps: Number(row[`${prefix}reps`] ?? 0),
    lapses: Number(row[`${prefix}lapses`] ?? 0),
    dueAt: String(row[`${prefix}due_at`]),
    lastReviewAt: typeof lastReview === 'string' && lastReview ? lastReview : null,
    isFavorite: Number(row[`${prefix}is_favorite`] ?? 0) === 1,
    isMastered: Number(row[`${prefix}is_mastered`] ?? 0) === 1,
    note: String(row[`${prefix}note`] ?? ''),
  };
}

export function joinedRowToStudyWordItem(row: PlainRow, now: Date = new Date()): StudyWordItem {
  const word = rowToWordDetail(row);
  const hasProgress = row.p_state !== null && row.p_state !== undefined;
  const progress = hasProgress ? rowToProgressDTO(row, 'p_') : null;
  const isNew = !progress || progress.state === 'new';
  const fsrsInput = progress && progress.state !== 'new' ? progressToFsrsState(progress) : null;
  const intervals = previewFsrsIntervals(fsrsInput, now);

  return {
    ...word,
    progress,
    intervals,
    isNew,
  };
}

export const WORD_PROGRESS_SELECT = `
  w.id,
  w.deck_id,
  w.word,
  w.phonetic_us,
  w.phonetic_uk,
  w.pos,
  w.meaning_zh,
  w.meaning_en,
  w.examples_json,
  w.etymology,
  w.derivatives_json,
  w.synonyms_json,
  w.frequency_rank,
  w.tags_json,
  p.word_id AS p_word_id,
  p.state AS p_state,
  p.stability AS p_stability,
  p.difficulty AS p_difficulty,
  p.elapsed_days AS p_elapsed_days,
  p.scheduled_days AS p_scheduled_days,
  p.reps AS p_reps,
  p.lapses AS p_lapses,
  p.due_at AS p_due_at,
  p.last_review_at AS p_last_review_at,
  p.is_favorite AS p_is_favorite,
  p.is_mastered AS p_is_mastered,
  p.note AS p_note
`;

export function getStudyWordItemById(
  db: DatabaseSync,
  userId: string,
  wordId: string,
  now: Date = new Date()
): StudyWordItem | null {
  const row = toPlainRow(
    db
      .prepare(
        `
        SELECT ${WORD_PROGRESS_SELECT}
        FROM words w
        LEFT JOIN user_word_progress p ON p.word_id = w.id AND p.user_id = ?
        WHERE w.id = ?
      `
      )
      .get(userId, wordId)
  );
  return row ? joinedRowToStudyWordItem(row, now) : null;
}

export function getAllDeckSummaries(
  db: DatabaseSync,
  userId: string,
  activeDeckId: string,
  nowIso: string = new Date().toISOString()
): DeckSummary[] {
  const rows = toPlainRows(
    db
      .prepare(
        `
        SELECT
          d.id,
          d.slug,
          d.title,
          d.subtitle,
          d.category,
          d.level,
          d.description,
          COUNT(w.id) AS total_words,
          SUM(CASE WHEN p.word_id IS NOT NULL AND p.state != 'new' THEN 1 ELSE 0 END) AS learned_words,
          SUM(CASE WHEN p.is_mastered = 1 THEN 1 ELSE 0 END) AS mastered_words,
          SUM(CASE WHEN p.word_id IS NOT NULL AND p.state != 'new' AND p.due_at <= ? THEN 1 ELSE 0 END) AS due_words
        FROM decks d
        LEFT JOIN words w ON w.deck_id = d.id
        LEFT JOIN user_word_progress p ON p.word_id = w.id AND p.user_id = ?
        GROUP BY d.id
        ORDER BY d.sort_order ASC
      `
      )
      .all(nowIso, userId)
  );

  return rows.map((row) => ({
    id: String(row.id),
    slug: String(row.slug),
    title: String(row.title),
    subtitle: String(row.subtitle),
    category: String(row.category),
    level: String(row.level),
    description: String(row.description),
    totalWords: Number(row.total_words ?? 0),
    learnedWords: Number(row.learned_words ?? 0),
    masteredWords: Number(row.mastered_words ?? 0),
    dueWords: Number(row.due_words ?? 0),
    isActive: String(row.id) === activeDeckId,
  }));
}

export function getDeckSummaryById(
  db: DatabaseSync,
  userId: string,
  deckId: string,
  activeDeckId: string,
  nowIso: string = new Date().toISOString()
): DeckSummary | null {
  const row = toPlainRow(
    db
      .prepare(
        `
        SELECT
          d.id,
          d.slug,
          d.title,
          d.subtitle,
          d.category,
          d.level,
          d.description,
          COUNT(w.id) AS total_words,
          SUM(CASE WHEN p.word_id IS NOT NULL AND p.state != 'new' THEN 1 ELSE 0 END) AS learned_words,
          SUM(CASE WHEN p.is_mastered = 1 THEN 1 ELSE 0 END) AS mastered_words,
          SUM(CASE WHEN p.word_id IS NOT NULL AND p.state != 'new' AND p.due_at <= ? THEN 1 ELSE 0 END) AS due_words
        FROM decks d
        LEFT JOIN words w ON w.deck_id = d.id
        LEFT JOIN user_word_progress p ON p.word_id = w.id AND p.user_id = ?
        WHERE d.id = ?
        GROUP BY d.id
      `
      )
      .get(nowIso, userId, deckId)
  );

  if (!row) return null;

  return {
    id: String(row.id),
    slug: String(row.slug),
    title: String(row.title),
    subtitle: String(row.subtitle),
    category: String(row.category),
    level: String(row.level),
    description: String(row.description),
    totalWords: Number(row.total_words ?? 0),
    learnedWords: Number(row.learned_words ?? 0),
    masteredWords: Number(row.mastered_words ?? 0),
    dueWords: Number(row.due_words ?? 0),
    isActive: String(row.id) === activeDeckId,
  };
}

export interface StreakInfo {
  streakDays: number;
  longestStreak: number;
  totalCheckInDays: number;
}

export function computeStreakInfo(
  db: DatabaseSync,
  userId: string,
  now: Date = new Date()
): StreakInfo {
  const rows = toPlainRows(
    db
      .prepare(
        `
        SELECT date
        FROM daily_checkins
        WHERE user_id = ? AND (reviewed_count > 0 OR new_count > 0)
        ORDER BY date ASC
      `
      )
      .all(userId)
  );

  const dates = rows.map((r) => String(r.date));
  const totalCheckInDays = dates.length;
  if (totalCheckInDays === 0) {
    return { streakDays: 0, longestStreak: 0, totalCheckInDays: 0 };
  }

  const dateSet = new Set(dates);

  // Longest streak across history
  let longestStreak = 1;
  let running = 1;
  for (let i = 1; i < dates.length; i += 1) {
    const gap = diffDaysBetweenKeys(dates[i - 1], dates[i]);
    if (gap === 1) {
      running += 1;
      if (running > longestStreak) longestStreak = running;
    } else if (gap > 1) {
      running = 1;
    }
  }

  // Current active streak (anchored at today, or yesterday if today not yet studied)
  const todayKey = toDateKey(now);
  const yesterdayKey = toDateKey(addDays(now, -1));
  let anchor: Date | null = null;
  if (dateSet.has(todayKey)) {
    anchor = now;
  } else if (dateSet.has(yesterdayKey)) {
    anchor = addDays(now, -1);
  }

  let streakDays = 0;
  if (anchor) {
    let cursor = anchor;
    while (dateSet.has(toDateKey(cursor))) {
      streakDays += 1;
      cursor = addDays(cursor, -1);
    }
  }

  return { streakDays, longestStreak, totalCheckInDays };
}

export function getTodayCheckIn(
  db: DatabaseSync,
  userId: string,
  now: Date = new Date()
): { reviewedCount: number; newCount: number; durationMs: number } {
  const todayKey = toDateKey(now);
  const row = toPlainRow(
    db
      .prepare(
        'SELECT reviewed_count, new_count, duration_ms FROM daily_checkins WHERE user_id = ? AND date = ?'
      )
      .get(userId, todayKey)
  );
  if (!row) {
    return { reviewedCount: 0, newCount: 0, durationMs: 0 };
  }
  return {
    reviewedCount: Number(row.reviewed_count ?? 0),
    newCount: Number(row.new_count ?? 0),
    durationMs: Number(row.duration_ms ?? 0),
  };
}
