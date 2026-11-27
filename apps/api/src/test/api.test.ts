import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, before, describe, it } from 'node:test';
import type {
  AuthResponse,
  CheerResponse,
  DeckSummary,
  DeckWordsResponse,
  GlobalWordSearchResponse,
  IntervalPreview,
  LeaderboardPeriod,
  LeaderboardResponse,
  PracticeSessionResponse,
  ReviewResultResponse,
  StatsOverviewResponse,
  StudySessionResponse,
  StudyWordItem,
  UndoReviewResponse,
  UserProfile,
  UserWordProgressDTO,
} from '@yesword/shared';
import { resolveTimezone } from '../config.js';
import { SEED_DECKS } from '../data/decks.js';
import {
  importDictsFromDirectory,
  parseDictContent,
  resolveDictsDir,
} from '../db/import-dict.js';
import { initDatabase } from '../db/index.js';
import { createApp, type CreatedApp } from '../index.js';
import {
  endOfDayInTimezone,
  getHourInTimezone,
  toDateKey,
} from '../utils/date.js';

describe('Timezone Date Utilities (Asia/Shanghai vs UTC)', () => {
  it('computes accurate calendar date keys, hours, and end-of-day across midnight boundaries', () => {
    // 2026-11-27 16:30:00 UTC === 2026-11-28 00:30:00 Asia/Shanghai
    const instant = new Date('2026-11-27T16:30:00.000Z');

    assert.equal(toDateKey(instant, 'UTC'), '2026-11-27');
    assert.equal(toDateKey(instant, 'Asia/Shanghai'), '2026-11-28');

    assert.equal(getHourInTimezone(instant, 'UTC'), 16);
    assert.equal(getHourInTimezone(instant, 'Asia/Shanghai'), 0);

    // End of 2026-11-28 in Asia/Shanghai is 2026-11-28T15:59:59.999Z
    const endShanghai = endOfDayInTimezone(instant, 'Asia/Shanghai');
    assert.equal(endShanghai.toISOString(), '2026-11-28T15:59:59.999Z');

    const endUtc = endOfDayInTimezone(instant, 'UTC');
    assert.equal(endUtc.toISOString(), '2026-11-27T23:59:59.999Z');

    // Invalid timezone gracefully falls back to Asia/Shanghai
    assert.equal(resolveTimezone('Not/A_Real_Zone'), 'Asia/Shanghai');
    assert.equal(resolveTimezone('UTC'), 'UTC');
  });
});

describe('Open-Source Dictionary Importer (kajweb/dict & KyleBing)', () => {
  it('parses kajweb/dict NDJSON accurately including phonetics, examples, derivatives, synonyms', () => {
    const ndjson = [
      JSON.stringify({
        wordRank: 1,
        headWord: 'sensible',
        content: {
          word: {
            wordHead: 'sensible',
            content: {
              usphone: "'sɛnsəbl",
              ukphone: "'sensɪb(ə)l",
              trans: [
                {
                  tranCn: '明智的；合理的',
                  pos: 'adj',
                  tranOther: 'reasonable, practical, and showing good judgment',
                },
              ],
              sentence: {
                sentences: [
                  { sContent: 'sensible advice', sCn: '合理的建议' },
                  {
                    sContent: 'Moving house seemed like the sensible thing to do .',
                    sCn: '搬家似乎是明智的做法。',
                  },
                ],
              },
              remMethod: { val: 'sens(感觉) + ible(可…的) → 合情理的' },
              relWord: {
                rels: [{ pos: 'n', words: [{ hwd: 'sensibility', tran: '敏感；感受力' }] }],
              },
              syno: {
                synos: [
                  {
                    pos: 'adj',
                    tran: '明智的；通晓事理的',
                    hwds: [{ w: 'wise' }, { w: 'reasonable' }, { w: 'practical' }],
                  },
                ],
              },
              phrase: {
                phrases: [{ pContent: 'sensible of', pCn: '察觉；了解' }],
              },
            },
          },
        },
      }),
    ].join('\n');

    const parsed = parseDictContent(ndjson, SEED_DECKS[3]);
    assert.equal(parsed.length, 1);
    const word = parsed[0];
    assert.equal(word.word, 'sensible');
    assert.equal(word.phoneticUs, "/'sɛnsəbl/");
    assert.equal(word.phoneticUk, "/'sensɪb(ə)l/");
    assert.equal(word.pos, 'adj.');
    assert.equal(word.meaningZh, '明智的；合理的');
    assert.equal(word.meaningEn, 'reasonable, practical, and showing good judgment');
    assert.equal(word.examples[0].en, 'Moving house seemed like the sensible thing to do.');
    assert.equal(word.examples[0].source, '精选例句');
    assert.equal(word.etymology, 'sens(感觉) + ible(可…的) → 合情理的');
    assert.equal(word.derivatives[0].word, 'sensibility');
    assert.equal(word.derivatives[0].pos, 'n.');
    assert.equal(word.synonyms[0].word, 'wise / reasonable / practical');
  });

  it('parses KyleBing/english-vocabulary simplified JSON array accurately', () => {
    const json = JSON.stringify([
      {
        word: 'abandon',
        translations: [{ translation: '放弃；抛弃', type: 'vt' }],
        phrases: [{ phrase: 'abandon oneself to', translation: '沉溺于' }],
      },
    ]);

    const parsed = parseDictContent(json, SEED_DECKS[4]);
    assert.equal(parsed.length, 1);
    assert.equal(parsed[0].word, 'abandon');
    assert.equal(parsed[0].pos, 'v.');
    assert.equal(parsed[0].meaningZh, '放弃；抛弃');
    assert.equal(parsed[0].examples.length, 1);
    assert.equal(parsed[0].examples[0].en, 'abandon oneself to');
    assert.equal(parsed[0].examples[0].source, '常用搭配');
  });

  it('imports all 5 official kajweb/dict .jsonl.gz wordbooks (18,000+ words) cleanly and idempotently', () => {
    const db = initDatabase(':memory:');
    try {
      const dictsDir = resolveDictsDir('./data/dicts');
      const firstRun = importDictsFromDirectory(db, dictsDir);

      assert.ok(firstRun.importedDecks['deck-cet4'] >= 3000, 'CET-4 should have >= 3000 words');
      assert.ok(firstRun.importedDecks['deck-cet6'] >= 2000, 'CET-6 should have >= 2000 words');
      assert.ok(firstRun.importedDecks['deck-kaoyan'] >= 4000, 'Kaoyan should have >= 4000 words');
      assert.ok(firstRun.importedDecks['deck-ielts'] >= 3000, 'IELTS should have >= 3000 words');
      assert.ok(firstRun.importedDecks['deck-toefl'] >= 4000, 'TOEFL should have >= 4000 words');
      assert.ok(
        firstRun.totalWords >= 18000,
        `Expected >= 18000 total words, got ${firstRun.totalWords}`
      );

      const t0 = Date.now();
      const secondRun = importDictsFromDirectory(db, dictsDir);
      const elapsedMs = Date.now() - t0;
      assert.equal(secondRun.totalWords, firstRun.totalWords);
      assert.ok(elapsedMs < 200, `Idempotent skip should be fast, took ${elapsedMs}ms`);
    } finally {
      db.close();
    }
  });

  it('migrates a legacy v0.1.0 SQLite database idempotently without losing existing rows', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yesword-migrate-'));
    const legacyDbPath = path.join(tmpDir, 'legacy.db');
    try {
      const legacy = new DatabaseSync(legacyDbPath);
      legacy.exec(`
        CREATE TABLE users (
          id TEXT PRIMARY KEY, username TEXT UNIQUE NOT NULL, email TEXT UNIQUE NOT NULL,
          password_hash TEXT NOT NULL, display_name TEXT NOT NULL, bio TEXT NOT NULL DEFAULT '',
          avatar_color TEXT NOT NULL, active_deck_id TEXT NOT NULL, settings_json TEXT NOT NULL,
          created_at TEXT NOT NULL
        );
        CREATE TABLE decks (
          id TEXT PRIMARY KEY, slug TEXT UNIQUE NOT NULL, title TEXT NOT NULL, subtitle TEXT NOT NULL,
          category TEXT NOT NULL, level TEXT NOT NULL, description TEXT NOT NULL, sort_order INTEGER NOT NULL
        );
        CREATE TABLE words (
          id TEXT PRIMARY KEY, deck_id TEXT NOT NULL, word TEXT NOT NULL, phonetic_us TEXT NOT NULL,
          phonetic_uk TEXT NOT NULL, pos TEXT NOT NULL, meaning_zh TEXT NOT NULL, meaning_en TEXT NOT NULL,
          examples_json TEXT NOT NULL, etymology TEXT NOT NULL, derivatives_json TEXT NOT NULL,
          synonyms_json TEXT NOT NULL, frequency_rank INTEGER NOT NULL, tags_json TEXT NOT NULL
        );
        CREATE TABLE user_word_progress (
          user_id TEXT NOT NULL, word_id TEXT NOT NULL, state TEXT NOT NULL, stability REAL NOT NULL,
          difficulty REAL NOT NULL, elapsed_days INTEGER NOT NULL, scheduled_days INTEGER NOT NULL,
          reps INTEGER NOT NULL, lapses INTEGER NOT NULL, due_at TEXT NOT NULL, last_review_at TEXT,
          is_favorite INTEGER NOT NULL DEFAULT 0, is_mastered INTEGER NOT NULL DEFAULT 0,
          PRIMARY KEY(user_id, word_id)
        );
        CREATE TABLE review_logs (
          id TEXT PRIMARY KEY, user_id TEXT NOT NULL, word_id TEXT NOT NULL, rating TEXT NOT NULL,
          mode TEXT NOT NULL, is_new INTEGER NOT NULL DEFAULT 0, duration_ms INTEGER NOT NULL DEFAULT 0,
          reviewed_at TEXT NOT NULL, review_date TEXT NOT NULL
        );
        INSERT INTO user_word_progress VALUES ('u1','w1','review',10,4,1,5,3,0,'2026-12-01T00:00:00Z','2026-11-26T00:00:00Z',1,0);
        INSERT INTO review_logs VALUES ('r1','u1','w1','good','card',0,1500,'2026-11-26T00:00:00Z','2026-11-26');
      `);
      legacy.close();

      const upgraded = initDatabase(legacyDbPath);
      const wordsCols = (upgraded.prepare('PRAGMA table_info(words)').all() as Array<{ name: string }>).map(
        (c) => c.name
      );
      const uwpCols = (upgraded.prepare('PRAGMA table_info(user_word_progress)').all() as Array<{ name: string }>).map(
        (c) => c.name
      );
      const rlCols = (upgraded.prepare('PRAGMA table_info(review_logs)').all() as Array<{ name: string }>).map(
        (c) => c.name
      );
      const cheersTbl = upgraded
        .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='leaderboard_cheers'")
        .get() as { name?: string } | undefined;

      assert.ok(wordsCols.includes('owner_user_id'));
      assert.ok(uwpCols.includes('note'));
      assert.ok(rlCols.includes('prev_progress_json'));
      assert.equal(cheersTbl?.name, 'leaderboard_cheers');

      const preserved = upgraded
        .prepare('SELECT is_favorite, note FROM user_word_progress WHERE user_id = ? AND word_id = ?')
        .get('u1', 'w1') as { is_favorite: number; note: string };
      assert.equal(preserved.is_favorite, 1);
      assert.equal(preserved.note, '');
      upgraded.close();

      const recheck = initDatabase(legacyDbPath);
      recheck.close();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

describe('YESword API Integration Suite (v0.3.0)', () => {
  let created: CreatedApp;
  let tempAudioDir: string;
  let token = '';
  let userId = '';
  let demoToken = '';

  before(() => {
    tempAudioDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yesword-audio-'));
    created = createApp({
      dbPath: ':memory:',
      dictsDir: './data/dicts',
      maxWordsPerDeck: 250,
      audioCacheDir: tempAudioDir,
      nodeEnv: 'test',
      jwtSecret: 'test-secret-key',
      timezone: 'Asia/Shanghai',
    });
  });

  after(() => {
    created.close();
    fs.rmSync(tempAudioDir, { recursive: true, force: true });
  });

  async function req(
    pathname: string,
    init: RequestInit & { authToken?: string } = {}
  ): Promise<Response> {
    const headers = new Headers(init.headers);
    if (init.authToken) {
      headers.set('Authorization', `Bearer ${init.authToken}`);
    }
    if (init.body && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    return created.app.request(`http://localhost${pathname}`, {
      ...init,
      headers,
    });
  }

  it('GET /api/health reports v0.4.0 version and configured timezone', async () => {
    const res = await req('/api/health');
    assert.equal(res.status, 200);
    const body = (await res.json()) as {
      ok: boolean;
      version: string;
      inviteRequired: boolean;
      timezone: string;
    };
    assert.equal(body.ok, true);
    assert.equal(body.version, '0.4.0');
    assert.equal(body.inviteRequired, false);
    assert.equal(body.timezone, 'Asia/Shanghai');
  });

  it('supports inviteCode protection during registration when enabled', async () => {
    const gated = createApp({
      dbPath: ':memory:',
      dictsDir: './data/dicts',
      maxWordsPerDeck: 30,
      audioCacheDir: tempAudioDir,
      inviteCode: 'YES2026',
      nodeEnv: 'test',
    });
    try {
      const healthRes = await gated.app.request('http://localhost/api/health');
      const health = (await healthRes.json()) as { inviteRequired: boolean };
      assert.equal(health.inviteRequired, true);

      const badRes = await gated.app.request('http://localhost/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: 'invited_user',
          email: 'invited@example.com',
          password: 'password123',
          inviteCode: 'WRONG',
        }),
      });
      assert.equal(badRes.status, 403);
    } finally {
      gated.close();
    }
  });

  it('enforces sliding-window IP rate limit on auth endpoints with Retry-After header', async () => {
    const limited = createApp({
      dbPath: ':memory:',
      dictsDir: './data/dicts',
      maxWordsPerDeck: 20,
      audioCacheDir: tempAudioDir,
      nodeEnv: 'test',
      enableRateLimit: true,
    });
    try {
      for (let i = 0; i < 25; i += 1) {
        const res = await limited.app.request('http://localhost/api/auth/login', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-forwarded-for': '203.0.113.42',
          },
          body: JSON.stringify({ account: 'nobody', password: 'wrong' }),
        });
        assert.equal(res.status, 401);
      }

      const blocked = await limited.app.request('http://localhost/api/auth/login', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-forwarded-for': '203.0.113.42',
        },
        body: JSON.stringify({ account: 'nobody', password: 'wrong' }),
      });
      assert.equal(blocked.status, 429);
      const retryAfter = Number(blocked.headers.get('retry-after'));
      assert.ok(Number.isFinite(retryAfter) && retryAfter >= 1);
      const errBody = (await blocked.json()) as { error: string };
      assert.match(errBody.error, /频繁/);
    } finally {
      limited.close();
    }
  });

  it('registers, logs in, reads and updates profile & settings', async () => {
    const regRes = await req('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        username: 'alice_word',
        email: 'alice@example.com',
        password: 'password123',
        displayName: '林浅',
      }),
    });
    assert.equal(regRes.status, 201);
    const regBody = (await regRes.json()) as AuthResponse;
    assert.ok(regBody.token);
    assert.equal(regBody.user.username, 'alice_word');
    assert.equal(regBody.user.displayName, '林浅');
    assert.equal(regBody.user.activeDeckId, 'deck-ielts');
    userId = regBody.user.id;

    const dupRes = await req('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        username: 'alice_word',
        email: 'other@example.com',
        password: 'password123',
      }),
    });
    assert.equal(dupRes.status, 409);

    const loginRes = await req('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        account: 'alice@example.com',
        password: 'password123',
      }),
    });
    assert.equal(loginRes.status, 200);
    const loginBody = (await loginRes.json()) as AuthResponse;
    token = loginBody.token;

    const demoRes = await req('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        account: 'demo',
        password: 'yesword123',
      }),
    });
    assert.equal(demoRes.status, 200);
    const demoBody = (await demoRes.json()) as AuthResponse;
    demoToken = demoBody.token;
    assert.equal(demoBody.user.displayName, '林深');

    const meRes = await req('/api/auth/me', { authToken: token });
    assert.equal(meRes.status, 200);
    const meBody = (await meRes.json()) as { user: UserProfile };
    assert.equal(meBody.user.email, 'alice@example.com');

    const patchRes = await req('/api/auth/me', {
      method: 'PATCH',
      authToken: token,
      body: JSON.stringify({
        displayName: '林浅 · 静读',
        bio: '每日精进二十词',
        settings: {
          dailyNewLimit: 25,
          accent: 'uk',
          showContextTranslation: true,
          appearance: {
            accentPalette: 'sage',
            wordFont: 'sans',
            cardSurface: 'soft',
            ratingStyle: 'pills',
            backgroundPreset: 'kyoto-dusk',
            bgBlur: 10,
            cardOpacity: 82,
          },
        },
      }),
    });
    assert.equal(patchRes.status, 200);
    const patchBody = (await patchRes.json()) as { user: UserProfile };
    assert.equal(patchBody.user.displayName, '林浅 · 静读');
    assert.equal(patchBody.user.bio, '每日精进二十词');
    assert.equal(patchBody.user.settings.dailyNewLimit, 25);
    assert.equal(patchBody.user.settings.accent, 'uk');
    assert.equal(patchBody.user.settings.dailyReviewLimit, 60);
    assert.equal(patchBody.user.settings.appearance.accentPalette, 'sage');
    assert.equal(patchBody.user.settings.appearance.wordFont, 'sans');
    assert.equal(patchBody.user.settings.appearance.ratingStyle, 'pills');
    assert.equal(patchBody.user.settings.appearance.backgroundPreset, 'kyoto-dusk');
    assert.equal(patchBody.user.settings.appearance.bgBlur, 10);
    assert.equal(patchBody.user.settings.appearance.cardOpacity, 82);
    assert.equal(patchBody.user.settings.appearance.showWordTags, true);

    // Partial appearance update must preserve previously saved appearance fields
    const patch2Res = await req('/api/auth/me', {
      method: 'PATCH',
      authToken: token,
      body: JSON.stringify({
        settings: {
          appearance: {
            showWordTags: false,
          },
        },
      }),
    });
    assert.equal(patch2Res.status, 200);
    const patch2Body = (await patch2Res.json()) as { user: UserProfile };
    assert.equal(patch2Body.user.settings.appearance.accentPalette, 'sage');
    assert.equal(patch2Body.user.settings.appearance.backgroundPreset, 'kyoto-dusk');
    assert.equal(patch2Body.user.settings.appearance.showWordTags, false);
  });

  it('changes password for personal accounts and blocks demo account password changes', async () => {
    const demoChangeRes = await req('/api/auth/password', {
      method: 'POST',
      authToken: demoToken,
      body: JSON.stringify({
        currentPassword: 'yesword123',
        newPassword: 'newpassword123',
      }),
    });
    assert.equal(demoChangeRes.status, 403);

    const wrongRes = await req('/api/auth/password', {
      method: 'POST',
      authToken: token,
      body: JSON.stringify({
        currentPassword: 'wrong-password',
        newPassword: 'newpassword456',
      }),
    });
    assert.equal(wrongRes.status, 401);

    const okRes = await req('/api/auth/password', {
      method: 'POST',
      authToken: token,
      body: JSON.stringify({
        currentPassword: 'password123',
        newPassword: 'newpassword456',
      }),
    });
    assert.equal(okRes.status, 200);
    assert.deepEqual(await okRes.json(), { ok: true });

    const oldLogin = await req('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ account: 'alice_word', password: 'password123' }),
    });
    assert.equal(oldLogin.status, 401);

    const newLogin = await req('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ account: 'alice_word', password: 'newpassword456' }),
    });
    assert.equal(newLogin.status, 200);
  });

  it('lists 6 decks (incl. deck-custom), selects deck, searches globally, and supports GET /api/words/:wordId', async () => {
    const decksRes = await req('/api/decks', { authToken: token });
    assert.equal(decksRes.status, 200);
    const { decks } = (await decksRes.json()) as { decks: DeckSummary[] };
    assert.equal(decks.length, 6);
    assert.equal(decks[5].id, 'deck-custom');
    assert.equal(decks[5].totalWords, 0);
    assert.equal(
      decks.reduce((sum, d) => sum + d.totalWords, 0),
      5 * 250
    );

    const selectRes = await req('/api/decks/deck-cet6/select', {
      method: 'POST',
      authToken: token,
    });
    assert.equal(selectRes.status, 200);
    const selectBody = (await selectRes.json()) as { user: UserProfile; deck: DeckSummary };
    assert.equal(selectBody.user.activeDeckId, 'deck-cet6');
    assert.equal(selectBody.deck.isActive, true);

    await req('/api/decks/deck-ielts/select', { method: 'POST', authToken: token });

    const wordsRes = await req('/api/decks/deck-ielts/words?limit=20&offset=0', {
      authToken: token,
    });
    assert.equal(wordsRes.status, 200);
    const wordsBody = (await wordsRes.json()) as DeckWordsResponse;
    assert.equal(wordsBody.words.length, 20);
    assert.equal(wordsBody.total, 250);
    const firstWord = wordsBody.words[0];

    // Single public word GET
    const singleRes = await req(`/api/words/${firstWord.id}`, { authToken: token });
    assert.equal(singleRes.status, 200);
    const singleBody = (await singleRes.json()) as { word: StudyWordItem };
    assert.equal(singleBody.word.id, firstWord.id);
    assert.equal(singleBody.word.isCustom, false);

    // Empty global search returns empty array
    const emptySearchRes = await req('/api/words/search?q=   ', { authToken: token });
    assert.equal(emptySearchRes.status, 200);
    assert.deepEqual(await emptySearchRes.json(), { query: '', words: [] });

    // Global cross-deck search
    const globalRes = await req(
      `/api/words/search?q=${encodeURIComponent(firstWord.word)}&limit=15`,
      { authToken: token }
    );
    assert.equal(globalRes.status, 200);
    const globalBody = (await globalRes.json()) as GlobalWordSearchResponse;
    assert.equal(globalBody.query, firstWord.word);
    assert.ok(globalBody.words.length >= 1);
    assert.equal(globalBody.words[0].word.toLowerCase(), firstWord.word.toLowerCase());
    assert.equal(globalBody.words[0].deckId, 'deck-ielts');

    // Deduplication across decks
    const prefixRes = await req('/api/words/search?q=re&limit=25', { authToken: token });
    assert.equal(prefixRes.status, 200);
    const prefixBody = (await prefixRes.json()) as GlobalWordSearchResponse;
    assert.ok(prefixBody.words.length > 0);
    const lowerSet = new Set(prefixBody.words.map((w) => w.word.toLowerCase()));
    assert.equal(lowerSet.size, prefixBody.words.length);

    // Toggle favorite ON
    const favOnRes = await req(`/api/words/${firstWord.id}/favorite`, {
      method: 'POST',
      authToken: token,
    });
    assert.equal(favOnRes.status, 200);
    assert.deepEqual(await favOnRes.json(), { wordId: firstWord.id, isFavorite: true });

    const favListRes = await req('/api/words/favorites', { authToken: token });
    const favList = (await favListRes.json()) as { words: StudyWordItem[] };
    assert.ok(favList.words.some((w) => w.id === firstWord.id));
  });

  it('supports private custom words CRUD with strict multi-user isolation', async () => {
    // Create custom word for alice_word
    const createRes = await req('/api/words/custom', {
      method: 'POST',
      authToken: token,
      body: JSON.stringify({
        word: 'petrichor',
        phoneticUs: 'ˈpetrɪkɔːr',
        pos: 'n',
        meaningZh: '雨后泥土的清香',
        meaningEn: 'the earthy scent produced when rain falls on dry soil',
        exampleEn: 'After a dry summer, the evening shower released a warm petrichor.',
        exampleZh: '久旱的夏日过后，傍晚骤雨激发出温润的雨后土香。',
        etymology: '希腊语 petra(岩石) + ichor(神血)',
        note: '超喜欢的冷门治愈词',
      }),
    });
    assert.equal(createRes.status, 201);
    const createdBody = (await createRes.json()) as { word: StudyWordItem };
    const customWord = createdBody.word;
    assert.equal(customWord.deckId, 'deck-custom');
    assert.equal(customWord.isCustom, true);
    assert.equal(customWord.phoneticUs, '/ˈpetrɪkɔːr/');
    assert.equal(customWord.phoneticUk, '/ˈpetrɪkɔːr/');
    assert.equal(customWord.pos, 'n.');
    assert.equal(customWord.examples.length, 1);
    assert.equal(customWord.progress?.note, '超喜欢的冷门治愈词');

    // Duplicate custom word for same user returns 409
    const dupRes = await req('/api/words/custom', {
      method: 'POST',
      authToken: token,
      body: JSON.stringify({
        word: 'PETRICHOR',
        meaningZh: '雨后土香',
      }),
    });
    assert.equal(dupRes.status, 409);

    // Owner sees custom word via GET /api/words/:wordId, deck summary, deck words, and global search
    const ownerGet = await req(`/api/words/${customWord.id}`, { authToken: token });
    assert.equal(ownerGet.status, 200);
    const ownerDecks = (await (await req('/api/decks', { authToken: token })).json()) as {
      decks: DeckSummary[];
    };
    const ownerCustomDeck = ownerDecks.decks.find((d) => d.id === 'deck-custom')!;
    assert.equal(ownerCustomDeck.totalWords, 1);

    const ownerSearch = (await (
      await req('/api/words/search?q=petrichor', { authToken: token })
    ).json()) as GlobalWordSearchResponse;
    assert.ok(ownerSearch.words.some((w) => w.id === customWord.id));

    // Another user (demo) MUST NOT see, fetch, search, or delete alice_word's private word
    const otherGet = await req(`/api/words/${customWord.id}`, { authToken: demoToken });
    assert.equal(otherGet.status, 404);

    const otherDecks = (await (await req('/api/decks', { authToken: demoToken })).json()) as {
      decks: DeckSummary[];
    };
    assert.equal(otherDecks.decks.find((d) => d.id === 'deck-custom')?.totalWords, 0);

    const otherSearch = (await (
      await req('/api/words/search?q=petrichor', { authToken: demoToken })
    ).json()) as GlobalWordSearchResponse;
    assert.equal(otherSearch.words.length, 0);

    const otherDel = await req(`/api/words/custom/${customWord.id}`, {
      method: 'DELETE',
      authToken: demoToken,
    });
    assert.equal(otherDel.status, 404);

    // Owner deletes their custom word cleanly
    const ownerDel = await req(`/api/words/custom/${customWord.id}`, {
      method: 'DELETE',
      authToken: token,
    });
    assert.equal(ownerDel.status, 200);
    assert.deepEqual(await ownerDel.json(), { deletedWordId: customWord.id });

    const afterDelGet = await req(`/api/words/${customWord.id}`, { authToken: token });
    assert.equal(afterDelGet.status, 404);
  });

  it('saves/clears personal word notes and supports one-click master ("斩词") & unmaster', async () => {
    const wordsRes = await req('/api/decks/deck-ielts/words?limit=5&offset=0', {
      authToken: token,
    });
    const wordsBody = (await wordsRes.json()) as DeckWordsResponse;
    const w0 = wordsBody.words[0];
    const w4 = wordsBody.words[4];

    const noteSaveRes = await req(`/api/words/${w4.id}/note`, {
      method: 'PUT',
      authToken: token,
      body: JSON.stringify({ note: '联想记忆：词根 + 语境例句' }),
    });
    assert.equal(noteSaveRes.status, 200);
    assert.deepEqual(await noteSaveRes.json(), {
      wordId: w4.id,
      note: '联想记忆：词根 + 语境例句',
    });

    const masterRes = await req(`/api/words/${w4.id}/master`, {
      method: 'POST',
      authToken: token,
      body: JSON.stringify({ mastered: true }),
    });
    assert.equal(masterRes.status, 200);
    const masterBody = (await masterRes.json()) as {
      wordId: string;
      progress: UserWordProgressDTO;
      intervals: IntervalPreview;
    };
    assert.equal(masterBody.progress.isMastered, true);
    assert.equal(masterBody.progress.stability, 90);
    assert.equal(masterBody.progress.scheduledDays, 90);
    assert.equal(masterBody.progress.state, 'review');
    assert.equal(masterBody.progress.note, '联想记忆：词根 + 语境例句');
    assert.ok(masterBody.intervals.good);

    const unmasterRes = await req(`/api/words/${w4.id}/master`, {
      method: 'POST',
      authToken: token,
      body: JSON.stringify({ mastered: false }),
    });
    assert.equal(unmasterRes.status, 200);
    const unmasterBody = (await unmasterRes.json()) as {
      wordId: string;
      progress: UserWordProgressDTO;
    };
    assert.equal(unmasterBody.progress.isMastered, false);
    assert.equal(unmasterBody.progress.state, 'learning');
    assert.equal(unmasterBody.progress.stability, 1);
    assert.equal(unmasterBody.progress.note, '联想记忆：词根 + 语境例句');

    const clearNoteRes = await req(`/api/words/${w4.id}/note`, {
      method: 'PUT',
      authToken: token,
      body: JSON.stringify({ note: '   ' }),
    });
    assert.equal(clearNoteRes.status, 200);
    assert.deepEqual(await clearNoteRes.json(), { wordId: w4.id, note: '' });

    const w0NoteRes = await req(`/api/words/${w0.id}/note`, {
      method: 'PUT',
      authToken: token,
      body: JSON.stringify({ note: '雅思高频必考形容词' }),
    });
    assert.equal(w0NoteRes.status, 200);
  });

  it('runs FSRS reviews with clock-skew guard, preserves notes, and supports true server-side Undo', async () => {
    const sessionRes = await req('/api/study/session', { authToken: token });
    assert.equal(sessionRes.status, 200);
    const session = (await sessionRes.json()) as StudySessionResponse;
    assert.equal(session.deck.id, 'deck-ielts');
    assert.ok(session.queue.length >= 4);

    const targetWithNote = session.queue.find((w) => w.progress?.note) ?? session.queue[0];
    const targetFresh = session.queue.find((w) => w.id !== targetWithNote.id && !w.progress)!;
    const targetBatch1 = session.queue.find(
      (w) => w.id !== targetWithNote.id && w.id !== targetFresh.id
    )!;
    const targetBatch2 = session.queue.find(
      (w) =>
        w.id !== targetWithNote.id && w.id !== targetFresh.id && w.id !== targetBatch1.id
    )!;

    const beforeMs = Date.now() - 5000;
    const spoofRes = await req('/api/study/review', {
      method: 'POST',
      authToken: token,
      body: JSON.stringify({
        wordId: targetWithNote.id,
        rating: 'good',
        mode: 'card',
        durationMs: 4200,
        clientReviewedAt: '2020-01-01T00:00:00.000Z',
      }),
    });
    assert.equal(spoofRes.status, 200);
    const spoofBody = (await spoofRes.json()) as ReviewResultResponse;
    assert.ok(new Date(spoofBody.progress.lastReviewAt!).getTime() >= beforeMs);
    assert.equal(spoofBody.progress.note, targetWithNote.progress?.note ?? '');
    assert.equal(spoofBody.todayReviewed, 1);

    const freshReviewRes = await req('/api/study/review', {
      method: 'POST',
      authToken: token,
      body: JSON.stringify({
        wordId: targetFresh.id,
        rating: 'again',
        mode: 'card',
        durationMs: 3000,
      }),
    });
    assert.equal(freshReviewRes.status, 200);

    const undoRes = await req('/api/study/undo', {
      method: 'POST',
      authToken: token,
    });
    assert.equal(undoRes.status, 200);
    const undoBody = (await undoRes.json()) as UndoReviewResponse;
    assert.equal(undoBody.undoneWordId, targetFresh.id);
    assert.equal(undoBody.word.progress, null);
    assert.equal(undoBody.todayReviewed, 1);
    assert.equal(undoBody.todayNewLearned, 1);

    const secondReviewRes = await req('/api/study/review', {
      method: 'POST',
      authToken: token,
      body: JSON.stringify({
        wordId: targetWithNote.id,
        rating: 'easy',
        mode: 'card',
        durationMs: 2500,
      }),
    });
    assert.equal(secondReviewRes.status, 200);

    const undoSecondRes = await req('/api/study/undo', {
      method: 'POST',
      authToken: token,
    });
    assert.equal(undoSecondRes.status, 200);
    const undoSecond = (await undoSecondRes.json()) as UndoReviewResponse;
    assert.equal(undoSecond.undoneWordId, targetWithNote.id);
    assert.equal(undoSecond.word.progress?.reps, 1);
    assert.equal(undoSecond.word.progress?.stability, spoofBody.progress.stability);
    assert.equal(undoSecond.word.progress?.note, spoofBody.progress.note);
    assert.equal(undoSecond.todayReviewed, 1);

    const batchRes = await req('/api/study/review/batch', {
      method: 'POST',
      authToken: token,
      body: JSON.stringify({
        reviews: [
          { wordId: targetBatch1.id, rating: 'easy', mode: 'listening', durationMs: 2800 },
          { wordId: targetBatch2.id, rating: 'again', mode: 'spelling', durationMs: 6500 },
        ],
      }),
    });
    assert.equal(batchRes.status, 200);
    const batchBody = (await batchRes.json()) as { results: ReviewResultResponse[] };
    assert.equal(batchBody.results.length, 2);
    assert.equal(batchBody.results[1].todayReviewed, 3);
    assert.ok(
      batchBody.results[0].progress.stability > batchBody.results[1].progress.stability
    );
  });

  it('serves practice sessions for deck, favorites, and mistakes sources with 3 distinct distractors', async () => {
    for (const mode of ['spelling', 'listening'] as const) {
      const res = await req(`/api/study/practice?mode=${mode}&source=deck&count=8`, {
        authToken: token,
      });
      assert.equal(res.status, 200);
      const body = (await res.json()) as PracticeSessionResponse;
      assert.equal(body.mode, mode);
      assert.equal(body.source, 'deck');
      assert.equal(body.items.length, 8);
      for (const item of body.items) {
        assert.equal(item.distractors.length, 3);
      }
    }

    const favPracticeRes = await req('/api/study/practice?mode=listening&source=favorites&count=10', {
      authToken: token,
    });
    assert.equal(favPracticeRes.status, 200);
    const favPractice = (await favPracticeRes.json()) as PracticeSessionResponse;
    assert.equal(favPractice.source, 'favorites');
    assert.equal(favPractice.deckTitle, '收藏生词本');
    assert.ok(favPractice.items.length >= 1);

    const mistakeRes = await req('/api/study/practice?mode=spelling&source=mistakes&count=10', {
      authToken: token,
    });
    assert.equal(mistakeRes.status, 200);
    const mistakeBody = (await mistakeRes.json()) as PracticeSessionResponse;
    assert.equal(mistakeBody.source, 'mistakes');
    assert.equal(mistakeBody.deckTitle, '易错强化本');
    assert.ok(mistakeBody.items.length >= 1);
  });

  it('returns stats overview with v0.3.0 telemetry (recentReviews, ratingBreakdown, hourlyDistribution, timezone) and exports CSV/JSON', async () => {
    const res = await req('/api/stats/overview', { authToken: token });
    assert.equal(res.status, 200);
    const stats = (await res.json()) as StatsOverviewResponse;
    assert.equal(stats.heatmap.length, 112);
    assert.equal(stats.forecast.length, 7);
    assert.ok(stats.streakDays >= 1);
    assert.equal(stats.todayReviewed, 3);
    assert.equal(stats.timezone, 'Asia/Shanghai');

    // Verify new v0.3.0 telemetry fields
    assert.equal(stats.recentReviews.length, 3);
    assert.ok(stats.recentReviews[0].word.length > 0);
    assert.ok(stats.recentReviews[0].meaningZh.length > 0);
    assert.equal(
      stats.ratingBreakdown.again +
        stats.ratingBreakdown.hard +
        stats.ratingBreakdown.good +
        stats.ratingBreakdown.easy,
      3
    );
    assert.equal(stats.ratingBreakdown.good, 1);
    assert.equal(stats.ratingBreakdown.easy, 1);
    assert.equal(stats.ratingBreakdown.again, 1);

    assert.equal(stats.hourlyDistribution.length, 24);
    assert.equal(stats.hourlyDistribution[0].hour, 0);
    assert.equal(stats.hourlyDistribution[23].hour, 23);
    assert.equal(
      stats.hourlyDistribution.reduce((sum, b) => sum + b.count, 0),
      3
    );

    const demoStatsRes = await req('/api/stats/overview', { authToken: demoToken });
    const demoStats = (await demoStatsRes.json()) as StatsOverviewResponse;
    assert.ok(demoStats.streakDays >= 10);
    assert.equal(demoStats.recentReviews.length, 12);
    assert.ok(demoStats.hourlyDistribution.reduce((s, b) => s + b.count, 0) >= 50);

    // Export CSV (wire-level UTF-8 BOM bytes)
    const csvRes = await req('/api/stats/export?format=csv', { authToken: token });
    assert.equal(csvRes.status, 200);
    const csvBytes = new Uint8Array(await csvRes.arrayBuffer());
    assert.deepEqual(Array.from(csvBytes.slice(0, 3)), [0xef, 0xbb, 0xbf]);
    const csvText = new TextDecoder('utf-8').decode(csvBytes.slice(3));
    assert.ok(csvText.includes('雅思高频必考形容词'));

    // Export JSON (v0.3.0)
    const jsonRes = await req('/api/stats/export?format=json', { authToken: token });
    assert.equal(jsonRes.status, 200);
    const backup = (await jsonRes.json()) as {
      version: string;
      user: UserProfile;
      words: Array<{ word: string }>;
      dailyCheckins: Array<{ date: string }>;
    };
    assert.equal(backup.version, '0.3.0');
    assert.equal(backup.user.username, 'alice_word');
    assert.ok(backup.words.length >= 3);
  });

  it('returns leaderboard across all 4 periods and supports daily friend cheers toggle with self-cheer guard', async () => {
    const periods: LeaderboardPeriod[] = ['today', 'week', 'streak', 'mastered'];
    let initialDemoCheers = 0;

    for (const period of periods) {
      const res = await req(`/api/leaderboard?period=${period}`, { authToken: token });
      assert.equal(res.status, 200);
      const board = (await res.json()) as LeaderboardResponse;
      assert.equal(board.period, period);
      assert.ok(board.entries.length >= 6);
      assert.ok(board.currentUserRank);
      assert.equal(board.currentUserRank?.isCurrentUser, true);

      const demoEntry = board.entries.find((e) => e.userId === 'user-demo');
      assert.ok(demoEntry);
      assert.equal(typeof demoEntry.cheersCount, 'number');
      assert.equal(demoEntry.cheeredByMe, false);
      if (period === 'today') {
        initialDemoCheers = demoEntry.cheersCount;
        assert.ok(initialDemoCheers >= 1, 'Demo account should have seeded companion cheers');
      }

      for (let i = 1; i < board.entries.length; i += 1) {
        assert.ok(board.entries[i - 1].score >= board.entries[i].score);
      }
    }

    // Self-cheer must return 400
    const selfCheerRes = await req(`/api/leaderboard/${userId}/cheer`, {
      method: 'POST',
      authToken: token,
    });
    assert.equal(selfCheerRes.status, 400);

    // Cheer demo ON
    const cheerOnRes = await req('/api/leaderboard/user-demo/cheer', {
      method: 'POST',
      authToken: token,
    });
    assert.equal(cheerOnRes.status, 200);
    const cheerOn = (await cheerOnRes.json()) as CheerResponse;
    assert.equal(cheerOn.targetUserId, 'user-demo');
    assert.equal(cheerOn.cheeredByMe, true);
    assert.equal(cheerOn.cheersCount, initialDemoCheers + 1);

    // Verify reflected on GET /api/leaderboard
    const boardAfterOn = (await (
      await req('/api/leaderboard?period=today', { authToken: token })
    ).json()) as LeaderboardResponse;
    const demoAfterOn = boardAfterOn.entries.find((e) => e.userId === 'user-demo')!;
    assert.equal(demoAfterOn.cheeredByMe, true);
    assert.equal(demoAfterOn.cheersCount, initialDemoCheers + 1);

    // Cheer demo OFF (toggle)
    const cheerOffRes = await req('/api/leaderboard/user-demo/cheer', {
      method: 'POST',
      authToken: token,
    });
    assert.equal(cheerOffRes.status, 200);
    const cheerOff = (await cheerOffRes.json()) as CheerResponse;
    assert.equal(cheerOff.cheeredByMe, false);
    assert.equal(cheerOff.cheersCount, initialDemoCheers);
  });

  it('validates audio word parameter and serves cached mp3 audio', async () => {
    const invalidRes = await req('/api/audio/..%2Fetc%2Fpasswd');
    assert.equal(invalidRes.status, 400);

    const usDir = path.join(tempAudioDir, 'us');
    fs.mkdirSync(usDir, { recursive: true });
    const dummyMp3 = Buffer.alloc(1024, 0x49);
    fs.writeFileSync(path.join(usDir, 'sensible.mp3'), dummyMp3);

    const hitRes = await req('/api/audio/sensible?accent=us');
    assert.equal(hitRes.status, 200);
    assert.equal(hitRes.headers.get('content-type'), 'audio/mpeg');
    assert.match(hitRes.headers.get('cache-control') ?? '', /immutable/);
    const bytes = await hitRes.arrayBuffer();
    assert.equal(bytes.byteLength, 1024);
  });
});
