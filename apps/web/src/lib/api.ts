import { useEffect, useState } from 'react';
import type {
  AuthResponse,
  DeckSummary,
  DeckWordsResponse,
  LeaderboardPeriod,
  LeaderboardResponse,
  PracticeSessionResponse,
  ReviewResultResponse,
  ReviewSubmission,
  StatsOverviewResponse,
  StudySessionResponse,
  StudyWordItem,
  UserProfile,
  UserSettings,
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

export interface UpdateProfilePayload {
  displayName?: string;
  bio?: string;
  activeDeckId?: string;
  settings?: Partial<UserSettings>;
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

  getFavorites: () => apiFetch<{ words: StudyWordItem[] }>('/api/words/favorites'),

  toggleFavorite: (wordId: string) =>
    apiFetch<{ wordId: string; isFavorite: boolean }>(
      `/api/words/${encodeURIComponent(wordId)}/favorite`,
      { method: 'POST' }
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

  getPracticeSession: (params: {
    mode: 'spelling' | 'listening';
    deckId?: string;
    count?: number;
  }) => {
    const sp = new URLSearchParams();
    sp.set('mode', params.mode);
    if (params.deckId) sp.set('deckId', params.deckId);
    if (params.count !== undefined) sp.set('count', String(params.count));
    return apiFetch<PracticeSessionResponse>(`/api/study/practice?${sp.toString()}`);
  },

  getStatsOverview: () => apiFetch<StatsOverviewResponse>('/api/stats/overview'),

  getLeaderboard: (period: LeaderboardPeriod) =>
    apiFetch<LeaderboardResponse>(`/api/leaderboard?period=${encodeURIComponent(period)}`),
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
    if (this.syncing) return false;
    if (this.queue.length === 0) return true;
    if (!useAuthStore.getState().token) return false;

    if (this.retryTimer !== null) {
      window.clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }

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
      if (err instanceof ApiError && err.status >= 400 && err.status < 500 && err.status !== 408 && err.status !== 429) {
        // Invalid/rejected payload or auth error: drop or stop retrying endlessly
        if (err.status === 401) {
          this.clear();
        } else {
          this.queue = this.queue.slice(1);
          this.persist();
        }
      } else {
        // Transient network / 5xx error — schedule retry with capped backoff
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
      this.notify();
    }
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
