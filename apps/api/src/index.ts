import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import { loadConfig, type AppConfig, type CreateAppOptions } from './config.js';
import { seedDatabase } from './data/seed.js';
import { initDatabase } from './db/index.js';
import { createAudioRoutes } from './routes/audio.js';
import { createAuthRoutes } from './routes/auth.js';
import { createDeckRoutes, createWordRoutes } from './routes/decks.js';
import { createLeaderboardRoutes } from './routes/leaderboard.js';
import { createStatsRoutes } from './routes/stats.js';
import { createStudyRoutes } from './routes/study.js';
import type { AppBindings } from './types.js';

export interface CreatedApp {
  app: Hono<AppBindings>;
  db: DatabaseSync;
  config: AppConfig;
  close: () => void;
}

function buildCorsOriginResolver(corsOrigin: string) {
  const origins = corsOrigin
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  if (origins.length === 0 || origins.includes('*')) {
    return '*';
  }
  if (origins.length === 1) {
    return origins[0];
  }
  return (origin: string) => (origins.includes(origin) ? origin : origins[0]);
}

export function createApp(options: CreateAppOptions = {}): CreatedApp {
  const cfg = loadConfig(options);
  if (cfg.nodeEnv === 'production' && cfg.jwtSecret === 'yesword-dev-secret-change-me') {
    console.warn(
      '[YESword Security Warning] Running in production with the default development JWT_SECRET. Please configure a strong JWT_SECRET environment variable!'
    );
  }

  const db = initDatabase(cfg.dbPath);
  seedDatabase(db, cfg.dictsDir, {
    maxWordsPerDeck: cfg.maxWordsPerDeck,
    timeZone: cfg.timezone,
  });

  const deps = { db, config: cfg };
  const app = new Hono<AppBindings>();

  app.use(
    '/api/*',
    cors({
      origin: buildCorsOriginResolver(cfg.corsOrigin),
      allowMethods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
      allowHeaders: ['Content-Type', 'Authorization'],
      maxAge: 86400,
    })
  );

  app.onError((err, c) => {
    const rawStatus = 'status' in err ? (err as { status?: unknown }).status : undefined;
    const status: ContentfulStatusCode =
      typeof rawStatus === 'number' ? (rawStatus as ContentfulStatusCode) : 500;
    if (status >= 500 && cfg.nodeEnv !== 'test') {
      console.error('[YESword API Error]', err);
    }
    const message =
      status < 500
        ? err.message || '请求参数有误'
        : cfg.nodeEnv === 'production'
          ? '服务器内部错误，请稍后再试'
          : err.message || 'Internal Server Error';
    return c.json({ error: message }, status);
  });

  app.get('/api/health', (c) => {
    return c.json({
      ok: true,
      version: '0.3.0',
      inviteRequired: Boolean(cfg.inviteCode),
      timezone: cfg.timezone,
    });
  });

  app.route('/api/auth', createAuthRoutes(deps));
  app.route('/api/decks', createDeckRoutes(deps));
  app.route('/api/words', createWordRoutes(deps));
  app.route('/api/study', createStudyRoutes(deps));
  app.route('/api/stats', createStatsRoutes(deps));
  app.route('/api/leaderboard', createLeaderboardRoutes(deps));
  app.route('/api/audio', createAudioRoutes(deps));

  app.all('/api/*', (c) => c.json({ error: 'API route not found' }, 404));

  if (cfg.webDistDir) {
    const resolvedDist = path.resolve(cfg.webDistDir);
    const indexHtmlPath = path.join(resolvedDist, 'index.html');
    if (fs.existsSync(resolvedDist) && fs.existsSync(indexHtmlPath)) {
      const relativeRoot = (path.relative(process.cwd(), resolvedDist) || '.').replace(/\\/g, '/');
      app.use('/*', serveStatic({ root: relativeRoot }));
      app.get('*', (c) => {
        const html = fs.readFileSync(indexHtmlPath, 'utf-8');
        return c.html(html);
      });
    }
  }

  return {
    app,
    db,
    config: cfg,
    close: () => {
      try {
        db.close();
      } catch {
        // Ignore if already closed
      }
    },
  };
}

function isDirectExecution(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return pathToFileURL(path.resolve(entry)).href.toLowerCase() === import.meta.url.toLowerCase();
  } catch {
    return false;
  }
}

if (isDirectExecution()) {
  const { app, config } = createApp();
  serve(
    {
      fetch: app.fetch,
      port: config.port,
    },
    (info) => {
      console.log(
        `YESword API listening on http://localhost:${info.port} (env=${config.nodeEnv}, db=${config.dbPath})`
      );
    }
  );
}
