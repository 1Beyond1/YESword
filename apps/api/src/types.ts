import type { DatabaseSync } from 'node:sqlite';
import type { AppConfig } from './config.js';

export interface AppBindings {
  Variables: {
    userId: string;
  };
}

export interface AppDeps {
  db: DatabaseSync;
  config: AppConfig;
}

export interface DeckSeed {
  id: string;
  slug: string;
  title: string;
  subtitle: string;
  category: string;
  level: string;
  description: string;
  sortOrder: number;
}
