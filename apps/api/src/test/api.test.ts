import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import type {
  AuthResponse,
  DeckSummary,
  DeckWordsResponse,
  LeaderboardPeriod,
  LeaderboardResponse,
  PracticeSessionResponse,
  ReviewResultResponse,
  StatsOverviewResponse,
  StudySessionResponse,
  StudyWordItem,
  UserProfile,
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
    // Prefers full sentence (>= 4 words) first and cleans stray space before period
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
      assert.ok(firstRun.totalWords >= 18000, `Expected >= 18000 total words, got ${firstRun.totalWords}`);

      // Second run skips re-importing existing decks instantaneously
      const t0 = Date.now();
      const secondRun = importDictsFromDirectory(db, dictsDir);
      const elapsedMs = Date.now() - t0;
      assert.equal(secondRun.totalWords, firstRun.totalWords);
      assert.ok(elapsedMs < 200, `Idempotent skip should be fast, took ${elapsedMs}ms`);
    } finally {
      db.close();
    }
  });
});

describe('YESword API Integration Suite', () => {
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

  it('GET /api/health reports service health and invite status', async () => {
    const res = await req('/api/health');
    assert.equal(res.status, 200);
    const body = (await res.json()) as { ok: boolean; version: string; inviteRequired: boolean };
    assert.equal(body.ok, true);
    assert.equal(body.version, '0.1.0');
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

    // Duplicate registration returns 409
    const dupRes = await req('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        username: 'alice_word',
        email: 'other@example.com',
        password: 'password123',
      }),
    });
    assert.equal(dupRes.status, 409);

    // Login via email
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

    // Login demo account via username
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

    // GET /api/auth/me
    const meRes = await req('/api/auth/me', { authToken: token });
    assert.equal(meRes.status, 200);
    const meBody = (await meRes.json()) as { user: UserProfile };
    assert.equal(meBody.user.email, 'alice@example.com');

    // PATCH /api/auth/me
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

  it('lists 5 decks, selects deck, searches words with pagination, and toggles favorites', async () => {
    const decksRes = await req('/api/decks', { authToken: token });
    assert.equal(decksRes.status, 200);
    const { decks } = (await decksRes.json()) as { decks: DeckSummary[] };
    assert.equal(decks.length, 5);

    const totalSeededWords = decks.reduce((sum, d) => sum + d.totalWords, 0);
    assert.equal(totalSeededWords, 5 * 250);

    // Select deck-cet6 then switch back to deck-ielts
    const selectRes = await req('/api/decks/deck-cet6/select', {
      method: 'POST',
      authToken: token,
    });
    assert.equal(selectRes.status, 200);
    const selectBody = (await selectRes.json()) as { user: UserProfile; deck: DeckSummary };
    assert.equal(selectBody.user.activeDeckId, 'deck-cet6');
    assert.equal(selectBody.deck.isActive, true);

    await req('/api/decks/deck-ielts/select', { method: 'POST', authToken: token });

    // Paginated word listing in deck-ielts
    const wordsRes = await req('/api/decks/deck-ielts/words?limit=20&offset=0', {
      authToken: token,
    });
    assert.equal(wordsRes.status, 200);
    const wordsBody = (await wordsRes.json()) as DeckWordsResponse;
    assert.equal(wordsBody.words.length, 20);
    assert.equal(wordsBody.total, 250);
    const firstWord = wordsBody.words[0];
    assert.ok(firstWord.word.length > 0);
    assert.ok(firstWord.meaningZh.length > 0);
    assert.ok(firstWord.intervals.good);

    // Search by keyword
    const searchRes = await req(
      `/api/decks/deck-ielts/words?q=${encodeURIComponent(firstWord.word)}`,
      { authToken: token }
    );
    assert.equal(searchRes.status, 200);
    const searchBody = (await searchRes.json()) as DeckWordsResponse;
    assert.ok(searchBody.words.some((w) => w.id === firstWord.id));

    // Toggle favorite ON
    const favOnRes = await req(`/api/words/${firstWord.id}/favorite`, {
      method: 'POST',
      authToken: token,
    });
    assert.equal(favOnRes.status, 200);
    const favOn = (await favOnRes.json()) as { wordId: string; isFavorite: boolean };
    assert.equal(favOn.isFavorite, true);

    // Verify in favorites list
    const favListRes = await req('/api/words/favorites', { authToken: token });
    assert.equal(favListRes.status, 200);
    const favList = (await favListRes.json()) as { words: StudyWordItem[] };
    assert.ok(favList.words.some((w) => w.id === firstWord.id));

    // Filter deck words by favorite
    const favFilterRes = await req('/api/decks/deck-ielts/words?filter=favorite', {
      authToken: token,
    });
    const favFilter = (await favFilterRes.json()) as DeckWordsResponse;
    assert.equal(favFilter.total, 1);
  });

  it('runs FSRS study session, single review, and batch review accurately', async () => {
    const sessionRes = await req('/api/study/session', { authToken: token });
    assert.equal(sessionRes.status, 200);
    const session = (await sessionRes.json()) as StudySessionResponse;
    assert.equal(session.deck.id, 'deck-ielts');
    assert.ok(session.queue.length >= 4);

    const target1 = session.queue[0];
    const target2 = session.queue[1];
    const target3 = session.queue[2];

    // Single review with 'good'
    const reviewRes = await req('/api/study/review', {
      method: 'POST',
      authToken: token,
      body: JSON.stringify({
        wordId: target1.id,
        rating: 'good',
        mode: 'card',
        durationMs: 4200,
      }),
    });
    assert.equal(reviewRes.status, 200);
    const reviewBody = (await reviewRes.json()) as ReviewResultResponse;
    assert.equal(reviewBody.wordId, target1.id);
    assert.ok(reviewBody.progress.stability > 0);
    assert.equal(reviewBody.progress.reps, 1);
    assert.ok(new Date(reviewBody.progress.dueAt).getTime() > Date.now());
    assert.equal(reviewBody.todayReviewed, 1);
    assert.equal(reviewBody.todayNewLearned, 1);
    assert.equal(reviewBody.streakDays, 1);

    // Batch review with 'easy' & 'hard'
    const batchRes = await req('/api/study/review/batch', {
      method: 'POST',
      authToken: token,
      body: JSON.stringify({
        reviews: [
          { wordId: target2.id, rating: 'easy', mode: 'listening', durationMs: 2800 },
          { wordId: target3.id, rating: 'hard', mode: 'spelling', durationMs: 6500 },
        ],
      }),
    });
    assert.equal(batchRes.status, 200);
    const batchBody = (await batchRes.json()) as { results: ReviewResultResponse[] };
    assert.equal(batchBody.results.length, 2);
    assert.equal(batchBody.results[1].todayReviewed, 3);
    assert.equal(batchBody.results[1].todayNewLearned, 3);
    assert.ok(
      batchBody.results[0].progress.stability > batchBody.results[1].progress.stability,
      'Easy rating should produce higher FSRS stability than Hard on a new card'
    );
  });

  it('serves spelling and listening practice sessions with 3 distinct distractors', async () => {
    for (const mode of ['spelling', 'listening'] as const) {
      const res = await req(`/api/study/practice?mode=${mode}&count=10`, {
        authToken: token,
      });
      assert.equal(res.status, 200);
      const body = (await res.json()) as PracticeSessionResponse;
      assert.equal(body.mode, mode);
      assert.equal(body.items.length, 10);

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
  });

  it('returns rich stats overview with 112-day heatmap and 7-day forecast', async () => {
    const res = await req('/api/stats/overview', { authToken: token });
    assert.equal(res.status, 200);
    const stats = (await res.json()) as StatsOverviewResponse;
    assert.equal(stats.heatmap.length, 112);
    assert.equal(stats.forecast.length, 7);
    assert.ok(stats.streakDays >= 1);
    assert.equal(stats.todayReviewed, 3);
    assert.ok(stats.recentQuote.en.length > 0);
    assert.ok(stats.recentQuote.zh.length > 0);

    // Demo account should have lively seeded streak & forecast history
    const demoStatsRes = await req('/api/stats/overview', { authToken: demoToken });
    assert.equal(demoStatsRes.status, 200);
    const demoStats = (await demoStatsRes.json()) as StatsOverviewResponse;
    assert.ok(demoStats.streakDays >= 10);
    assert.ok(demoStats.totalLearned >= 10);
    assert.ok(demoStats.retentionRate >= 70);
  });

  it('returns ranked leaderboard entries across all 4 periods', async () => {
    const periods: LeaderboardPeriod[] = ['today', 'week', 'streak', 'mastered'];
    for (const period of periods) {
      const res = await req(`/api/leaderboard?period=${period}`, { authToken: token });
      assert.equal(res.status, 200);
      const board = (await res.json()) as LeaderboardResponse;
      assert.equal(board.period, period);
      assert.ok(board.entries.length >= 6); // demo + 4 companions + alice_word
      assert.ok(board.currentUserRank);
      assert.equal(board.currentUserRank?.isCurrentUser, true);

      // Verify descending sort order by score
      for (let i = 1; i < board.entries.length; i += 1) {
        assert.ok(board.entries[i - 1].score >= board.entries[i].score);
      }
    }
  });

  it('validates audio word parameter and serves cached mp3 audio', async () => {
    const invalidRes = await req('/api/audio/..%2Fetc%2Fpasswd');
    assert.equal(invalidRes.status, 400);

    // Pre-seed a fake >500B cached mp3 to verify cache hit without relying on network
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
