import { useEffect, useState } from 'react';
import type {
  AppearanceSettings,
  AuthResponse,
  CheerResponse,
  DeckSummary,
  DeckWordsResponse,
  GlobalWordSearchResponse,
  IntervalPreview,
  LeaderboardPeriod,
  LeaderboardResponse,
  PracticeSessionResponse,
  PracticeSource,
  ReviewResultResponse,
  ReviewSubmission,
  StatsOverviewResponse,
  StudySessionResponse,
  StudyWordItem,
  UndoReviewResponse,
  UserProfile,
  UserSettings,
  UserWordProgressDTO,
} from '@yesword/shared';
import { useAuthStore } from '../store/useAuthStore';

export class ApiError extends Error {
  status: number;
  details?: unknown;

  constructor(status: number, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.details = details;
  }
}

let unauthorizedHandler: (() => void) | null = null;

export function registerUnauthorizedHandler(fn: () => void) {
  unauthorizedHandler = fn;
}

async function apiFetch<T>(
  path: string,
  options: RequestInit & { skipAuth?: boolean } = {}
): Promise<T> {
  const { skipAuth, headers, ...rest } = options;
  const token = useAuthStore.getState().token;

  const mergedHeaders = new Headers(headers);
  if (!mergedHeaders.has('Content-Type') && rest.body) {
    mergedHeaders.set('Content-Type', 'application/json');
  }
  if (!skipAuth && token) {
    mergedHeaders.set('Authorization', `Bearer ${token}`);
  }

  let response: Response;
  try {
    response = await fetch(path, {
      ...rest,
      headers: mergedHeaders,
    });
  } catch {
    throw new ApiError(0, '网络连接异常，请检查网络状态');
  }

  if (response.status === 401 && !skipAuth) {
    useAuthStore.getState().logout();
    unauthorizedHandler?.();
    throw new ApiError(401, '登录状态已过期，请重新登录');
  }

  const contentType = response.headers.get('content-type') || '';
  const isJson = contentType.includes('application/json');
  const payload = isJson ? await response.json().catch(() => null) : null;

  if (!response.ok) {
    const message =
      (payload && typeof payload.error === 'string' && payload.error) ||
      (payload && typeof payload.message === 'string' && payload.message) ||
      `请求失败 (${response.status})`;
    throw new ApiError(response.status, message, payload);
  }

  return payload as T;
}

function parseDownloadFilename(headerValue: string | null, fallback: string): string {
  if (!headerValue) return fallback;
  const utf8Match = headerValue.match(/filename\*=UTF-8''([^;\n]+)/i);
  if (utf8Match?.[1]) {
    try {
      return decodeURIComponent(utf8Match[1].replace(/["']/g, ''));
    } catch {
      // fall through
    }
  }
  const plainMatch = headerValue.match(/filename="?([^";\n]+)"?/i);
  if (plainMatch?.[1]) {
    return plainMatch[1].trim();
  }
  return fallback;
}

export interface HealthResponse {
  ok: boolean;
  version: string;
  inviteRequired: boolean;
}

export interface RegisterPayload {
  username: string;
  email: string;
  password: string;
  displayName?: string;
  inviteCode?: string;
}

export interface LoginPayload {
  account: string;
  password: string;
}

export type UpdateUserSettingsPayload = Omit<Partial<UserSettings>, 'appearance'> & {
  appearance?: Partial<AppearanceSettings>;
};

export interface UpdateProfilePayload {
  displayName?: string;
  bio?: string;
  activeDeckId?: string;
  settings?: UpdateUserSettingsPayload;
}

export interface CreateCustomWordPayload {
  word: string;
  phoneticUs?: string;
  phoneticUk?: string;
  pos?: string;
  meaningZh: string;
  meaningEn?: string;
  exampleEn?: string;
  exampleZh?: string;
  etymology?: string;
  note?: string;
}

export type DeckWordFilter = 'all' | 'new' | 'learning' | 'mastered' | 'favorite';

export const api = {
  health: () => apiFetch<HealthResponse>('/api/health', { skipAuth: true }),

  register: (payload: RegisterPayload) =>
    apiFetch<AuthResponse>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
      skipAuth: true,
    }),

  login: (payload: LoginPayload) =>
    apiFetch<AuthResponse>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
      skipAuth: true,
    }),

  me: () => apiFetch<{ user: UserProfile }>('/api/auth/me'),

  updateMe: (payload: UpdateProfilePayload) =>
    apiFetch<{ user: UserProfile }>('/api/auth/me', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  changePassword: (currentPassword: string, newPassword: string) =>
    apiFetch<{ ok: boolean }>('/api/auth/password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    }),

  getDecks: () => apiFetch<{ decks: DeckSummary[] }>('/api/decks'),

  selectDeck: (deckId: string) =>
    apiFetch<{ user: UserProfile; deck: DeckSummary }>(
      `/api/decks/${encodeURIComponent(deckId)}/select`,
      { method: 'POST' }
    ),

  getDeckWords: (
    deckId: string,
    params: {
      q?: string;
      filter?: DeckWordFilter;
      limit?: number;
      offset?: number;
    } = {}
  ) => {
    const sp = new URLSearchParams();
    if (params.q) sp.set('q', params.q);
    if (params.filter) sp.set('filter', params.filter);
    if (params.limit !== undefined) sp.set('limit', String(params.limit));
    if (params.offset !== undefined) sp.set('offset', String(params.offset));
    const qs = sp.toString();
    return apiFetch<DeckWordsResponse>(
      `/api/decks/${encodeURIComponent(deckId)}/words${qs ? `?${qs}` : ''}`
    );
  },

  searchWords: (q: string, limit = 20) => {
    const sp = new URLSearchParams();
    sp.set('q', q.trim());
    sp.set('limit', String(limit));
    return apiFetch<GlobalWordSearchResponse>(`/api/words/search?${sp.toString()}`);
  },

  getWordById: (wordId: string) =>
    apiFetch<{ word: StudyWordItem }>(`/api/words/${encodeURIComponent(wordId)}`),

  createCustomWord: (payload: CreateCustomWordPayload) =>
    apiFetch<{ word: StudyWordItem }>('/api/words/custom', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteCustomWord: (wordId: string) =>
    apiFetch<{ deletedWordId: string }>(
      `/api/words/custom/${encodeURIComponent(wordId)}`,
      { method: 'DELETE' }
    ),

  getFavorites: () => apiFetch<{ words: StudyWordItem[] }>('/api/words/favorites'),

  toggleFavorite: (wordId: string) =>
    apiFetch<{ wordId: string; isFavorite: boolean }>(
      `/api/words/${encodeURIComponent(wordId)}/favorite`,
      { method: 'POST' }
    ),

  masterWord: (wordId: string, mastered: boolean) =>
    apiFetch<{ wordId: string; progress: UserWordProgressDTO; intervals: IntervalPreview }>(
      `/api/words/${encodeURIComponent(wordId)}/master`,
      {
        method: 'POST',
        body: JSON.stringify({ mastered }),
      }
    ),

  saveWordNote: (wordId: string, note: string) =>
    apiFetch<{ wordId: string; note: string }>(
      `/api/words/${encodeURIComponent(wordId)}/note`,
      {
        method: 'PUT',
        body: JSON.stringify({ note }),
      }
    ),

  getStudySession: (params: { deckId?: string; extraNew?: number } = {}) => {
    const sp = new URLSearchParams();
    if (params.deckId) sp.set('deckId', params.deckId);
    if (params.extraNew !== undefined && params.extraNew > 0) {
      sp.set('extraNew', String(params.extraNew));
    }
    const qs = sp.toString();
    return apiFetch<StudySessionResponse>(`/api/study/session${qs ? `?${qs}` : ''}`);
  },

  submitReview: (payload: ReviewSubmission) =>
    apiFetch<ReviewResultResponse>('/api/study/review', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  submitReviewBatch: (reviews: ReviewSubmission[]) =>
    apiFetch<{ results: ReviewResultResponse[] }>('/api/study/review/batch', {
      method: 'POST',
      body: JSON.stringify({ reviews }),
    }),

  undoLastReview: async () => {
    await reviewQueue.flush();
    return apiFetch<UndoReviewResponse>('/api/study/undo', {
      method: 'POST',
    });
  },

  getPracticeSession: (params: {
    mode: 'spelling' | 'listening';
    source?: PracticeSource;
    deckId?: string;
    count?: number;
  }) => {
    const sp = new URLSearchParams();
    sp.set('mode', params.mode);
    if (params.source) sp.set('source', params.source);
    if (params.deckId) sp.set('deckId', params.deckId);
    if (params.count !== undefined) sp.set('count', String(params.count));
    return apiFetch<PracticeSessionResponse>(`/api/study/practice?${sp.toString()}`);
  },

  getStatsOverview: () => apiFetch<StatsOverviewResponse>('/api/stats/overview'),

  exportUserData: async (format: 'json' | 'csv'): Promise<{ blob: Blob; filename: string }> => {
    await reviewQueue.flush();
    const token = useAuthStore.getState().token;
    const headers = new Headers();
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }

    let response: Response;
    try {
      response = await fetch(`/api/stats/export?format=${encodeURIComponent(format)}`, {
        method: 'GET',
        headers,
      });
    } catch {
      throw new ApiError(0, '网络连接异常，导出失败');
    }

    if (response.status === 401) {
      useAuthStore.getState().logout();
      unauthorizedHandler?.();
      throw new ApiError(401, '登录状态已过期，请重新登录');
    }

    if (!response.ok) {
      const payload = await response.json().catch(() => null);
      const message =
        (payload && typeof payload.error === 'string' && payload.error) ||
        `导出失败 (${response.status})`;
      throw new ApiError(response.status, message, payload);
    }

    const blob = await response.blob();
    const today = new Date().toISOString().slice(0, 10);
    const fallback =
      format === 'csv'
        ? `yesword-vocabulary-${today}.csv`
        : `yesword-backup-${today}.json`;
    const filename = parseDownloadFilename(
      response.headers.get('content-disposition'),
      fallback
    );

    return { blob, filename };
  },

  getLeaderboard: (period: LeaderboardPeriod) =>
    apiFetch<LeaderboardResponse>(`/api/leaderboard?period=${encodeURIComponent(period)}`),

  toggleCheer: (targetUserId: string) =>
    apiFetch<CheerResponse>(
      `/api/leaderboard/${encodeURIComponent(targetUserId)}/cheer`,
      { method: 'POST' }
    ),
};

// ---------------------------------------------------------------------------
// Optimistic Review Sync Queue (0ms latency feel + offline resilience)
// ---------------------------------------------------------------------------

const QUEUE_STORAGE_KEY = 'yesword-pending-reviews-v1';

interface QueuedReview extends ReviewSubmission {
  _qid: string;
}

type QueueListener = (pendingCount: number, isSyncing: boolean) => void;
type SyncCallback = (results: ReviewResultResponse[]) => void;

class ReviewSyncQueue {
  private queue: QueuedReview[] = [];
  private syncing = false;
  private activeFlush: Promise<boolean> | null = null;
  private retryTimer: number | null = null;
  private retryAttempt = 0;
  private listeners = new Set<QueueListener>();
  private syncCallbacks = new Set<SyncCallback>();

  constructor() {
    this.queue = this.loadFromStorage();
    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => {
        this.retryAttempt = 0;
        void this.flush();
      });
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && this.queue.length > 0) {
          void this.flush();
        }
      });
    }
  }

  private loadFromStorage(): QueuedReview[] {
    try {
      const raw = localStorage.getItem(QUEUE_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  private persist() {
    try {
      if (this.queue.length === 0) {
        localStorage.removeItem(QUEUE_STORAGE_KEY);
      } else {
        localStorage.setItem(QUEUE_STORAGE_KEY, JSON.stringify(this.queue));
      }
    } catch {
      // ignore quota issues
    }
    this.notify();
  }

  private notify() {
    const count = this.queue.length;
    const syncing = this.syncing;
    this.listeners.forEach((fn) => fn(count, syncing));
  }

  subscribe(listener: QueueListener): () => void {
    this.listeners.add(listener);
    listener(this.queue.length, this.syncing);
    return () => {
      this.listeners.delete(listener);
    };
  }

  onSynced(cb: SyncCallback): () => void {
    this.syncCallbacks.add(cb);
    return () => {
      this.syncCallbacks.delete(cb);
    };
  }

  getPendingCount(): number {
    return this.queue.length;
  }

  clear() {
    this.queue = [];
    if (this.retryTimer !== null) {
      window.clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    this.persist();
  }

  enqueue(submission: ReviewSubmission) {
    const item: QueuedReview = {
      ...submission,
      clientReviewedAt: submission.clientReviewedAt ?? new Date().toISOString(),
      _qid: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    };
    this.queue.push(item);
    this.persist();
    void this.flush();
  }

  async flush(): Promise<boolean> {
    if (this.activeFlush) {
      await this.activeFlush;
      if (this.queue.length === 0) return true;
    }
    if (this.queue.length === 0) return true;
    if (!useAuthStore.getState().token) return false;

    if (this.retryTimer !== null) {
      window.clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }

    const runner = (async (): Promise<boolean> => {
      this.syncing = true;
      this.notify();

      try {
        while (this.queue.length > 0 && useAuthStore.getState().token) {
          const batch = this.queue.slice(0, 40);
          const batchIds = new Set(batch.map((b) => b._qid));
          const cleanPayload: ReviewSubmission[] = batch.map(({ _qid: _, ...rest }) => rest);

          let results: ReviewResultResponse[] = [];
          if (cleanPayload.length === 1) {
            const single = await api.submitReview(cleanPayload[0]);
            results = [single];
          } else {
            const res = await api.submitReviewBatch(cleanPayload);
            results = res.results;
          }

          this.queue = this.queue.filter((item) => !batchIds.has(item._qid));
          this.retryAttempt = 0;
          this.persist();

          this.syncCallbacks.forEach((cb) => cb(results));
        }
        return true;
      } catch (err) {
        if (
          err instanceof ApiError &&
          err.status >= 400 &&
          err.status < 500 &&
          err.status !== 408 &&
          err.status !== 429
        ) {
          if (err.status === 401) {
            this.clear();
          } else {
            this.queue = this.queue.slice(1);
            this.persist();
          }
        } else {
          const delays = [3000, 8000, 16000, 30000];
          const delay = delays[Math.min(this.retryAttempt, delays.length - 1)];
          this.retryAttempt += 1;
          this.retryTimer = window.setTimeout(() => {
            void this.flush();
          }, delay);
        }
        return false;
      } finally {
        this.syncing = false;
        this.activeFlush = null;
        this.notify();
      }
    })();

    this.activeFlush = runner;
    return runner;
  }
}

export const reviewQueue = new ReviewSyncQueue();

export function usePendingSyncStatus() {
  const [status, setStatus] = useState({
    pendingCount: reviewQueue.getPendingCount(),
    isSyncing: false,
  });

  useEffect(() => {
    return reviewQueue.subscribe((pendingCount, isSyncing) => {
      setStatus({ pendingCount, isSyncing });
    });
  }, []);

  return status;
}
