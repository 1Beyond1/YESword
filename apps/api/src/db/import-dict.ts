import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import type {
  WordDerivative,
  WordDetail,
  WordExample,
  WordSynonym,
} from '@yesword/shared';
import { SEED_DECKS } from '../data/decks.js';
import type { DeckSeed } from '../types.js';
import { runInTransaction } from './index.js';
import { toPlainRow } from './queries.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const API_ROOT = path.resolve(__dirname, '../..');

interface DeckFileRule {
  deckId: string;
  patterns: RegExp[];
}

const DECK_FILE_RULES: DeckFileRule[] = [
  {
    deckId: 'deck-cet4',
    patterns: [/^cet4\./i, /^cet4/i, /cet[-_ ]?4/i, /四级/],
  },
  {
    deckId: 'deck-cet6',
    patterns: [/^cet6\./i, /^cet6/i, /cet[-_ ]?6/i, /六级/],
  },
  {
    deckId: 'deck-kaoyan',
    patterns: [/^kaoyan\./i, /^kaoyan/i, /kaoyan/i, /考研/],
  },
  {
    deckId: 'deck-ielts',
    patterns: [/^ielts\./i, /^ielts/i, /ielts/i, /雅思/],
  },
  {
    deckId: 'deck-toefl',
    patterns: [/^toefl\./i, /^toefl/i, /toefl/i, /托福/],
  },
];

const SUPPORTED_EXT_RE = /\.(jsonl\.gz|json\.gz|jsonl|json)$/i;

function normalizePhonetic(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const cleaned = raw.trim().replace(/^[/[\s]+|[/\]\s]+$/g, '');
  if (!cleaned) return '';
  return `/${cleaned}/`;
}

function normalizePos(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const token = raw.trim().replace(/\.+$/, '').toLowerCase();
  if (!token) return '';
  if (token === 'vt' || token === 'vi' || token === 'v') return 'v.';
  if (token === 'n') return 'n.';
  if (token === 'adj' || token === 'a') return 'adj.';
  if (token === 'adv' || token === 'ad') return 'adv.';
  if (token === 'prep') return 'prep.';
  if (token === 'conj') return 'conj.';
  if (token === 'pron') return 'pron.';
  if (token === 'num') return 'num.';
  if (token === 'int' || token === 'interj') return 'int.';
  if (token === 'art') return 'art.';
  return token.endsWith('.') ? token : `${token}.`;
}

function cleanText(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/\(\s+/g, '(')
    .replace(/\s+\)/g, ')')
    .trim();
}

function isObjectRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Parse a single kajweb/dict (or KyleBing full_line_jsonl) entry.
 */
function parseKajwebEntry(
  raw: Record<string, unknown>,
  deck: DeckSeed,
  index: number
): WordDetail | null {
  const contentOuter = isObjectRecord(raw.content) ? raw.content : null;
  const wordObj = contentOuter && isObjectRecord(contentOuter.word) ? contentOuter.word : null;
  const inner = wordObj && isObjectRecord(wordObj.content) ? wordObj.content : null;
  if (!inner) return null;

  const headWord = cleanText(raw.headWord ?? wordObj?.wordHead);
  if (!headWord) return null;

  const rankNum = Number(raw.wordRank);
  const frequencyRank = Number.isFinite(rankNum) && rankNum > 0 ? Math.floor(rankNum) : index + 1;

  const usPhone = normalizePhonetic(inner.usphone ?? inner.phone ?? inner.ukphone);
  const ukPhone = normalizePhonetic(inner.ukphone ?? inner.phone ?? inner.usphone);

  // Translations (join up to 3 cleanly)
  const transList = Array.isArray(inner.trans) ? inner.trans : [];
  const posList: string[] = [];
  const zhEntries: Array<{ pos: string; text: string }> = [];
  const enParts: string[] = [];

  for (const t of transList) {
    if (!isObjectRecord(t)) continue;
    const p = normalizePos(t.pos);
    if (p && !posList.includes(p)) posList.push(p);
    const zh = cleanText(t.tranCn);
    if (zh) {
      zhEntries.push({ pos: p, text: zh });
    }
    const en = cleanText(t.tranOther);
    if (en) enParts.push(en);
  }

  const pos = posList[0] || 'n.';
  const topZh = zhEntries.slice(0, 3);
  const distinctPosCount = new Set(topZh.map((e) => e.pos).filter(Boolean)).size;
  const meaningZh =
    topZh.length === 0
      ? '待补充释义'
      : distinctPosCount <= 1
        ? topZh.map((e) => e.text).join('；')
        : topZh.map((e) => (e.pos ? `${e.pos} ${e.text}` : e.text)).join('；');
  const meaningEn = enParts[0] ?? '';

  // Examples: prefer full sentences (>= 4 words), up to 3; fallback to phrases up to 2
  const sentenceObj = isObjectRecord(inner.sentence) ? inner.sentence : null;
  const rawSentences =
    sentenceObj && Array.isArray(sentenceObj.sentences) ? sentenceObj.sentences : [];

  const fullSentences: WordExample[] = [];
  const shortSentences: WordExample[] = [];

  for (const s of rawSentences) {
    if (!isObjectRecord(s)) continue;
    const en = cleanText(s.sContent);
    const zh = cleanText(s.sCn);
    if (!en || !zh) continue;
    const wordCount = en.split(/\s+/).filter(Boolean).length;
    const item: WordExample = { en, zh, source: '精选例句' };
    if (wordCount >= 4) {
      fullSentences.push(item);
    } else {
      shortSentences.push(item);
    }
  }

  const examples: WordExample[] = [...fullSentences, ...shortSentences].slice(0, 3);

  const phraseObj = isObjectRecord(inner.phrase) ? inner.phrase : null;
  const rawPhrases = phraseObj && Array.isArray(phraseObj.phrases) ? phraseObj.phrases : [];
  const validPhrases: Array<{ en: string; zh: string }> = [];
  for (const ph of rawPhrases) {
    if (!isObjectRecord(ph)) continue;
    const en = cleanText(ph.pContent);
    const zh = cleanText(ph.pCn);
    if (en && zh) {
      validPhrases.push({ en, zh });
    }
  }

  if (examples.length === 0) {
    for (const ph of validPhrases.slice(0, 2)) {
      examples.push({ en: ph.en, zh: ph.zh, source: '常用搭配' });
    }
  }

  // Etymology / memory hint from remMethod.val (fallback to top collocations)
  const remMethod = isObjectRecord(inner.remMethod) ? inner.remMethod : null;
  let etymology = cleanText(remMethod?.val);
  if (!etymology && validPhrases.length > 0) {
    const hints = validPhrases.slice(0, 2).map((ph) => `${ph.en}（${ph.zh}）`);
    etymology = `常用搭配：${hints.join('；')}`;
  }

  // Derivatives from relWord.rels (up to 6)
  const derivatives: WordDerivative[] = [];
  const relWordObj = isObjectRecord(inner.relWord) ? inner.relWord : null;
  const rels = relWordObj && Array.isArray(relWordObj.rels) ? relWordObj.rels : [];
  const seenDerivs = new Set<string>([headWord.toLowerCase()]);
  for (const rel of rels) {
    if (derivatives.length >= 6) break;
    if (!isObjectRecord(rel)) continue;
    const relPos = normalizePos(rel.pos);
    const relWords = Array.isArray(rel.words) ? rel.words : [];
    for (const rw of relWords) {
      if (derivatives.length >= 6) break;
      if (!isObjectRecord(rw)) continue;
      const w = cleanText(rw.hwd);
      const tran = cleanText(rw.tran);
      if (w && tran && !seenDerivs.has(w.toLowerCase())) {
        seenDerivs.add(w.toLowerCase());
        derivatives.push({ word: w, pos: relPos, meaning: tran });
      }
    }
  }

  // Synonyms from syno.synos (up to 4 groups, joining first 2-3 representative words per group)
  const synonyms: WordSynonym[] = [];
  const synoObj = isObjectRecord(inner.syno) ? inner.syno : null;
  const synos = synoObj && Array.isArray(synoObj.synos) ? synoObj.synos : [];
  for (const syn of synos) {
    if (synonyms.length >= 4) break;
    if (!isObjectRecord(syn)) continue;
    const synPos = normalizePos(syn.pos);
    const synTran = cleanText(syn.tran);
    const hwds = Array.isArray(syn.hwds) ? syn.hwds : [];
    const words = hwds
      .filter(isObjectRecord)
      .map((h) => cleanText(h.w))
      .filter((w) => w && w.toLowerCase() !== headWord.toLowerCase())
      .slice(0, 3);
    if (words.length === 0) continue;
    synonyms.push({
      word: words.join(' / '),
      diff: synTran ? `${synPos ? `${synPos} ` : ''}${synTran}` : '近义表达',
    });
  }

  // Concise tags (max 3)
  const tags: string[] = [deck.category];
  if (Number(inner.star ?? 0) > 0) {
    tags.push('高频');
  }
  for (const ph of validPhrases) {
    if (tags.length >= 3) break;
    if (ph.en.length <= 24 && !tags.includes(ph.en)) {
      tags.push(ph.en);
    }
  }

  return {
    id: `${deck.id}-${frequencyRank}`,
    deckId: deck.id,
    word: headWord,
    phoneticUs: usPhone,
    phoneticUk: ukPhone,
    pos,
    meaningZh,
    meaningEn,
    examples,
    etymology,
    derivatives,
    synonyms,
    frequencyRank,
    tags,
  };
}

/**
 * Parse a single KyleBing/english-vocabulary simplified JSON entry:
 * { word, translations: [{ translation, type }], phrases?: [{ phrase, translation }] }
 */
function parseKyleBingEntry(
  raw: Record<string, unknown>,
  deck: DeckSeed,
  index: number
): WordDetail | null {
  const headWord = cleanText(raw.word);
  if (!headWord) return null;

  if (typeof raw.meaningZh === 'string') {
    const rankNum = Number(raw.frequencyRank);
    const frequencyRank = Number.isFinite(rankNum) && rankNum > 0 ? Math.floor(rankNum) : index + 1;
    return {
      id: cleanText(raw.id) || `${deck.id}-${frequencyRank}`,
      deckId: deck.id,
      word: headWord,
      phoneticUs: normalizePhonetic(raw.phoneticUs),
      phoneticUk: normalizePhonetic(raw.phoneticUk ?? raw.phoneticUs),
      pos: cleanText(raw.pos) || 'n.',
      meaningZh: cleanText(raw.meaningZh),
      meaningEn: cleanText(raw.meaningEn),
      examples: Array.isArray(raw.examples) ? (raw.examples as WordExample[]) : [],
      etymology: cleanText(raw.etymology),
      derivatives: Array.isArray(raw.derivatives) ? (raw.derivatives as WordDerivative[]) : [],
      synonyms: Array.isArray(raw.synonyms) ? (raw.synonyms as WordSynonym[]) : [],
      frequencyRank,
      tags: Array.isArray(raw.tags) ? (raw.tags as string[]) : [deck.category],
    };
  }

  const translations = Array.isArray(raw.translations) ? raw.translations : [];
  if (translations.length === 0) return null;

  const posList: string[] = [];
  const zhEntries: Array<{ pos: string; text: string }> = [];
  for (const t of translations) {
    if (!isObjectRecord(t)) continue;
    const p = normalizePos(t.type ?? t.pos);
    if (p && !posList.includes(p)) posList.push(p);
    const zh = cleanText(t.translation ?? t.tranCn);
    if (zh) {
      zhEntries.push({ pos: p, text: zh });
    }
  }

  const pos = posList[0] || 'n.';
  const topZh = zhEntries.slice(0, 3);
  const distinctPosCount = new Set(topZh.map((e) => e.pos).filter(Boolean)).size;
  const meaningZh =
    topZh.length === 0
      ? '待补充释义'
      : distinctPosCount <= 1
        ? topZh.map((e) => e.text).join('；')
        : topZh.map((e) => (e.pos ? `${e.pos} ${e.text}` : e.text)).join('；');

  const examples: WordExample[] = [];
  const sentences = Array.isArray(raw.sentences) ? raw.sentences : [];
  for (const s of sentences) {
    if (examples.length >= 3) break;
    if (!isObjectRecord(s)) continue;
    const en = cleanText(s.en ?? s.sentence ?? s.sContent);
    const zh = cleanText(s.zh ?? s.translation ?? s.sCn);
    if (en && zh) {
      examples.push({ en, zh, source: '精选例句' });
    }
  }

  const phrases = Array.isArray(raw.phrases) ? raw.phrases : [];
  const validPhrases: Array<{ en: string; zh: string }> = [];
  for (const ph of phrases) {
    if (!isObjectRecord(ph)) continue;
    const en = cleanText(ph.phrase ?? ph.pContent);
    const zh = cleanText(ph.translation ?? ph.pCn);
    if (en && zh) {
      validPhrases.push({ en, zh });
    }
  }

  if (examples.length === 0) {
    for (const ph of validPhrases.slice(0, 2)) {
      examples.push({ en: ph.en, zh: ph.zh, source: '常用搭配' });
    }
  }

  const phraseHints = validPhrases.slice(0, 2).map((ph) => `${ph.en}（${ph.zh}）`);
  const frequencyRank = index + 1;
  const tags: string[] = [deck.category];
  for (const ph of validPhrases) {
    if (tags.length >= 3) break;
    if (ph.en.length <= 24 && !tags.includes(ph.en)) {
      tags.push(ph.en);
    }
  }

  return {
    id: `${deck.id}-${frequencyRank}`,
    deckId: deck.id,
    word: headWord,
    phoneticUs: normalizePhonetic(raw.usphone ?? raw.phonetic),
    phoneticUk: normalizePhonetic(raw.ukphone ?? raw.phonetic ?? raw.usphone),
    pos,
    meaningZh,
    meaningEn: cleanText(raw.meaningEn ?? raw.tranOther),
    examples,
    etymology:
      cleanText(raw.remMethod ?? raw.etymology) ||
      (phraseHints.length > 0 ? `常用搭配：${phraseHints.join('；')}` : ''),
    derivatives: [],
    synonyms: [],
    frequencyRank,
    tags,
  };
}

/**
 * Parse raw dictionary text supporting:
 * 1. Line-delimited JSON / NDJSON (kajweb/dict & KyleBing full_line_jsonl)
 * 2. JSON array (kajweb/dict array OR KyleBing simplified JSON)
 */
export function parseDictContent(
  rawText: string,
  deck: DeckSeed,
  maxWords?: number
): WordDetail[] {
  const trimmed = rawText.replace(/^\uFEFF/, '').trim();
  if (!trimmed) return [];

  const limit =
    typeof maxWords === 'number' && Number.isFinite(maxWords) && maxWords > 0
      ? Math.floor(maxWords)
      : Number.POSITIVE_INFINITY;

  const results: WordDetail[] = [];
  const seenWords = new Set<string>();
  const seenIds = new Set<string>();
  let seq = 0;

  const consumeEntry = (item: unknown) => {
    if (results.length >= limit) return;
    if (!isObjectRecord(item)) return;
    const parsed = parseKajwebEntry(item, deck, seq) ?? parseKyleBingEntry(item, deck, seq);
    if (!parsed) return;

    const dedupeKey = parsed.word.toLowerCase();
    if (seenWords.has(dedupeKey)) return;
    seenWords.add(dedupeKey);

    seq += 1;
    let id = `${deck.id}-${parsed.frequencyRank}`;
    if (seenIds.has(id)) {
      id = `${deck.id}-${seq}`;
    }
    seenIds.add(id);
    parsed.id = id;
    results.push(parsed);
  };

  if (trimmed.startsWith('[')) {
    const parsed = JSON.parse(trimmed);
    if (Array.isArray(parsed)) {
      for (const item of parsed) {
        if (results.length >= limit) break;
        consumeEntry(item);
      }
    }
  } else {
    const lines = trimmed.split(/\r?\n/);
    for (const line of lines) {
      if (results.length >= limit) break;
      const cleanLine = line.trim();
      if (!cleanLine) continue;
      try {
        consumeEntry(JSON.parse(cleanLine));
      } catch {
        // Ignore malformed lines
      }
    }
  }

  return results;
}

export function readDictFileText(filePath: string): string {
  if (filePath.toLowerCase().endsWith('.gz')) {
    return gunzipSync(fs.readFileSync(filePath)).toString('utf-8');
  }
  return fs.readFileSync(filePath, 'utf-8');
}

export function resolveDictsDir(configuredDir: string): string {
  if (path.isAbsolute(configuredDir)) {
    return configuredDir;
  }

  const candidates = [
    path.resolve(API_ROOT, configuredDir),
    path.resolve(process.cwd(), configuredDir),
    path.resolve(process.cwd(), 'apps/api/data/dicts'),
    path.resolve(process.cwd(), 'data/dicts'),
  ];

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }

  return candidates[0];
}

function findMatchingDictFile(files: string[], deckId: string): string | null {
  const rule = DECK_FILE_RULES.find((r) => r.deckId === deckId);
  if (!rule) return null;

  for (const pattern of rule.patterns) {
    const matched = files.find((file) => pattern.test(file));
    if (matched) return matched;
  }
  return null;
}

export function upsertDecks(db: DatabaseSync, decks: DeckSeed[] = SEED_DECKS): void {
  const stmt = db.prepare(`
    INSERT INTO decks (id, slug, title, subtitle, category, level, description, sort_order)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      slug = excluded.slug,
      title = excluded.title,
      subtitle = excluded.subtitle,
      category = excluded.category,
      level = excluded.level,
      description = excluded.description,
      sort_order = excluded.sort_order
  `);

  for (const deck of decks) {
    stmt.run(
      deck.id,
      deck.slug,
      deck.title,
      deck.subtitle,
      deck.category,
      deck.level,
      deck.description,
      deck.sortOrder
    );
  }
}

export function insertWordsBatch(db: DatabaseSync, words: WordDetail[]): number {
  if (words.length === 0) return 0;

  const stmt = db.prepare(`
    INSERT INTO words (
      id, deck_id, word, phonetic_us, phonetic_uk, pos,
      meaning_zh, meaning_en, examples_json, etymology,
      derivatives_json, synonyms_json, frequency_rank, tags_json
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      deck_id = excluded.deck_id,
      word = excluded.word,
      phonetic_us = excluded.phonetic_us,
      phonetic_uk = excluded.phonetic_uk,
      pos = excluded.pos,
      meaning_zh = excluded.meaning_zh,
      meaning_en = excluded.meaning_en,
      examples_json = excluded.examples_json,
      etymology = excluded.etymology,
      derivatives_json = excluded.derivatives_json,
      synonyms_json = excluded.synonyms_json,
      frequency_rank = excluded.frequency_rank,
      tags_json = excluded.tags_json
  `);

  for (const word of words) {
    stmt.run(
      word.id,
      word.deckId,
      word.word,
      word.phoneticUs,
      word.phoneticUk,
      word.pos,
      word.meaningZh,
      word.meaningEn,
      JSON.stringify(word.examples),
      word.etymology,
      JSON.stringify(word.derivatives),
      JSON.stringify(word.synonyms),
      word.frequencyRank,
      JSON.stringify(word.tags)
    );
  }

  return words.length;
}

export interface ImportSummary {
  dictsDir: string;
  importedDecks: Record<string, number>;
  totalWords: number;
}

export function importDictsFromDirectory(
  db: DatabaseSync,
  configuredDictsDir: string,
  options: { force?: boolean; maxWordsPerDeck?: number } = {}
): ImportSummary {
  const resolvedDir = resolveDictsDir(configuredDictsDir);
  const importedDecks: Record<string, number> = {};

  const dictFiles = fs.existsSync(resolvedDir)
    ? fs
        .readdirSync(resolvedDir)
        .filter((f) => SUPPORTED_EXT_RE.test(f))
        .sort((a, b) => a.localeCompare(b))
    : [];

  const countStmt = db.prepare('SELECT COUNT(*) AS cnt FROM words WHERE deck_id = ?');

  // Identify which decks need importing before parsing files
  const pendingImports: Array<{ deck: DeckSeed; filePath: string }> = [];
  for (const deck of SEED_DECKS) {
    const existingRow = toPlainRow(countStmt.get(deck.id));
    const existingCount = Number(existingRow?.cnt ?? 0);
    if (existingCount > 0 && !options.force) {
      importedDecks[deck.id] = existingCount;
      continue;
    }

    const matchedFile = findMatchingDictFile(dictFiles, deck.id);
    if (!matchedFile) {
      importedDecks[deck.id] = existingCount;
      continue;
    }

    pendingImports.push({ deck, filePath: path.join(resolvedDir, matchedFile) });
  }

  // Parse outside the SQLite write lock, then insert all decks in one fast transaction
  const parsedBatches = pendingImports.map(({ deck, filePath }) => {
    const rawText = readDictFileText(filePath);
    const words = parseDictContent(rawText, deck, options.maxWordsPerDeck);
    return { deck, words };
  });

  runInTransaction(db, () => {
    upsertDecks(db, SEED_DECKS);
    for (const { deck, words } of parsedBatches) {
      insertWordsBatch(db, words);
      importedDecks[deck.id] = words.length;
    }
  });

  const totalRow = toPlainRow(db.prepare('SELECT COUNT(*) AS cnt FROM words').get());
  return {
    dictsDir: resolvedDir,
    importedDecks,
    totalWords: Number(totalRow?.cnt ?? 0),
  };
}
