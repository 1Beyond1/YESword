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
  enableRateLimit: boolean;
  timezone: string;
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
  enableRateLimit?: boolean;
  timezone?: string;
}

const DEFAULT_TIMEZONE = 'Asia/Shanghai';

export function resolveTimezone(candidate?: string): string {
  const trimmed = (candidate ?? '').trim() || DEFAULT_TIMEZONE;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: trimmed }).format(new Date());
    return trimmed;
  } catch {
    return DEFAULT_TIMEZONE;
  }
}

function detectDefaultWebDistDir(nodeEnv: string): string {
  if (nodeEnv === 'test') return '';
  const candidates = [
    path.resolve(process.cwd(), 'apps/web/dist'),
    path.resolve(process.cwd(), '../web/dist'),
    path.resolve(process.cwd(), 'web-dist'),
  ];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'index.html'))) {
      return dir;
    }
  }
  return '';
}

export function loadConfig(overrides: CreateAppOptions = {}): AppConfig {
  const portEnv = process.env.PORT ? Number(process.env.PORT) : 3001;
  const port = overrides.port ?? (Number.isFinite(portEnv) && portEnv > 0 ? portEnv : 3001);
  const nodeEnv = overrides.nodeEnv ?? process.env.NODE_ENV ?? 'development';
  const timezone = resolveTimezone(
    overrides.timezone ?? process.env.APP_TIMEZONE ?? process.env.TZ ?? DEFAULT_TIMEZONE
  );

  return {
    port,
    nodeEnv,
    jwtSecret: overrides.jwtSecret ?? process.env.JWT_SECRET ?? 'yesword-dev-secret-change-me',
    dbPath: overrides.dbPath ?? process.env.DB_PATH ?? './data/yesword.db',
    dictsDir: overrides.dictsDir ?? process.env.DICTS_DIR ?? './data/dicts',
    maxWordsPerDeck: overrides.maxWordsPerDeck,
    audioCacheDir: overrides.audioCacheDir ?? process.env.AUDIO_CACHE_DIR ?? './data/audio-cache',
    inviteCode: overrides.inviteCode ?? process.env.INVITE_CODE ?? '',
    corsOrigin: overrides.corsOrigin ?? process.env.CORS_ORIGIN ?? 'http://localhost:5173',
    webDistDir: overrides.webDistDir ?? process.env.WEB_DIST_DIR ?? detectDefaultWebDistDir(nodeEnv),
    enableRateLimit: overrides.enableRateLimit ?? nodeEnv !== 'test',
    timezone,
  };
}

export const config: AppConfig = loadConfig();
