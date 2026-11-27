import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

function ensureColumn(
  db: DatabaseSync,
  tableName: 'words' | 'user_word_progress' | 'review_logs',
  columnName: string,
  alterSql: string
): void {
  const columns = db.prepare(`PRAGMA table_info(${tableName})`).all() as Array<{ name?: unknown }>;
  const hasColumn = columns.some((col) => String(col.name ?? '') === columnName);
  if (!hasColumn) {
    db.exec(alterSql);
  }
}

export function initDatabase(dbPath: string): DatabaseSync {
  if (dbPath !== ':memory:') {
    const resolved = path.resolve(dbPath);
    fs.mkdirSync(path.dirname(resolved), { recursive: true });
  }

  const db = new DatabaseSync(dbPath);

  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT UNIQUE NOT NULL,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      display_name TEXT NOT NULL,
      bio TEXT NOT NULL DEFAULT '',
      avatar_color TEXT NOT NULL,
      active_deck_id TEXT NOT NULL,
      settings_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS decks (
      id TEXT PRIMARY KEY,
      slug TEXT UNIQUE NOT NULL,
      title TEXT NOT NULL,
      subtitle TEXT NOT NULL,
      category TEXT NOT NULL,
      level TEXT NOT NULL,
      description TEXT NOT NULL,
      sort_order INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS words (
      id TEXT PRIMARY KEY,
      deck_id TEXT NOT NULL,
      word TEXT NOT NULL,
      phonetic_us TEXT NOT NULL,
      phonetic_uk TEXT NOT NULL,
      pos TEXT NOT NULL,
      meaning_zh TEXT NOT NULL,
      meaning_en TEXT NOT NULL,
      examples_json TEXT NOT NULL,
      etymology TEXT NOT NULL,
      derivatives_json TEXT NOT NULL,
      synonyms_json TEXT NOT NULL,
      frequency_rank INTEGER NOT NULL,
      tags_json TEXT NOT NULL,
      owner_user_id TEXT,
      FOREIGN KEY(deck_id) REFERENCES decks(id)
    );

    CREATE TABLE IF NOT EXISTS user_word_progress (
      user_id TEXT NOT NULL,
      word_id TEXT NOT NULL,
      state TEXT NOT NULL,
      stability REAL NOT NULL,
      difficulty REAL NOT NULL,
      elapsed_days INTEGER NOT NULL,
      scheduled_days INTEGER NOT NULL,
      reps INTEGER NOT NULL,
      lapses INTEGER NOT NULL,
      due_at TEXT NOT NULL,
      last_review_at TEXT,
      is_favorite INTEGER NOT NULL DEFAULT 0,
      is_mastered INTEGER NOT NULL DEFAULT 0,
      note TEXT NOT NULL DEFAULT '',
      PRIMARY KEY(user_id, word_id),
      FOREIGN KEY(user_id) REFERENCES users(id),
      FOREIGN KEY(word_id) REFERENCES words(id)
    );

    CREATE TABLE IF NOT EXISTS review_logs (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      word_id TEXT NOT NULL,
      rating TEXT NOT NULL,
      mode TEXT NOT NULL,
      is_new INTEGER NOT NULL DEFAULT 0,
      duration_ms INTEGER NOT NULL DEFAULT 0,
      reviewed_at TEXT NOT NULL,
      review_date TEXT NOT NULL,
      prev_progress_json TEXT,
      FOREIGN KEY(user_id) REFERENCES users(id),
      FOREIGN KEY(word_id) REFERENCES words(id)
    );

    CREATE TABLE IF NOT EXISTS daily_checkins (
      user_id TEXT NOT NULL,
      date TEXT NOT NULL,
      reviewed_count INTEGER NOT NULL DEFAULT 0,
      new_count INTEGER NOT NULL DEFAULT 0,
      duration_ms INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY(user_id, date),
      FOREIGN KEY(user_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS leaderboard_cheers (
      from_user_id TEXT NOT NULL,
      to_user_id TEXT NOT NULL,
      date TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY(from_user_id, to_user_id, date),
      FOREIGN KEY(from_user_id) REFERENCES users(id),
      FOREIGN KEY(to_user_id) REFERENCES users(id)
    );
  `);

  // Backward-compatible idempotent schema migrations for existing SQLite files
  ensureColumn(db, 'words', 'owner_user_id', 'ALTER TABLE words ADD COLUMN owner_user_id TEXT');
  ensureColumn(
    db,
    'user_word_progress',
    'note',
    "ALTER TABLE user_word_progress ADD COLUMN note TEXT NOT NULL DEFAULT ''"
  );
  ensureColumn(
    db,
    'review_logs',
    'prev_progress_json',
    'ALTER TABLE review_logs ADD COLUMN prev_progress_json TEXT'
  );

  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_words_deck_id ON words(deck_id);
    CREATE INDEX IF NOT EXISTS idx_words_deck_freq ON words(deck_id, frequency_rank);
    CREATE INDEX IF NOT EXISTS idx_words_word ON words(word);
    CREATE INDEX IF NOT EXISTS idx_words_lower_word ON words(LOWER(word));
    CREATE INDEX IF NOT EXISTS idx_words_owner ON words(owner_user_id, deck_id);
    CREATE INDEX IF NOT EXISTS idx_uwp_user_due ON user_word_progress(user_id, due_at);
    CREATE INDEX IF NOT EXISTS idx_review_logs_user_date ON review_logs(user_id, review_date);
    CREATE INDEX IF NOT EXISTS idx_review_logs_user_time ON review_logs(user_id, reviewed_at);
    CREATE INDEX IF NOT EXISTS idx_daily_checkins_date ON daily_checkins(date);
    CREATE INDEX IF NOT EXISTS idx_cheers_to_user ON leaderboard_cheers(to_user_id);
  `);

  return db;
}

export function runInTransaction<T>(db: DatabaseSync, fn: () => T): T {
  db.exec('BEGIN');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // Ignore rollback errors if transaction was already closed
    }
    throw error;
  }
}
