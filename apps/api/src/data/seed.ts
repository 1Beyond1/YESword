import type { DatabaseSync } from 'node:sqlite';
import { DEFAULT_USER_SETTINGS } from '@yesword/shared';
import { importDictsFromDirectory, type ImportSummary } from '../db/import-dict.js';
import { runInTransaction } from '../db/index.js';
import { toPlainRow, toPlainRows } from '../db/queries.js';
import { hashPassword } from '../middleware/auth.js';
import { addDays, addDaysToDateKey, toDateKey } from '../utils/date.js';

interface CompanionSeed {
  id: string;
  username: string;
  email: string;
  displayName: string;
  bio: string;
  avatarColor: string;
  activeDeckId: string;
  secondaryDeckId: string;
  streakDays: number;
  dailyPattern: number[];
  masteredCount: number;
  extraLearnedCount: number;
}

function fetchWordIdsForDeck(db: DatabaseSync, deckId: string, limit: number): string[] {
  const rows = toPlainRows(
    db
      .prepare(
        'SELECT id FROM words WHERE deck_id = ? AND owner_user_id IS NULL ORDER BY frequency_rank ASC LIMIT ?'
      )
      .all(deckId, limit)
  );
  return rows.map((r) => String(r.id));
}

export function seedDatabase(
  db: DatabaseSync,
  dictsDir: string,
  options: { now?: Date; maxWordsPerDeck?: number; timeZone?: string } = {}
): ImportSummary {
  const now = options.now ?? new Date();
  const timeZone = options.timeZone ?? 'Asia/Shanghai';
  const summary = importDictsFromDirectory(db, dictsDir, {
    maxWordsPerDeck: options.maxWordsPerDeck,
  });

  runInTransaction(db, () => {
    seedDemoUser(db, now, timeZone);
    seedCompanions(db, now, timeZone);
    seedInitialCheers(db, now, timeZone);
  });

  return summary;
}

function seedDemoUser(db: DatabaseSync, now: Date, timeZone: string): void {
  const userId = 'user-demo';
  const existing = db.prepare('SELECT id FROM users WHERE username = ?').get('demo');

  if (!existing) {
    const createdAt = addDays(now, -21).toISOString();
    const passwordHash = hashPassword('yesword123');

    db.prepare(`
      INSERT INTO users (
        id, username, email, password_hash, display_name, bio,
        avatar_color, active_deck_id, settings_json, created_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      userId,
      'demo',
      'demo@yesword.app',
      passwordHash,
      '林深',
      '每天十五分钟，在语境里遇见好词',
      '#5F7A61',
      'deck-ielts',
      JSON.stringify(DEFAULT_USER_SETTINGS),
      createdAt
    );
  }

  const progressCountRow = toPlainRow(
    db
      .prepare('SELECT COUNT(*) AS cnt FROM user_word_progress WHERE user_id = ?')
      .get(userId)
  );
  if (Number(progressCountRow?.cnt ?? 0) > 0) {
    return;
  }

  const ieltsIds = fetchWordIdsForDeck(db, 'deck-ielts', 24);
  const cet6Ids = fetchWordIdsForDeck(db, 'deck-cet6', 8);
  const toeflIds = fetchWordIdsForDeck(db, 'deck-toefl', 6);
  const todayKey = toDateKey(now, timeZone);

  const checkinPlan: Array<[number, number, number, number]> = [
    [17, 16, 8, 12],
    [16, 22, 6, 15],
    [15, 19, 5, 13],
    [13, 28, 7, 18],
    [11, 14, 4, 10],
    [10, 24, 6, 16],
    [9, 31, 8, 21],
    [8, 18, 4, 12],
    [7, 26, 6, 17],
    [6, 35, 8, 23],
    [5, 29, 5, 19],
    [4, 42, 7, 26],
    [3, 27, 5, 18],
    [2, 33, 6, 21],
    [1, 38, 6, 24],
    [0, 12, 4, 9],
  ];

  const insertCheckin = db.prepare(`
    INSERT OR IGNORE INTO daily_checkins (user_id, date, reviewed_count, new_count, duration_ms)
    VALUES (?, ?, ?, ?, ?)
  `);

  for (const [daysAgo, reviewed, newCount, minutes] of checkinPlan) {
    const dateKey = addDaysToDateKey(todayKey, -daysAgo);
    insertCheckin.run(userId, dateKey, reviewed, newCount, minutes * 60_000);
  }

  if (ieltsIds.length === 0 && cet6Ids.length === 0 && toeflIds.length === 0) {
    return;
  }

  const insertProgress = db.prepare(`
    INSERT OR IGNORE INTO user_word_progress (
      user_id, word_id, state, stability, difficulty, elapsed_days,
      scheduled_days, reps, lapses, due_at, last_review_at, is_favorite, is_mastered
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const masteredLimit = Math.min(8, ieltsIds.length);
  for (let i = 0; i < masteredLimit; i += 1) {
    const lastReview = addDays(now, -(3 + (i % 4)));
    const dueDate = addDays(now, 4 + i);
    insertProgress.run(
      userId,
      ieltsIds[i],
      'review',
      16.5 + i * 1.8,
      4.2 + (i % 3) * 0.4,
      5,
      12 + i,
      4 + (i % 3),
      0,
      dueDate.toISOString(),
      lastReview.toISOString(),
      i === 0 || i === 6 ? 1 : 0,
      1
    );
  }

  const dueLimit = Math.min(13, ieltsIds.length);
  for (let i = 8; i < dueLimit; i += 1) {
    const lastReview = addDays(now, -(2 + (i % 3)));
    const dueDate = new Date(now.getTime() - (i - 7) * 3_600_000);
    insertProgress.run(
      userId,
      ieltsIds[i],
      i === 12 ? 'relearning' : 'review',
      3.8 + (i - 8) * 1.1,
      5.4 + (i % 3) * 0.5,
      2,
      3,
      2 + (i % 2),
      i === 12 ? 1 : 0,
      dueDate.toISOString(),
      lastReview.toISOString(),
      i === 8 ? 1 : 0,
      0
    );
  }

  const forecastOffsets = [1, 1, 2, 2, 3, 4, 4, 5, 6];
  for (let idx = 0; idx < forecastOffsets.length && 13 + idx < ieltsIds.length; idx += 1) {
    const offset = forecastOffsets[idx];
    const lastReview = addDays(now, -(1 + (idx % 2)));
    const dueDate = addDays(now, offset);
    const isLearning = idx < 3;
    insertProgress.run(
      userId,
      ieltsIds[13 + idx],
      isLearning ? 'learning' : 'review',
      isLearning ? 1.4 + idx * 0.6 : 5.2 + idx * 0.9,
      5.1 + (idx % 4) * 0.3,
      1,
      offset,
      isLearning ? 1 : 3,
      0,
      dueDate.toISOString(),
      lastReview.toISOString(),
      idx === 4 ? 1 : 0,
      0
    );
  }

  const cet6Slice = cet6Ids.slice(0, 6);
  for (let i = 0; i < cet6Slice.length; i += 1) {
    const mastered = i < 3;
    insertProgress.run(
      userId,
      cet6Slice[i],
      'review',
      mastered ? 18.2 + i * 2.1 : 6.4 + i,
      4.6,
      4,
      mastered ? 15 : 5,
      mastered ? 5 : 2,
      0,
      addDays(now, mastered ? 7 + i : i - 1).toISOString(),
      addDays(now, -3).toISOString(),
      i === 2 ? 1 : 0,
      mastered ? 1 : 0
    );
  }

  const toeflSlice = toeflIds.slice(0, 4);
  for (let i = 0; i < toeflSlice.length; i += 1) {
    const mastered = i < 2;
    insertProgress.run(
      userId,
      toeflSlice[i],
      'review',
      mastered ? 17.5 + i * 1.5 : 4.8,
      5.8,
      3,
      mastered ? 14 : 3,
      mastered ? 4 : 2,
      0,
      addDays(now, mastered ? 9 + i : 2).toISOString(),
      addDays(now, -2).toISOString(),
      i === 0 ? 1 : 0,
      mastered ? 1 : 0
    );
  }

  const demoWordPool = [...ieltsIds.slice(0, 22), ...cet6Slice, ...toeflSlice];
  if (demoWordPool.length === 0) return;

  const insertLog = db.prepare(`
    INSERT OR IGNORE INTO review_logs (
      id, user_id, word_id, rating, mode, is_new, duration_ms, reviewed_at, review_date
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const ratingCycle = [
    'good',
    'good',
    'easy',
    'good',
    'hard',
    'good',
    'good',
    'easy',
    'again',
    'good',
  ] as const;
  const modeCycle = ['card', 'card', 'card', 'listening', 'spelling'] as const;

  let logIdx = 0;
  for (const [daysAgo, reviewed, newCount] of checkinPlan) {
    const dayDate = addDays(now, -daysAgo);
    const dateKey = addDaysToDateKey(todayKey, -daysAgo);
    for (let j = 0; j < reviewed; j += 1) {
      const wordId = demoWordPool[(logIdx + j) % demoWordPool.length];
      const rating = ratingCycle[(logIdx + j) % ratingCycle.length];
      const mode = modeCycle[(logIdx + j) % modeCycle.length];
      const isNew = j < newCount ? 1 : 0;
      // Spread seeded review times across morning/evening hours for natural hourly distribution
      const hourOffsetMs = (((daysAgo * 3 + j) % 14) - 6) * 3_600_000;
      const reviewStamp = new Date(
        Math.min(now.getTime() - j * 10_000, dayDate.getTime() + hourOffsetMs - (reviewed - j) * 35_000)
      );
      insertLog.run(
        `seed-demo-log-${daysAgo}-${j}`,
        userId,
        wordId,
        rating,
        mode,
        isNew,
        4_500 + ((logIdx + j) % 5) * 1_800,
        reviewStamp.toISOString(),
        dateKey
      );
      logIdx += 1;
    }
  }
}

function seedCompanions(db: DatabaseSync, now: Date, timeZone: string): void {
  const todayKey = toDateKey(now, timeZone);

  const companions: CompanionSeed[] = [
    {
      id: 'user-companion-1',
      username: 'linxiao',
      email: 'linxiao@yesword.app',
      displayName: '林晓',
      bio: '备战雅思，日拱一卒',
      avatarColor: '#C96F4B',
      activeDeckId: 'deck-ielts',
      secondaryDeckId: 'deck-cet6',
      streakDays: 19,
      dailyPattern: [34, 41, 28, 36, 45, 30, 39],
      masteredCount: 28,
      extraLearnedCount: 8,
    },
    {
      id: 'user-companion-2',
      username: 'suhe',
      email: 'suhe@yesword.app',
      displayName: '苏禾',
      bio: '把生词变成自己的表达',
      avatarColor: '#4E7A8E',
      activeDeckId: 'deck-kaoyan',
      secondaryDeckId: 'deck-cet6',
      streakDays: 14,
      dailyPattern: [26, 32, 24, 29, 31, 22, 27],
      masteredCount: 22,
      extraLearnedCount: 10,
    },
    {
      id: 'user-companion-3',
      username: 'zhoumu',
      email: 'zhoumu@yesword.app',
      displayName: '周牧',
      bio: '读原版书顺便刷词',
      avatarColor: '#8B6F9C',
      activeDeckId: 'deck-toefl',
      secondaryDeckId: 'deck-ielts',
      streakDays: 8,
      dailyPattern: [18, 22, 15, 25, 19, 21, 16],
      masteredCount: 17,
      extraLearnedCount: 9,
    },
    {
      id: 'user-companion-4',
      username: 'chenyu',
      email: 'chenyu@yesword.app',
      displayName: '陈屿',
      bio: '早起二十分钟背词打卡',
      avatarColor: '#B5893E',
      activeDeckId: 'deck-cet6',
      secondaryDeckId: 'deck-cet4',
      streakDays: 5,
      dailyPattern: [15, 19, 14, 17, 12, 0, 11],
      masteredCount: 11,
      extraLearnedCount: 8,
    },
  ];

  const checkUser = db.prepare('SELECT id FROM users WHERE username = ?');
  const checkProgress = db.prepare(
    'SELECT COUNT(*) AS cnt FROM user_word_progress WHERE user_id = ?'
  );
  const insertUser = db.prepare(`
    INSERT INTO users (
      id, username, email, password_hash, display_name, bio,
      avatar_color, active_deck_id, settings_json, created_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertCheckin = db.prepare(`
    INSERT OR IGNORE INTO daily_checkins (user_id, date, reviewed_count, new_count, duration_ms)
    VALUES (?, ?, ?, ?, ?)
  `);
  const insertProgress = db.prepare(`
    INSERT OR IGNORE INTO user_word_progress (
      user_id, word_id, state, stability, difficulty, elapsed_days,
      scheduled_days, reps, lapses, due_at, last_review_at, is_favorite, is_mastered
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  let cachedHash: string | null = null;

  for (const c of companions) {
    if (!checkUser.get(c.username)) {
      if (!cachedHash) {
        cachedHash = hashPassword('yesword-companion-2026');
      }
      insertUser.run(
        c.id,
        c.username,
        c.email,
        cachedHash,
        c.displayName,
        c.bio,
        c.avatarColor,
        c.activeDeckId,
        JSON.stringify(DEFAULT_USER_SETTINGS),
        addDays(now, -30).toISOString()
      );
    }

    for (let d = 0; d < c.streakDays; d += 1) {
      const count = d < c.dailyPattern.length ? c.dailyPattern[d] : 16 + ((d * 5) % 15);
      const effectiveCount = count > 0 ? count : 14;
      const newCount = Math.min(8, Math.max(2, Math.floor(effectiveCount / 4)));
      insertCheckin.run(
        c.id,
        addDaysToDateKey(todayKey, -d),
        effectiveCount,
        newCount,
        effectiveCount * 38_000
      );
    }

    const existingProg = toPlainRow(checkProgress.get(c.id));
    if (Number(existingProg?.cnt ?? 0) > 0) continue;

    const needed = c.masteredCount + c.extraLearnedCount;
    const primaryIds = fetchWordIdsForDeck(db, c.activeDeckId, needed);
    const secondaryIds =
      primaryIds.length < needed
        ? fetchWordIdsForDeck(db, c.secondaryDeckId, needed - primaryIds.length)
        : [];
    const wordPool = [...primaryIds, ...secondaryIds];

    for (let i = 0; i < wordPool.length; i += 1) {
      const isMastered = i < c.masteredCount;
      insertProgress.run(
        c.id,
        wordPool[i],
        'review',
        isMastered ? 18 + (i % 10) : 5.5,
        4.8,
        4,
        isMastered ? 16 : 4,
        isMastered ? 5 : 2,
        0,
        addDays(now, isMastered ? 10 : 2).toISOString(),
        addDays(now, -1).toISOString(),
        0,
        isMastered ? 1 : 0
      );
    }
  }
}

function seedInitialCheers(db: DatabaseSync, now: Date, timeZone: string): void {
  const existingRow = toPlainRow(db.prepare('SELECT COUNT(*) AS cnt FROM leaderboard_cheers').get());
  if (Number(existingRow?.cnt ?? 0) > 0) return;

  const todayKey = toDateKey(now, timeZone);
  const yesterdayKey = addDaysToDateKey(todayKey, -1);
  const twoDaysAgoKey = addDaysToDateKey(todayKey, -2);
  const nowIso = now.toISOString();

  const pairs: Array<[string, string, string]> = [
    ['user-companion-1', 'user-demo', yesterdayKey],
    ['user-companion-2', 'user-demo', todayKey],
    ['user-companion-2', 'user-companion-1', todayKey],
    ['user-companion-3', 'user-companion-1', yesterdayKey],
    ['user-companion-4', 'user-companion-1', twoDaysAgoKey],
    ['user-companion-1', 'user-companion-2', todayKey],
    ['user-companion-4', 'user-companion-2', yesterdayKey],
    ['user-companion-1', 'user-companion-3', yesterdayKey],
  ];

  const insertCheer = db.prepare(`
    INSERT OR IGNORE INTO leaderboard_cheers (from_user_id, to_user_id, date, created_at)
    VALUES (?, ?, ?, ?)
  `);

  for (const [fromId, toId, dateKey] of pairs) {
    insertCheer.run(fromId, toId, dateKey, nowIso);
  }
}
