import fs from 'node:fs';
import path from 'node:path';

export interface AppConfig {
  port: number;
  nodeEnv: string;
  jwtSecret: string;
  dbPath: string;
  dictsDir: string;
  maxWordsPerDeck?: number;
  audioCacheDir: string;
  inviteCode: string;
  corsOrigin: string;
  webDistDir: string;
}

export interface CreateAppOptions {
  port?: number;
  nodeEnv?: string;
  jwtSecret?: string;
  dbPath?: string;
  dictsDir?: string;
  maxWordsPerDeck?: number;
  audioCacheDir?: string;
  inviteCode?: string;
  corsOrigin?: string;
  webDistDir?: string;
}

export function loadConfig(overrides: CreateAppOptions = {}): AppConfig {
  const portEnv = process.env.PORT ? Number(process.env.PORT) : 3001;
  const port = overrides.port ?? (Number.isFinite(portEnv) && portEnv > 0 ? portEnv : 3001);

  const defaultWebDist = fs.existsSync(path.resolve(process.cwd(), 'apps/web/dist/index.html'))
    ? path.resolve(process.cwd(), 'apps/web/dist')
    : '';

  return {
    port,
    nodeEnv: overrides.nodeEnv ?? process.env.NODE_ENV ?? 'development',
    jwtSecret: overrides.jwtSecret ?? process.env.JWT_SECRET ?? 'yesword-dev-secret-change-me',
    dbPath: overrides.dbPath ?? process.env.DB_PATH ?? './data/yesword.db',
    dictsDir: overrides.dictsDir ?? process.env.DICTS_DIR ?? './data/dicts',
    maxWordsPerDeck: overrides.maxWordsPerDeck,
    audioCacheDir: overrides.audioCacheDir ?? process.env.AUDIO_CACHE_DIR ?? './data/audio-cache',
    inviteCode: overrides.inviteCode ?? process.env.INVITE_CODE ?? '',
    corsOrigin: overrides.corsOrigin ?? process.env.CORS_ORIGIN ?? 'http://localhost:5173',
    webDistDir: overrides.webDistDir ?? process.env.WEB_DIST_DIR ?? defaultWebDist,
  };
}

export const config: AppConfig = loadConfig();
