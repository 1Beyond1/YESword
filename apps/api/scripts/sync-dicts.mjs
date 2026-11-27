/**
 * 从 kajweb/dict（有道词书源）下载并转换 5 本精选开源词书至 apps/api/data/dicts/*.jsonl.gz
 * 也可兼容 KyleBing/english-vocabulary 的 full_line_jsonl 格式（同源有道 JSONL 结构）
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.resolve(__dirname, '../data/dicts');

const BOOKS = [
  {
    deckId: 'deck-cet4',
    file: 'cet4.jsonl.gz',
    bookId: 'CET4luan_2',
    url: 'http://ydschool-online.nos.netease.com/1524052539052_CET4luan_2.zip',
    fallbackUrl:
      'https://raw.githubusercontent.com/KyleBing/english-vocabulary/master/full_line_jsonl/full/%E4%B9%B1%E5%BA%8F/%E5%9B%9B%E7%BA%A7.jsonl',
  },
  {
    deckId: 'deck-cet6',
    file: 'cet6.jsonl.gz',
    bookId: 'CET6_3',
    url: 'http://ydschool-online.nos.netease.com/1521164633851_CET6_3.zip',
    fallbackUrl:
      'https://raw.githubusercontent.com/KyleBing/english-vocabulary/master/full_line_jsonl/full/%E4%B9%B1%E5%BA%8F/%E5%85%AD%E7%BA%A7.jsonl',
  },
  {
    deckId: 'deck-kaoyan',
    file: 'kaoyan.jsonl.gz',
    bookId: 'KaoYan_2',
    url: 'http://ydschool-online.nos.netease.com/1521164654696_KaoYan_2.zip',
    fallbackUrl:
      'https://raw.githubusercontent.com/KyleBing/english-vocabulary/master/full_line_jsonl/full/%E4%B9%B1%E5%BA%8F/%E8%80%83%E7%A0%94.jsonl',
  },
  {
    deckId: 'deck-ielts',
    file: 'ielts.jsonl.gz',
    bookId: 'IELTSluan_2',
    url: 'http://ydschool-online.nos.netease.com/1521164624473_IELTSluan_2.zip',
    fallbackUrl:
      'https://raw.githubusercontent.com/KyleBing/english-vocabulary/master/full_line_jsonl/full/%E4%B9%B1%E5%BA%8F/%E9%9B%85%E6%80%9D.jsonl',
  },
  {
    deckId: 'deck-toefl',
    file: 'toefl.jsonl.gz',
    bookId: 'TOEFL_3',
    url: 'http://ydschool-online.nos.netease.com/1521164667985_TOEFL_3.zip',
    fallbackUrl:
      'https://raw.githubusercontent.com/KyleBing/english-vocabulary/master/full_line_jsonl/full/%E4%B9%B1%E5%BA%8F/GMAT.jsonl',
  },
];

/**
 * Pure Node.js extractor for standard single-entry ZIP buffers (DEFLATE or STORED).
 */
function extractFirstJsonFromZip(buf) {
  // Locate End of Central Directory record (0x06054b50)
  let eocdOffset = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error('Invalid ZIP buffer: EOCD signature not found');
  }
  const cdOffset = buf.readUInt32LE(eocdOffset + 16);
  const totalEntries = buf.readUInt16LE(eocdOffset + 10);

  let pos = cdOffset;
  for (let i = 0; i < totalEntries; i++) {
    if (buf.readUInt32LE(pos) !== 0x02014b50) break;
    const method = buf.readUInt16LE(pos + 10);
    const compressedSize = buf.readUInt32LE(pos + 20);
    const fileNameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const localHeaderOffset = buf.readUInt32LE(pos + 42);
    const fileName = buf.subarray(pos + 46, pos + 46 + fileNameLen).toString('utf8');
    pos += 46 + fileNameLen + extraLen + commentLen;

    if (!fileName.endsWith('.json') && !fileName.endsWith('.jsonl')) continue;

    const lfhNameLen = buf.readUInt16LE(localHeaderOffset + 26);
    const lfhExtraLen = buf.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + lfhNameLen + lfhExtraLen;
    const compressed = buf.subarray(dataStart, dataStart + compressedSize);

    if (method === 0) return compressed.toString('utf8');
    if (method === 8) return zlib.inflateRawSync(compressed).toString('utf8');
    throw new Error(`Unsupported ZIP compression method: ${method}`);
  }
  throw new Error('No .json/.jsonl file found in ZIP');
}

async function fetchBook(book) {
  console.log(`Downloading ${book.bookId} -> ${book.file} ...`);
  let rawText = '';
  try {
    const res = await fetch(book.url, { signal: AbortSignal.timeout(30000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const arrayBuf = await res.arrayBuffer();
    rawText = extractFirstJsonFromZip(Buffer.from(arrayBuf));
  } catch (err) {
    console.warn(`Primary kajweb/dict URL failed for ${book.bookId} (${err.message}), trying KyleBing fallback...`);
    const res = await fetch(book.fallbackUrl, { signal: AbortSignal.timeout(45000) });
    if (!res.ok) throw new Error(`Fallback HTTP ${res.status}`);
    rawText = await res.text();
  }

  // Validate lines & strip trailing whitespace while preserving authentic kajweb/dict JSONL format
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  let validCount = 0;
  const cleanedLines = [];
  for (const line of lines) {
    try {
      const obj = JSON.parse(line);
      if (obj && (obj.headWord || obj.word)) {
        cleanedLines.push(line);
        validCount++;
      }
    } catch {
      // skip malformed lines if any
    }
  }

  const outPath = path.join(OUT_DIR, book.file);
  const gz = zlib.gzipSync(Buffer.from(cleanedLines.join('\n'), 'utf8'), { level: 9 });
  fs.writeFileSync(outPath, gz);
  const sizeMb = (gz.length / 1024 / 1024).toFixed(2);
  console.log(`  OK ${book.file}: ${validCount} words (${sizeMb} MB gz)`);
  return { file: book.file, bookId: book.bookId, count: validCount, sizeBytes: gz.length };
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const results = [];
  for (const book of BOOKS) {
    results.push(await fetchBook(book));
  }
  const totalWords = results.reduce((sum, r) => sum + r.count, 0);
  const totalMb = (results.reduce((sum, r) => sum + r.sizeBytes, 0) / 1024 / 1024).toFixed(2);
  console.log(`\nDone! Synced ${results.length} decks, ${totalWords} words total (${totalMb} MB gz).`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
