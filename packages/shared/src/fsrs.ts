import {
  createEmptyCard,
  fsrs,
  generatorParameters,
  Rating,
  State,
  type Card,
  type Grade,
} from 'ts-fsrs';
import type { CardState, IntervalPreview, RatingKey, UserWordProgressDTO } from './types.js';

const params = generatorParameters({
  enable_fuzz: false,
  enable_short_term: true,
  request_retention: 0.9,
});

const scheduler = fsrs(params);

const STATE_FROM_FSRS: Record<State, CardState> = {
  [State.New]: 'new',
  [State.Learning]: 'learning',
  [State.Review]: 'review',
  [State.Relearning]: 'relearning',
};

const STATE_TO_FSRS: Record<CardState, State> = {
  new: State.New,
  learning: State.Learning,
  review: State.Review,
  relearning: State.Relearning,
};

const RATING_TO_FSRS: Record<RatingKey, Grade> = {
  again: Rating.Again,
  hard: Rating.Hard,
  good: Rating.Good,
  easy: Rating.Easy,
};

export interface FsrsStoredState {
  state: CardState;
  stability: number;
  difficulty: number;
  elapsedDays: number;
  scheduledDays: number;
  reps: number;
  lapses: number;
  dueAt: string;
  lastReviewAt: string | null;
}

function toFsrsCard(stored: FsrsStoredState | null, now: Date): Card {
  if (!stored) {
    return createEmptyCard(now);
  }
  return {
    due: new Date(stored.dueAt),
    stability: stored.stability,
    difficulty: stored.difficulty,
    elapsed_days: stored.elapsedDays,
    scheduled_days: stored.scheduledDays,
    reps: stored.reps,
    lapses: stored.lapses,
    state: STATE_TO_FSRS[stored.state] ?? State.New,
    last_review: stored.lastReviewAt ? new Date(stored.lastReviewAt) : undefined,
  };
}

export function formatIntervalLabel(from: Date, to: Date): string {
  const diffMs = Math.max(0, to.getTime() - from.getTime());
  const minutes = Math.round(diffMs / 60000);
  if (minutes < 1) return '<1分钟';
  if (minutes < 60) return `${minutes}分钟`;
  const hours = Math.round(diffMs / 3600000);
  if (hours < 24) return `${hours}小时`;
  const days = Math.round(diffMs / 86400000);
  if (days < 30) return `${days}天`;
  const months = Math.round(days / 30);
  if (months < 12) return `${months}个月`;
  const years = (days / 365).toFixed(1).replace(/\.0$/, '');
  return `${years}年`;
}

export function previewFsrsIntervals(
  stored: FsrsStoredState | null,
  now: Date = new Date()
): IntervalPreview {
  const card = toFsrsCard(stored, now);
  const outcomes = scheduler.repeat(card, now);
  return {
    again: formatIntervalLabel(now, outcomes[Rating.Again].card.due),
    hard: formatIntervalLabel(now, outcomes[Rating.Hard].card.due),
    good: formatIntervalLabel(now, outcomes[Rating.Good].card.due),
    easy: formatIntervalLabel(now, outcomes[Rating.Easy].card.due),
  };
}

export function computeNextFsrsState(
  stored: FsrsStoredState | null,
  rating: RatingKey,
  now: Date = new Date()
): {
  next: FsrsStoredState;
  isMastered: boolean;
  intervals: IntervalPreview;
} {
  const card = toFsrsCard(stored, now);
  const grade = RATING_TO_FSRS[rating];
  const result = scheduler.next(card, now, grade);
  const nextCard = result.card;

  const next: FsrsStoredState = {
    state: STATE_FROM_FSRS[nextCard.state],
    stability: Number(nextCard.stability.toFixed(4)),
    difficulty: Number(nextCard.difficulty.toFixed(4)),
    elapsedDays: nextCard.elapsed_days,
    scheduledDays: nextCard.scheduled_days,
    reps: nextCard.reps,
    lapses: nextCard.lapses,
    dueAt: nextCard.due.toISOString(),
    lastReviewAt: now.toISOString(),
  };

  const isMastered = next.state === 'review' && next.stability >= 14;
  const intervals = previewFsrsIntervals(next, now);

  return { next, isMastered, intervals };
}

export function progressToFsrsState(progress: UserWordProgressDTO | null): FsrsStoredState | null {
  if (!progress) return null;
  return {
    state: progress.state,
    stability: progress.stability,
    difficulty: progress.difficulty,
    elapsedDays: progress.elapsedDays,
    scheduledDays: progress.scheduledDays,
    reps: progress.reps,
    lapses: progress.lapses,
    dueAt: progress.dueAt,
    lastReviewAt: progress.lastReviewAt,
  };
}
