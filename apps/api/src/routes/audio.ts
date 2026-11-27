import fs from 'node:fs';
import path from 'node:path';
import { Hono } from 'hono';
import type { AppBindings, AppDeps } from '../types.js';

const WORD_PARAM_REGEX = /^[a-zA-Z][a-zA-Z\s'-]{0,48}$/;
const MIN_AUDIO_BYTES = 500;
const FETCH_TIMEOUT_MS = 4000;

export function createAudioRoutes({ config }: AppDeps): Hono<AppBindings> {
  const app = new Hono<AppBindings>();

  app.get('/:word', async (c) => {
    const rawWord = c.req.param('word') ?? '';
    let word: string;
    try {
      word = decodeURIComponent(rawWord).trim();
    } catch {
      return c.json({ error: 'Invalid word parameter' }, 400);
    }

    if (!WORD_PARAM_REGEX.test(word)) {
      return c.json({ error: 'Invalid word parameter' }, 400);
    }

    const accentParam = (c.req.query('accent') ?? 'us').trim().toLowerCase();
    const accent: 'us' | 'uk' = accentParam === 'uk' ? 'uk' : 'us';

    const safeFile = `${word.toLowerCase().replace(/[^a-z0-9]+/g, '_')}.mp3`;
    const baseDir = path.resolve(config.audioCacheDir, accent);
    const targetPath = path.resolve(baseDir, safeFile);

    if (!targetPath.startsWith(baseDir + path.sep) && targetPath !== baseDir) {
      return c.json({ error: 'Invalid word parameter' }, 400);
    }

    try {
      if (fs.existsSync(targetPath)) {
        const stat = fs.statSync(targetPath);
        if (stat.size > MIN_AUDIO_BYTES) {
          const cached = fs.readFileSync(targetPath);
          return new Response(cached, {
            status: 200,
            headers: {
              'Content-Type': 'audio/mpeg',
              'Cache-Control': 'public, max-age=2592000, immutable',
            },
          });
        }
      }
    } catch {
      // Cache read failed; fall through to upstream fetch
    }

    const typeParam = accent === 'uk' ? 1 : 2;
    const upstreamUrl = `https://dict.youdao.com/dictvoice?audio=${encodeURIComponent(word)}&type=${typeParam}`;

    try {
      const response = await fetch(upstreamUrl, {
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        headers: {
          'User-Agent': 'YESword/0.1',
        },
      });

      if (!response.ok) {
        return c.json({ error: 'Audio unavailable' }, 404);
      }

      const arrayBuffer = await response.arrayBuffer();
      const buffer = Buffer.from(arrayBuffer);
      if (buffer.byteLength <= MIN_AUDIO_BYTES) {
        return c.json({ error: 'Audio unavailable' }, 404);
      }

      try {
        fs.mkdirSync(baseDir, { recursive: true });
        fs.writeFileSync(targetPath, buffer);
      } catch {
        // Disk cache write error shouldn't break audio playback
      }

      return new Response(buffer, {
        status: 200,
        headers: {
          'Content-Type': 'audio/mpeg',
          'Cache-Control': 'public, max-age=2592000, immutable',
        },
      });
    } catch {
      return c.json({ error: 'Audio unavailable' }, 404);
    }
  });

  return app;
}
