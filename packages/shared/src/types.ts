export type AccentPalette = 'terracotta' | 'sage' | 'indigo' | 'plum' | 'ink';
export type WordFontStyle = 'serif' | 'sans' | 'mono';
export type CardSurfaceStyle = 'editorial' | 'minimal' | 'soft';
export type RatingBarStyle = 'cards' | 'pills' | 'three-way';
export type BackgroundPreset =
  | 'none'
  | 'warm-mist'
  | 'sage-breeze'
  | 'kyoto-dusk'
  | 'nordic-sea'
  | 'ink-night'
  | 'custom';

export interface AppearanceSettings {
  accentPalette: AccentPalette;
  wordFont: WordFontStyle;
  cardSurface: CardSurfaceStyle;
  ratingStyle: RatingBarStyle;
  backgroundPreset: BackgroundPreset;
  bgBlur: number;
  bgDim: number;
  cardOpacity: number;
  showWordTags: boolean;
  showExtendedBreakdown: boolean;
}

export const DEFAULT_APPEARANCE_SETTINGS: AppearanceSettings = {
  accentPalette: 'terracotta',
  wordFont: 'serif',
  cardSurface: 'editorial',
  ratingStyle: 'cards',
  backgroundPreset: 'none',
  bgBlur: 6,
  bgDim: 18,
  cardOpacity: 88,
  showWordTags: true,
  showExtendedBreakdown: true,
};

export interface UserSettings {
  dailyNewLimit: number;
  dailyReviewLimit: number;
  accent: 'us' | 'uk';
  autoPlayAudio: boolean;
  showPhonetic: boolean;
  showContextTranslation: boolean;
  theme: 'light' | 'dark' | 'system';
  appearance: AppearanceSettings;
}

export const DEFAULT_USER_SETTINGS: UserSettings = {
  dailyNewLimit: 20,
  dailyReviewLimit: 60,
  accent: 'us',
  autoPlayAudio: true,
  showPhonetic: true,
  showContextTranslation: false,
  theme: 'light',
  appearance: DEFAULT_APPEARANCE_SETTINGS,
};

export interface UserProfile {
  id: string;
  username: string;
  email: string;
  displayName: string;
  bio: string;
  avatarColor: string;
  activeDeckId: string;
  settings: UserSettings;
  createdAt: string;
}

export interface AuthResponse {
  token: string;
  user: UserProfile;
}

export interface DeckSummary {
  id: string;
  slug: string;
  title: string;
  subtitle: string;
  category: string;
  level: string;
  description: string;
  totalWords: number;
  learnedWords: number;
  masteredWords: number;
  dueWords: number;
  isActive: boolean;
}

export interface WordExample {
  en: string;
  zh: string;
  source?: string;
}

export interface WordDerivative {
  word: string;
  pos: string;
  meaning: string;
}

export interface WordSynonym {
  word: string;
  diff: string;
}

export interface WordDetail {
  id: string;
  deckId: string;
  word: string;
  phoneticUs: string;
  phoneticUk: string;
  pos: string;
  meaningZh: string;
  meaningEn: string;
  examples: WordExample[];
  etymology: string;
  derivatives: WordDerivative[];
  synonyms: WordSynonym[];
  frequencyRank: number;
  tags: string[];
  isCustom?: boolean;
}

export type CardState = 'new' | 'learning' | 'review' | 'relearning';
export type RatingKey = 'again' | 'hard' | 'good' | 'easy';
export type StudyMode = 'card' | 'spelling' | 'listening';

export interface IntervalPreview {
  again: string;
  hard: string;
  good: string;
  easy: string;
}

export interface UserWordProgressDTO {
  wordId: string;
  state: CardState;
  stability: number;
  difficulty: number;
  elapsedDays: number;
  scheduledDays: number;
  reps: number;
  lapses: number;
  dueAt: string;
  lastReviewAt: string | null;
  isFavorite: boolean;
  isMastered: boolean;
  note: string;
}

export interface StudyWordItem extends WordDetail {
  progress: UserWordProgressDTO | null;
  intervals: IntervalPreview;
  isNew: boolean;
}

export interface StudySessionResponse {
  deck: DeckSummary;
  queue: StudyWordItem[];
  todayReviewed: number;
  todayNewLearned: number;
  dailyNewLimit: number;
  dailyReviewLimit: number;
  streakDays: number;
  totalDue: number;
}

export interface ReviewSubmission {
  wordId: string;
  rating: RatingKey;
  mode: StudyMode;
  durationMs?: number;
  clientReviewedAt?: string;
}

export interface ReviewResultResponse {
  wordId: string;
  progress: UserWordProgressDTO;
  intervals: IntervalPreview;
  todayReviewed: number;
  todayNewLearned: number;
  streakDays: number;
}

export interface PracticeDistractor {
  wordId: string;
  word: string;
  meaningZh: string;
  pos: string;
}

export interface PracticeItem {
  word: StudyWordItem;
  distractors: PracticeDistractor[];
}

export type PracticeSource = 'deck' | 'favorites' | 'mistakes';

export interface PracticeSessionResponse {
  mode: 'spelling' | 'listening';
  source: PracticeSource;
  deckTitle: string;
  items: PracticeItem[];
}

export interface GlobalWordSearchResponse {
  query: string;
  words: StudyWordItem[];
}

export interface UndoReviewResponse {
  undoneWordId: string;
  word: StudyWordItem;
  todayReviewed: number;
  todayNewLearned: number;
  streakDays: number;
}

export interface DeckWordsResponse {
  deck: DeckSummary;
  words: StudyWordItem[];
  total: number;
}

export interface HeatmapDay {
  date: string;
  count: number;
  newCount: number;
  reviewCount: number;
  level: 0 | 1 | 2 | 3 | 4;
}

export interface ForecastDay {
  date: string;
  label: string;
  dueCount: number;
}

export interface RecentReviewItem {
  id: string;
  wordId: string;
  word: string;
  meaningZh: string;
  pos: string;
  rating: RatingKey;
  mode: StudyMode;
  reviewedAt: string;
}

export interface RatingBreakdown {
  again: number;
  hard: number;
  good: number;
  easy: number;
}

export interface HourlyBucket {
  hour: number;
  count: number;
}

export interface StatsOverviewResponse {
  streakDays: number;
  longestStreak: number;
  totalCheckInDays: number;
  totalLearned: number;
  totalMastered: number;
  totalReviews: number;
  retentionRate: number;
  todayReviewed: number;
  todayNewLearned: number;
  todayMinutes: number;
  dailyGoalTarget: number;
  heatmap: HeatmapDay[];
  forecast: ForecastDay[];
  masteryBreakdown: {
    newCount: number;
    learningCount: number;
    reviewCount: number;
    masteredCount: number;
  };
  recentQuote: {
    en: string;
    zh: string;
    author: string;
  };
  recentReviews: RecentReviewItem[];
  ratingBreakdown: RatingBreakdown;
  hourlyDistribution: HourlyBucket[];
  timezone: string;
}

export type LeaderboardPeriod = 'today' | 'week' | 'streak' | 'mastered';

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  displayName: string;
  username: string;
  bio: string;
  avatarColor: string;
  score: number;
  unit: string;
  streakDays: number;
  totalMastered: number;
  cheersCount: number;
  cheeredByMe: boolean;
  isCurrentUser: boolean;
}

export interface CheerResponse {
  targetUserId: string;
  cheersCount: number;
  cheeredByMe: boolean;
}

export interface LeaderboardResponse {
  period: LeaderboardPeriod;
  entries: LeaderboardEntry[];
  currentUserRank: LeaderboardEntry | null;
  updatedAt: string;
}
