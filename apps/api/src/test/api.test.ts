import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, before, describe, it } from 'node:test';
import type {
  AuthResponse,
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
import { SEED_DECKS } from '../data/decks.js';
import {
  importDictsFromDirectory,
  parseDictContent,
  resolveDictsDir,
} from '../db/import-dict.js';
import { initDatabase } from '../db/index.js';
import { createApp, type CreatedApp } from '../index.js';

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
      // Simulate v0.1.0 tables lacking note & prev_progress_json columns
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

      // Run v0.2.0 initDatabase twice (must be idempotent)
      const upgraded = initDatabase(legacyDbPath);
      const uwpCols = (upgraded.prepare('PRAGMA table_info(user_word_progress)').all() as Array<{ name: string }>).map(
        (c) => c.name
      );
      const rlCols = (upgraded.prepare('PRAGMA table_info(review_logs)').all() as Array<{ name: string }>).map(
        (c) => c.name
      );
      assert.ok(uwpCols.includes('note'));
      assert.ok(rlCols.includes('prev_progress_json'));

      const preserved = upgraded
        .prepare('SELECT is_favorite, note FROM user_word_progress WHERE user_id = ? AND word_id = ?')
        .get('u1', 'w1') as { is_favorite: number; note: string };
      assert.equal(preserved.is_favorite, 1);
      assert.equal(preserved.note, '');
      upgraded.close();

      // Second initDatabase run should succeed cleanly
      const recheck = initDatabase(legacyDbPath);
      recheck.close();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

describe('YESword API Integration Suite (v0.2.0)', () => {
  let created: CreatedApp;
  let tempAudioDir: string;
  let token = '';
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

  it('GET /api/health reports service health and v0.2.0 version', async () => {
    const res = await req('/api/health');
    assert.equal(res.status, 200);
    const body = (await res.json()) as { ok: boolean; version: string; inviteRequired: boolean };
    assert.equal(body.ok, true);
    assert.equal(body.version, '0.2.0');
    assert.equal(body.inviteRequired, false);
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
      // Send 25 login requests from the same forwarded IP (all invalid -> 401), then 26th -> 429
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
  });

  it('changes password for personal accounts and blocks demo account password changes', async () => {
    // Demo user cannot change password
    const demoChangeRes = await req('/api/auth/password', {
      method: 'POST',
      authToken: demoToken,
      body: JSON.stringify({
        currentPassword: 'yesword123',
        newPassword: 'newpassword123',
      }),
    });
    assert.equal(demoChangeRes.status, 403);

    // Wrong current password returns 401
    const wrongRes = await req('/api/auth/password', {
      method: 'POST',
      authToken: token,
      body: JSON.stringify({
        currentPassword: 'wrong-password',
        newPassword: 'newpassword456',
      }),
    });
    assert.equal(wrongRes.status, 401);

    // Valid password change succeeds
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

    // Old password rejected, new password works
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

  it('lists 5 decks, selects deck, searches words, and performs global cross-deck search with ranking & dedup', async () => {
    const decksRes = await req('/api/decks', { authToken: token });
    assert.equal(decksRes.status, 200);
    const { decks } = (await decksRes.json()) as { decks: DeckSummary[] };
    assert.equal(decks.length, 5);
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

    // Paginated word listing
    const wordsRes = await req('/api/decks/deck-ielts/words?limit=20&offset=0', {
      authToken: token,
    });
    assert.equal(wordsRes.status, 200);
    const wordsBody = (await wordsRes.json()) as DeckWordsResponse;
    assert.equal(wordsBody.words.length, 20);
    assert.equal(wordsBody.total, 250);
    const firstWord = wordsBody.words[0]; // 'sensible'

    // Empty global search returns empty array
    const emptySearchRes = await req('/api/words/search?q=   ', { authToken: token });
    assert.equal(emptySearchRes.status, 200);
    assert.deepEqual(await emptySearchRes.json(), { query: '', words: [] });

    // Global cross-deck search: exact match ranked first, deduplicated by lowercase word
    const globalRes = await req(
      `/api/words/search?q=${encodeURIComponent(firstWord.word)}&limit=15`,
      { authToken: token }
    );
    assert.equal(globalRes.status, 200);
    const globalBody = (await globalRes.json()) as GlobalWordSearchResponse;
    assert.equal(globalBody.query, firstWord.word);
    assert.ok(globalBody.words.length >= 1);
    assert.equal(globalBody.words[0].word.toLowerCase(), firstWord.word.toLowerCase());
    assert.equal(globalBody.words[0].deckId, 'deck-ielts', 'Active deck should be preferred on exact match');

    // Verify prefix search deduplicates across all 5 decks
    const prefixRes = await req('/api/words/search?q=re&limit=25', { authToken: token });
    assert.equal(prefixRes.status, 200);
    const prefixBody = (await prefixRes.json()) as GlobalWordSearchResponse;
    assert.ok(prefixBody.words.length > 0);
    const lowerSet = new Set(prefixBody.words.map((w) => w.word.toLowerCase()));
    assert.equal(lowerSet.size, prefixBody.words.length, 'Global search results must be deduplicated');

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

  it('saves/clears personal word notes and supports one-click master ("斩词") & unmaster', async () => {
    const wordsRes = await req('/api/decks/deck-ielts/words?limit=5&offset=0', {
      authToken: token,
    });
    const wordsBody = (await wordsRes.json()) as DeckWordsResponse;
    const w0 = wordsBody.words[0];
    const w4 = wordsBody.words[4];

    // Save note on a word without prior progress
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

    // One-click master ("斩词") preserves note and sets stability=90, isMastered=true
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

    // Unmaster resets to learning, stability=1, isMastered=false, still preserving note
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

    // Clear note
    const clearNoteRes = await req(`/api/words/${w4.id}/note`, {
      method: 'PUT',
      authToken: token,
      body: JSON.stringify({ note: '   ' }),
    });
    assert.equal(clearNoteRes.status, 200);
    assert.deepEqual(await clearNoteRes.json(), { wordId: w4.id, note: '' });

    // Save note on w0 (favorited) and verify it survives review later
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

    // Find w0 (the favorited word with a personal note) and another fresh word
    const targetWithNote = session.queue.find((w) => w.progress?.note) ?? session.queue[0];
    const targetFresh = session.queue.find((w) => w.id !== targetWithNote.id && !w.progress)!;
    const targetBatch1 = session.queue.find(
      (w) => w.id !== targetWithNote.id && w.id !== targetFresh.id
    )!;
    const targetBatch2 = session.queue.find(
      (w) =>
        w.id !== targetWithNote.id && w.id !== targetFresh.id && w.id !== targetBatch1.id
    )!;

    // Submit review with spoofed out-of-window clientReviewedAt (year 2020 -> must clamp to server now)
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
    assert.ok(
      new Date(spoofBody.progress.lastReviewAt!).getTime() >= beforeMs,
      'Out-of-range clientReviewedAt must be rejected/clamped to server time'
    );
    assert.equal(
      spoofBody.progress.note,
      targetWithNote.progress?.note ?? '',
      'Personal note must be preserved across reviews'
    );
    assert.equal(spoofBody.todayReviewed, 1);

    // Review a completely fresh word with 'again' (making it a mistake candidate), then undo it!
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
    const freshReview = (await freshReviewRes.json()) as ReviewResultResponse;
    assert.equal(freshReview.todayReviewed, 2);
    assert.equal(freshReview.todayNewLearned, 2);

    // Undo the fresh word review -> row should be removed and counts decremented back to 1
    const undoRes = await req('/api/study/undo', {
      method: 'POST',
      authToken: token,
    });
    assert.equal(undoRes.status, 200);
    const undoBody = (await undoRes.json()) as UndoReviewResponse;
    assert.equal(undoBody.undoneWordId, targetFresh.id);
    assert.equal(undoBody.word.id, targetFresh.id);
    assert.equal(undoBody.word.progress, null);
    assert.equal(undoBody.word.isNew, true);
    assert.equal(undoBody.todayReviewed, 1);
    assert.equal(undoBody.todayNewLearned, 1);

    // Re-review targetWithNote (2nd review), then Undo -> restores 1st review FSRS snapshot & keeps note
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
    const secondReview = (await secondReviewRes.json()) as ReviewResultResponse;
    assert.equal(secondReview.progress.reps, 2);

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

    // Batch review including an 'again' rating (creates a mistake word for practice source=mistakes)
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
      batchBody.results[0].progress.stability > batchBody.results[1].progress.stability,
      'Easy rating should produce higher FSRS stability than Again on a new card'
    );
  });

  it('serves practice sessions for deck, favorites, and mistakes sources with 3 distinct distractors', async () => {
    // Deck mode (spelling & listening)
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
        const ids = new Set([item.word.id, ...item.distractors.map((d) => d.wordId)]);
        const meanings = new Set([
          item.word.meaningZh,
          ...item.distractors.map((d) => d.meaningZh),
        ]);
        assert.equal(ids.size, 4);
        assert.equal(meanings.size, 4);
      }
    }

    // Favorites source
    const favPracticeRes = await req('/api/study/practice?mode=listening&source=favorites&count=10', {
      authToken: token,
    });
    assert.equal(favPracticeRes.status, 200);
    const favPractice = (await favPracticeRes.json()) as PracticeSessionResponse;
    assert.equal(favPractice.source, 'favorites');
    assert.equal(favPractice.deckTitle, '收藏生词本');
    assert.ok(favPractice.items.length >= 1);
    for (const item of favPractice.items) {
      assert.equal(item.word.progress?.isFavorite, true);
      assert.equal(item.distractors.length, 3);
    }

    // Mistakes source
    const mistakeRes = await req('/api/study/practice?mode=spelling&source=mistakes&count=10', {
      authToken: token,
    });
    assert.equal(mistakeRes.status, 200);
    const mistakeBody = (await mistakeRes.json()) as PracticeSessionResponse;
    assert.equal(mistakeBody.source, 'mistakes');
    assert.equal(mistakeBody.deckTitle, '易错强化本');
    assert.ok(mistakeBody.items.length >= 1);
    for (const item of mistakeBody.items) {
      assert.equal(item.distractors.length, 3);
    }
  });

  it('returns stats overview and exports vocabulary as UTF-8 BOM CSV and v0.2.0 JSON', async () => {
    const res = await req('/api/stats/overview', { authToken: token });
    assert.equal(res.status, 200);
    const stats = (await res.json()) as StatsOverviewResponse;
    assert.equal(stats.heatmap.length, 112);
    assert.equal(stats.forecast.length, 7);
    assert.ok(stats.streakDays >= 1);
    assert.equal(stats.todayReviewed, 3);

    const demoStatsRes = await req('/api/stats/overview', { authToken: demoToken });
    const demoStats = (await demoStatsRes.json()) as StatsOverviewResponse;
    assert.ok(demoStats.streakDays >= 10);
    assert.ok(demoStats.totalLearned >= 10);

    // Export CSV (verify exact wire-level UTF-8 BOM bytes 0xEF 0xBB 0xBF)
    const csvRes = await req('/api/stats/export?format=csv', { authToken: token });
    assert.equal(csvRes.status, 200);
    assert.match(csvRes.headers.get('content-type') ?? '', /text\/csv/);
    assert.match(
      csvRes.headers.get('content-disposition') ?? '',
      /attachment; filename="yesword-vocabulary-\d{4}-\d{2}-\d{2}\.csv"/
    );
    const csvBytes = new Uint8Array(await csvRes.arrayBuffer());
    assert.deepEqual(
      Array.from(csvBytes.slice(0, 3)),
      [0xef, 0xbb, 0xbf],
      'CSV export must begin with raw UTF-8 BOM bytes'
    );
    const csvText = new TextDecoder('utf-8').decode(csvBytes.slice(3));
    const csvLines = csvText.trim().split(/\r?\n/);
    assert.equal(
      csvLines[0],
      'word,phonetic_us,pos,meaning_zh,state,is_favorite,is_mastered,reps,lapses,stability_days,due_at,note'
    );
    assert.ok(csvLines.length >= 4);
    assert.ok(csvText.includes('雅思高频必考形容词'));

    // Export JSON
    const jsonRes = await req('/api/stats/export?format=json', { authToken: token });
    assert.equal(jsonRes.status, 200);
    assert.match(jsonRes.headers.get('content-type') ?? '', /application\/json/);
    assert.match(
      jsonRes.headers.get('content-disposition') ?? '',
      /attachment; filename="yesword-backup-\d{4}-\d{2}-\d{2}\.json"/
    );
    const backup = (await jsonRes.json()) as {
      exportedAt: string;
      version: string;
      user: UserProfile;
      words: Array<{ word: string; note: string }>;
      dailyCheckins: Array<{ date: string; reviewedCount: number }>;
    };
    assert.equal(backup.version, '0.2.0');
    assert.equal(backup.user.username, 'alice_word');
    assert.ok(backup.words.length >= 3);
    assert.ok(backup.dailyCheckins.length >= 1);
  });

  it('returns ranked leaderboard entries across all 4 periods', async () => {
    const periods: LeaderboardPeriod[] = ['today', 'week', 'streak', 'mastered'];
    for (const period of periods) {
      const res = await req(`/api/leaderboard?period=${period}`, { authToken: token });
      assert.equal(res.status, 200);
      const board = (await res.json()) as LeaderboardResponse;
      assert.equal(board.period, period);
      assert.ok(board.entries.length >= 6);
      assert.ok(board.currentUserRank);
      assert.equal(board.currentUserRank?.isCurrentUser, true);

      for (let i = 1; i < board.entries.length; i += 1) {
        assert.ok(board.entries[i - 1].score >= board.entries[i].score);
      }
    }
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
