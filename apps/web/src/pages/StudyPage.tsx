import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Flame,
  Keyboard,
  Share2,
  Plus,
  Headphones,
  CheckCircle2,
  RefreshCw,
  BookOpen,
  Undo2,
  X,
} from 'lucide-react';
import {
  DEFAULT_APPEARANCE_SETTINGS,
  computeNextFsrsState,
  progressToFsrsState,
  type RatingKey,
  type StudyWordItem,
  type StatsOverviewResponse,
} from '@yesword/shared';
import { WordCard } from '../components/WordCard';
import { SharePosterModal } from '../components/SharePosterModal';
import { api, ApiError, reviewQueue } from '../lib/api';
import { playWordAudio, preloadWordAudio } from '../lib/audio';
import { useAuthStore } from '../store/useAuthStore';
import { toast } from '../store/useToastStore';

interface SessionQueueItem {
  key: string;
  word: StudyWordItem;
  isRequeued?: boolean;
}

interface StudyActionRecord {
  type: 'review' | 'master';
  word: StudyWordItem;
  wasRequeued?: boolean;
  rating?: RatingKey;
  requeuedKey?: string;
}

const RATING_CONFIG: {
  key: RatingKey;
  shortcut: string;
  label: string;
  sublabel: string;
  toneClass: string;
  badgeClass: string;
}[] = [
  {
    key: 'again',
    shortcut: '1',
    label: '重来',
    sublabel: '本轮稍后重现',
    toneClass:
      'hover:border-[var(--clay)]/45 hover:bg-[var(--clay-soft)]/70 focus-visible:border-[var(--clay)]',
    badgeClass: 'text-[var(--clay)] bg-[var(--clay-soft)]',
  },
  {
    key: 'hard',
    shortcut: '2',
    label: '模糊',
    sublabel: '印象尚浅',
    toneClass:
      'hover:border-[var(--ochre)]/45 hover:bg-[var(--ochre-soft)]/70 focus-visible:border-[var(--ochre)]',
    badgeClass: 'text-[var(--ochre)] bg-[var(--ochre-soft)]',
  },
  {
    key: 'good',
    shortcut: '3',
    label: '认识',
    sublabel: '顺利回忆',
    toneClass:
      'hover:border-[var(--sage)]/45 hover:bg-[var(--sage-soft)]/75 focus-visible:border-[var(--sage)]',
    badgeClass: 'text-[var(--sage)] bg-[var(--sage-soft)]',
  },
  {
    key: 'easy',
    shortcut: '4',
    label: '很熟',
    sublabel: '脱口而出',
    toneClass:
      'hover:border-[var(--accent)]/45 hover:bg-[var(--accent-soft)]/80 focus-visible:border-[var(--accent)]',
    badgeClass: 'text-[var(--accent)] bg-[var(--accent-soft)]',
  },
];

const THREE_WAY_CONFIG: {
  key: RatingKey;
  shortcut: string;
  label: string;
  sublabel: string;
  toneClass: string;
  badgeClass: string;
}[] = [
  {
    key: 'again',
    shortcut: '1',
    label: '不认识',
    sublabel: '稍后再见',
    toneClass:
      'hover:border-[var(--clay)]/45 hover:bg-[var(--clay-soft)]/70 focus-visible:border-[var(--clay)]',
    badgeClass: 'text-[var(--clay)] bg-[var(--clay-soft)]',
  },
  {
    key: 'hard',
    shortcut: '2',
    label: '模糊',
    sublabel: '略有印象',
    toneClass:
      'hover:border-[var(--ochre)]/45 hover:bg-[var(--ochre-soft)]/70 focus-visible:border-[var(--ochre)]',
    badgeClass: 'text-[var(--ochre)] bg-[var(--ochre-soft)]',
  },
  {
    key: 'good',
    shortcut: '3',
    label: '认识',
    sublabel: '记住释义',
    toneClass:
      'hover:border-[var(--sage)]/45 hover:bg-[var(--sage-soft)]/75 focus-visible:border-[var(--sage)]',
    badgeClass: 'text-[var(--sage)] bg-[var(--sage-soft)]',
  },
];

let queueSeq = 0;

export const StudyPage: React.FC = () => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const patchSettings = useAuthStore((s) => s.patchSettings);

  const settings = user?.settings ?? {
    dailyNewLimit: 20,
    dailyReviewLimit: 60,
    accent: 'us' as const,
    autoPlayAudio: true,
    showPhonetic: true,
    showContextTranslation: false,
    theme: 'light' as const,
    appearance: DEFAULT_APPEARANCE_SETTINGS,
  };
  const appearance = {
    ...DEFAULT_APPEARANCE_SETTINGS,
    ...(settings.appearance ?? {}),
  };

  const [queue, setQueue] = useState<SessionQueueItem[]>([]);
  const [actionHistory, setActionHistory] = useState<StudyActionRecord[]>([]);
  const [undoing, setUndoing] = useState(false);
  const [initialTotal, setInitialTotal] = useState(0);
  const [completedCount, setCompletedCount] = useState(0);
  const [sessionReviewed, setSessionReviewed] = useState(0);
  const [sessionGoodCount, setSessionGoodCount] = useState(0);
  const [todayReviewed, setTodayReviewed] = useState(0);
  const [todayNewLearned, setTodayNewLearned] = useState(0);
  const [streakDays, setStreakDays] = useState(0);
  const [deckTitle, setDeckTitle] = useState('');
  const [revealed, setRevealed] = useState(false);
  const [loadingExtra, setLoadingExtra] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);

  // Share poster state
  const [posterOpen, setPosterOpen] = useState(false);
  const [posterStats, setPosterStats] = useState<StatsOverviewResponse | null>(null);

  const cardShownAtRef = useRef<number>(Date.now());
  const sessionDeckIdRef = useRef<string | undefined>(undefined);

  const {
    data: sessionData,
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: ['study-session', user?.activeDeckId],
    queryFn: () => api.getStudySession({ deckId: user?.activeDeckId }),
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });

  // Hydrate local working queue when session loads or active deck switches
  useEffect(() => {
    if (!sessionData) return;
    if (sessionDeckIdRef.current === sessionData.deck.id && queue.length > 0) {
      return;
    }
    sessionDeckIdRef.current = sessionData.deck.id;
    const mapped: SessionQueueItem[] = sessionData.queue.map((w) => ({
      key: `${w.id}-${++queueSeq}`,
      word: w,
    }));
    setQueue(mapped);
    setActionHistory([]);
    setInitialTotal(mapped.length);
    setCompletedCount(0);
    setSessionReviewed(0);
    setSessionGoodCount(0);
    setTodayReviewed(sessionData.todayReviewed);
    setTodayNewLearned(sessionData.todayNewLearned);
    setStreakDays(sessionData.streakDays);
    setDeckTitle(sessionData.deck.title);
    setRevealed(false);
    cardShownAtRef.current = Date.now();
  }, [sessionData]);

  // Listen to background review sync completions to keep server-truth counters updated
  useEffect(() => {
    return reviewQueue.onSynced((results) => {
      const last = results[results.length - 1];
      if (last) {
        setTodayReviewed((prev) => Math.max(prev, last.todayReviewed));
        setTodayNewLearned((prev) => Math.max(prev, last.todayNewLearned));
        setStreakDays((prev) => Math.max(prev, last.streakDays));
      }
      void queryClient.invalidateQueries({ queryKey: ['stats-overview'] });
      void queryClient.invalidateQueries({ queryKey: ['decks'] });
    });
  }, [queryClient]);

  const currentItem = queue[0] ?? null;
  const nextItem = queue[1] ?? null;

  // Auto-play current word & preload NEXT word audio
  useEffect(() => {
    if (!currentItem) return;
    cardShownAtRef.current = Date.now();
    if (settings.autoPlayAudio) {
      void playWordAudio(currentItem.word.word, settings.accent);
    }
    if (nextItem) {
      preloadWordAudio(nextItem.word.word, settings.accent);
    }
  }, [currentItem?.key, settings.accent, settings.autoPlayAudio, nextItem?.word.word]);

  const handleToggleAccent = useCallback(() => {
    const nextAccent: 'us' | 'uk' = settings.accent === 'us' ? 'uk' : 'us';
    patchSettings({ accent: nextAccent });
    api.updateMe({ settings: { accent: nextAccent } }).catch(() => undefined);
    if (currentItem) {
      void playWordAudio(currentItem.word.word, nextAccent);
    }
  }, [settings.accent, patchSettings, currentItem]);

  const handleToggleFavorite = useCallback(
    (wordId: string) => {
      setQueue((prev) =>
        prev.map((item) => {
          if (item.word.id !== wordId) return item;
          const prevFav = item.word.progress?.isFavorite ?? false;
          const nextFav = !prevFav;
          return {
            ...item,
            word: {
              ...item.word,
              progress: item.word.progress
                ? { ...item.word.progress, isFavorite: nextFav }
                : {
                    wordId,
                    state: 'new',
                    stability: 0,
                    difficulty: 0,
                    elapsedDays: 0,
                    scheduledDays: 0,
                    reps: 0,
                    lapses: 0,
                    dueAt: new Date().toISOString(),
                    lastReviewAt: null,
                    isFavorite: nextFav,
                    isMastered: false,
                    note: '',
                  },
            },
          };
        })
      );

      api
        .toggleFavorite(wordId)
        .then((res) => {
          toast.info(res.isFavorite ? '已加入生词收藏本' : '已取消收藏');
          void queryClient.invalidateQueries({ queryKey: ['favorites'] });
        })
        .catch(() => {
          toast.error('收藏状态同步失败');
        });
    },
    [queryClient]
  );

  const handleSaveNote = useCallback(
    async (wordId: string, note: string) => {
      try {
        const res = await api.saveWordNote(wordId, note);
        setQueue((prev) =>
          prev.map((item) => {
            if (item.word.id !== wordId) return item;
            return {
              ...item,
              word: {
                ...item.word,
                progress: item.word.progress
                  ? { ...item.word.progress, note: res.note }
                  : {
                      wordId,
                      state: 'new',
                      stability: 0,
                      difficulty: 0,
                      elapsedDays: 0,
                      scheduledDays: 0,
                      reps: 0,
                      lapses: 0,
                      dueAt: new Date().toISOString(),
                      lastReviewAt: null,
                      isFavorite: false,
                      isMastered: false,
                      note: res.note,
                    },
              },
            };
          })
        );
        toast.success(res.note ? '助记笔记已保存' : '助记笔记已清空');
        void Promise.all([
          queryClient.invalidateQueries({ queryKey: ['deck-words'] }),
          queryClient.invalidateQueries({ queryKey: ['favorites'] }),
        ]);
      } catch (err) {
        toast.error(err instanceof ApiError ? err.message : '保存笔记失败');
        throw err;
      }
    },
    [queryClient]
  );

  const handleMasterWord = useCallback(
    (wordId: string) => {
      if (!currentItem || currentItem.word.id !== wordId) return;
      const word = currentItem.word;

      // Immediately advance queue for 0ms feel
      setActionHistory((prev) => [
        ...prev.slice(-19),
        {
          type: 'master',
          word,
          wasRequeued: currentItem.isRequeued,
        },
      ]);
      setQueue((prev) => prev.slice(1));
      setCompletedCount((c) => c + 1);
      setRevealed(false);

      toast.success(`已标熟「${word.word}」，90 天内不再打扰`);

      api
        .masterWord(word.id, true)
        .then(() => {
          void Promise.all([
            queryClient.invalidateQueries({ queryKey: ['decks'] }),
            queryClient.invalidateQueries({ queryKey: ['stats-overview'] }),
            queryClient.invalidateQueries({ queryKey: ['deck-words'] }),
          ]);
        })
        .catch(() => {
          toast.error(`标熟「${word.word}」同步失败，请稍后重试`);
        });
    },
    [currentItem, queryClient]
  );

  const handleRate = useCallback(
    (rating: RatingKey) => {
      if (!currentItem) return;

      const durationMs = Math.min(600000, Math.max(200, Date.now() - cardShownAtRef.current));
      const word = currentItem.word;

      // 1. Optimistically enqueue review for instant 0ms UI advance
      reviewQueue.enqueue({
        wordId: word.id,
        rating,
        mode: 'card',
        durationMs,
        clientReviewedAt: new Date().toISOString(),
      });

      // 2. Compute local next FSRS state so re-queued card has real intervals
      const { next, isMastered, intervals } = computeNextFsrsState(
        progressToFsrsState(word.progress),
        rating,
        new Date()
      );

      const updatedWord: StudyWordItem = {
        ...word,
        isNew: false,
        intervals,
        progress: {
          wordId: word.id,
          ...next,
          isFavorite: word.progress?.isFavorite ?? false,
          isMastered,
          note: word.progress?.note ?? '',
        },
      };

      const requeuedKey = rating === 'again' ? `${word.id}-retry-${++queueSeq}` : undefined;

      setActionHistory((prev) => [
        ...prev.slice(-19),
        {
          type: 'review',
          word,
          wasRequeued: currentItem.isRequeued,
          rating,
          requeuedKey,
        },
      ]);

      setSessionReviewed((c) => c + 1);
      if (rating === 'good' || rating === 'easy') {
        setSessionGoodCount((c) => c + 1);
      }
      setTodayReviewed((c) => c + 1);
      if (word.isNew && !currentItem.isRequeued) {
        setTodayNewLearned((c) => c + 1);
      }
      setStreakDays((s) => Math.max(s, 1));

      setQueue((prev) => {
        const rest = prev.slice(1);
        if (rating === 'again' && requeuedKey) {
          const insertIdx = Math.min(rest.length, rest.length >= 3 ? 3 : rest.length);
          const requeued: SessionQueueItem = {
            key: requeuedKey,
            word: updatedWord,
            isRequeued: true,
          };
          const nextQueue = [...rest];
          nextQueue.splice(insertIdx, 0, requeued);
          return nextQueue;
        }
        setCompletedCount((c) => c + 1);
        return rest;
      });

      setRevealed(false);
    },
    [currentItem]
  );

  const handleUndo = useCallback(async () => {
    if (undoing || actionHistory.length === 0) return;
    const last = actionHistory[actionHistory.length - 1];
    setUndoing(true);

    try {
      if (last.type === 'master') {
        const res = await api.masterWord(last.word.id, false);
        const restoredWord: StudyWordItem = {
          ...last.word,
          progress: res.progress,
          intervals: res.intervals,
        };
        setActionHistory((prev) => prev.slice(0, -1));
        setQueue((prev) => [
          {
            key: `${restoredWord.id}-undo-${++queueSeq}`,
            word: restoredWord,
            isRequeued: last.wasRequeued,
          },
          ...prev,
        ]);
        setCompletedCount((c) => Math.max(0, c - 1));
        setRevealed(false);
        toast.info(`已撤销「${last.word.word}」的标熟状态`);
      } else {
        const res = await api.undoLastReview();
        const restoredWord = res.word ?? last.word;

        setActionHistory((prev) => prev.slice(0, -1));
        setQueue((prev) => {
          const cleaned = last.requeuedKey
            ? prev.filter((item) => item.key !== last.requeuedKey)
            : prev;
          return [
            {
              key: `${restoredWord.id}-undo-${++queueSeq}`,
              word: restoredWord,
              isRequeued: last.wasRequeued,
            },
            ...cleaned,
          ];
        });
        setTodayReviewed(res.todayReviewed);
        setTodayNewLearned(res.todayNewLearned);
        setStreakDays(res.streakDays);
        if (last.rating !== 'again') {
          setCompletedCount((c) => Math.max(0, c - 1));
        }
        setSessionReviewed((c) => Math.max(0, c - 1));
        if (last.rating === 'good' || last.rating === 'easy') {
          setSessionGoodCount((c) => Math.max(0, c - 1));
        }
        setRevealed(false);
        toast.info('已撤销上一次评价');
      }

      void Promise.all([
        queryClient.invalidateQueries({ queryKey: ['stats-overview'] }),
        queryClient.invalidateQueries({ queryKey: ['decks'] }),
      ]);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : '撤销失败，请稍后重试');
    } finally {
      setUndoing(false);
    }
  }, [undoing, actionHistory, queryClient]);

  // Full keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (posterOpen) return;
      if (document.querySelector('[role="dialog"]')) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.key === 'z' || e.key === 'Z') {
        if (actionHistory.length > 0) {
          e.preventDefault();
          void handleUndo();
        }
        return;
      }

      if (!currentItem) return;

      if (e.code === 'Space') {
        e.preventDefault();
        if (!revealed) {
          setRevealed(true);
        } else {
          void playWordAudio(currentItem.word.word, settings.accent);
        }
        return;
      }

      if (e.key === 'Enter') {
        e.preventDefault();
        if (!revealed) {
          setRevealed(true);
        } else {
          handleRate('good');
        }
        return;
      }

      if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        void playWordAudio(currentItem.word.word, settings.accent);
        return;
      }

      if (e.key === 's' || e.key === 'S') {
        e.preventDefault();
        handleToggleFavorite(currentItem.word.id);
        return;
      }

      if (e.key === 'k' || e.key === 'K') {
        e.preventDefault();
        handleMasterWord(currentItem.word.id);
        return;
      }

      if (e.key === '?') {
        e.preventDefault();
        setShowShortcuts((v) => !v);
        return;
      }

      if (revealed) {
        if (e.key === '1') {
          e.preventDefault();
          handleRate('again');
        } else if (e.key === '2') {
          e.preventDefault();
          handleRate('hard');
        } else if (e.key === '3') {
          e.preventDefault();
          handleRate('good');
        } else if (e.key === '4') {
          e.preventDefault();
          handleRate('easy');
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    currentItem,
    revealed,
    posterOpen,
    settings.accent,
    actionHistory.length,
    handleRate,
    handleToggleFavorite,
    handleMasterWord,
    handleUndo,
  ]);

  const handleLoadExtraWords = async () => {
    setLoadingExtra(true);
    try {
      await reviewQueue.flush();
      const extra = await api.getStudySession({
        deckId: user?.activeDeckId,
        extraNew: 10,
      });
      if (!extra.queue.length) {
        toast.info('当前词书的词汇已全部学完，可前往词书库切换新词书');
        return;
      }
      const mapped: SessionQueueItem[] = extra.queue.map((w) => ({
        key: `${w.id}-${++queueSeq}`,
        word: w,
      }));
      setQueue(mapped);
      setActionHistory([]);
      setInitialTotal(mapped.length);
      setCompletedCount(0);
      setTodayReviewed(extra.todayReviewed);
      setTodayNewLearned(extra.todayNewLearned);
      setStreakDays(extra.streakDays);
      setRevealed(false);
      toast.success(`已为你补充 ${mapped.length} 个词条`);
    } catch {
      toast.error('获取更多新词失败，请稍后重试');
    } finally {
      setLoadingExtra(false);
    }
  };

  const handleOpenPoster = async () => {
    setPosterOpen(true);
    try {
      await reviewQueue.flush();
      const overview = await api.getStatsOverview();
      setPosterStats(overview);
    } catch {
      toast.error('获取统计数据失败');
    }
  };

  const progressRatio =
    initialTotal > 0 ? Math.min(100, Math.round((completedCount / initialTotal) * 100)) : 100;
  const sessionAccuracy =
    sessionReviewed > 0 ? Math.round((sessionGoodCount / sessionReviewed) * 100) : 100;

  if (isLoading) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 pt-8 sm:pt-12">
        <div className="h-6 w-48 rounded-lg bg-[var(--bg-sidebar)] animate-pulse mb-6" />
        <div className="paper-card rounded-2xl p-8 sm:p-10 space-y-6 animate-pulse">
          <div className="h-4 w-24 rounded bg-[var(--bg-subtle)]" />
          <div className="h-12 w-56 mx-auto rounded-xl bg-[var(--bg-subtle)]" />
          <div className="h-8 w-36 mx-auto rounded-full bg-[var(--bg-subtle)]" />
          <div className="space-y-3 pt-4">
            <div className="h-16 rounded-xl bg-[var(--bg-subtle)]" />
            <div className="h-16 rounded-xl bg-[var(--bg-subtle)]" />
          </div>
        </div>
      </div>
    );
  }

  if (isError) {
    return (
      <div className="max-w-xl mx-auto px-4 pt-16 text-center">
        <div className="paper-card rounded-2xl p-8 space-y-4">
          <p className="font-serif-editorial text-xl text-[var(--ink-primary)]">
            暂时无法加载学习队列
          </p>
          <p className="text-sm text-[var(--ink-secondary)]">
            {error instanceof Error ? error.message : '请检查后端服务是否正常运行'}
          </p>
          <button
            type="button"
            onClick={() => void refetch()}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-sm font-medium transition-colors"
          >
            <RefreshCw className="w-4 h-4" /> 重新加载
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 pt-4 sm:pt-6">
      {/* Quiet Top Progress Strip */}
      <header className="mb-4 sm:mb-5">
        <div className="flex items-center justify-between gap-2.5 flex-wrap">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => navigate('/decks')}
              className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--ink-primary)] hover:text-[var(--accent)] transition-colors truncate"
              title="切换词书"
            >
              <BookOpen className="w-4 h-4 text-[var(--accent)] shrink-0" />
              <span className="truncate">{deckTitle || '今日词书'}</span>
            </button>
            <span className="text-[var(--ink-muted)] text-xs">·</span>
            <span className="font-mono-num text-xs text-[var(--ink-secondary)] whitespace-nowrap">
              本轮 {completedCount}/{initialTotal}
            </span>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 text-xs">
            <AnimatePresence>
              {actionHistory.length > 0 && (
                <motion.button
                  initial={{ opacity: 0, scale: 0.94 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.94 }}
                  type="button"
                  disabled={undoing}
                  onClick={() => void handleUndo()}
                  title="撤销上一词 (Z)"
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)] border border-[var(--border-hairline)] hover:border-[var(--border-strong)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] transition-colors disabled:opacity-50"
                >
                  <Undo2 className="w-3.5 h-3.5 text-[var(--accent)]" />
                  <span>{undoing ? '撤销中…' : '撤销上一词'}</span>
                  <kbd className="hidden sm:inline font-mono-num text-[10px] text-[var(--ink-muted)] ml-0.5">
                    Z
                  </kbd>
                </motion.button>
              )}
            </AnimatePresence>

            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[var(--bg-sidebar)] border border-[var(--border-hairline)] text-[var(--ink-secondary)] font-mono-num">
              今日 {todayReviewed} 词
              <span className="text-[var(--ink-muted)] hidden sm:inline">· 新 {todayNewLearned}</span>
            </span>

            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] font-mono-num font-medium">
              <Flame className="w-3.5 h-3.5" />
              {streakDays}天
            </span>

            <button
              type="button"
              onClick={() => setShowShortcuts((v) => !v)}
              title="快捷键说明 (?)"
              aria-label="快捷键说明"
              className="hidden sm:inline-flex items-center justify-center p-1.5 rounded-lg border border-[var(--border-hairline)] text-[var(--ink-muted)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-surface)] transition-colors"
            >
              <Keyboard className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Hairline Terracotta Progress Bar */}
        <div className="mt-3 h-[3px] w-full rounded-full bg-[var(--border-hairline)] overflow-hidden">
          <motion.div
            className="h-full bg-[var(--accent)] rounded-full"
            initial={false}
            animate={{ width: `${progressRatio}%` }}
            transition={{ duration: 0.35, ease: 'easeOut' }}
          />
        </div>

        {/* Optional Keyboard Shortcuts Bar */}
        <AnimatePresence>
          {showShortcuts && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              className="overflow-hidden"
            >
              <div className="mt-3 px-4 py-2.5 rounded-xl bg-[var(--bg-sidebar)] border border-[var(--border-hairline)] flex items-center justify-between gap-4 flex-wrap text-xs text-[var(--ink-secondary)]">
                <div className="flex items-center gap-x-4 gap-y-1.5 flex-wrap">
                  <span>
                    <kbd className="font-mono-num px-1.5 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)] mr-1">
                      Space
                    </kbd>
                    展开释义 / 重听
                  </span>
                  <span>
                    <kbd className="font-mono-num px-1.5 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)] mr-1">
                      1-4
                    </kbd>
                    重来 / 模糊 / 认识 / 很熟
                  </span>
                  <span>
                    <kbd className="font-mono-num px-1.5 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)] mr-1">
                      R
                    </kbd>
                    朗读
                  </span>
                  <span>
                    <kbd className="font-mono-num px-1.5 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)] mr-1">
                      S
                    </kbd>
                    收藏
                  </span>
                  <span>
                    <kbd className="font-mono-num px-1.5 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)] mr-1">
                      K
                    </kbd>
                    一键标熟
                  </span>
                  <span>
                    <kbd className="font-mono-num px-1.5 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)] mr-1">
                      Z
                    </kbd>
                    撤销上一词
                  </span>
                  <span>
                    <kbd className="font-mono-num px-1.5 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)] mr-1">
                      ⌘K
                    </kbd>
                    快速查词
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowShortcuts(false)}
                  className="text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                  aria-label="收起快捷键提示"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </header>

      {/* Main Word Card or Session Completion */}
      {currentItem ? (
        <div className="space-y-4">
          <AnimatePresence mode="wait">
            <motion.div
              key={currentItem.key}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            >
              <WordCard
                word={currentItem.word}
                accent={settings.accent}
                showPhonetic={settings.showPhonetic}
                showContextTranslation={settings.showContextTranslation}
                showWordTags={appearance.showWordTags}
                showExtendedBreakdown={appearance.showExtendedBreakdown}
                revealed={revealed}
                isRequeued={currentItem.isRequeued}
                onReveal={() => setRevealed(true)}
                onToggleFavorite={handleToggleFavorite}
                onToggleAccent={handleToggleAccent}
                onMasterWord={handleMasterWord}
                onSaveNote={handleSaveNote}
              />
            </motion.div>
          </AnimatePresence>

          {/* Sticky Bottom FSRS Action Bar (always reachable across phone, tablet & laptop) */}
          <div className="study-sticky-bar sticky bottom-[66px] md:bottom-3 z-20 -mx-2 px-2 py-2 rounded-2xl bg-[var(--bg-canvas)]/92 backdrop-blur-md">
            {!revealed ? (
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setRevealed(true)}
                  className="flex-1 py-3.5 px-6 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-[15px] font-medium shadow-xs transition-colors flex items-center justify-center gap-2"
                >
                  <span>显示释义与语源</span>
                  <kbd className="hidden sm:inline-block px-1.5 py-0.5 rounded bg-white/18 font-mono-num text-[11px]">
                    Space
                  </kbd>
                </button>
              </div>
            ) : appearance.ratingStyle === 'pills' ? (
              <motion.div
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.16 }}
                className="grid grid-cols-2 sm:grid-cols-4 gap-2"
              >
                {RATING_CONFIG.map((cfg) => (
                  <button
                    key={cfg.key}
                    type="button"
                    onClick={() => handleRate(cfg.key)}
                    className={`paper-card rounded-full px-3.5 py-2.5 flex items-center justify-between gap-2 transition-all active:scale-[0.98] ${cfg.toneClass}`}
                  >
                    <span className="inline-flex items-center gap-1.5 min-w-0">
                      <kbd className="hidden sm:inline-flex items-center justify-center w-4 h-4 rounded-full bg-[var(--bg-subtle)] font-mono-num text-[10px] text-[var(--ink-muted)] shrink-0">
                        {cfg.shortcut}
                      </kbd>
                      <span className="text-sm font-medium text-[var(--ink-primary)] truncate">
                        {cfg.label}
                      </span>
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full font-mono-num text-[11px] font-medium shrink-0 ${cfg.badgeClass}`}
                    >
                      {currentItem.word.intervals[cfg.key]}
                    </span>
                  </button>
                ))}
              </motion.div>
            ) : appearance.ratingStyle === 'three-way' ? (
              <motion.div
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.16 }}
                className="grid grid-cols-3 gap-2.5"
              >
                {THREE_WAY_CONFIG.map((cfg) => (
                  <button
                    key={cfg.key}
                    type="button"
                    onClick={() => handleRate(cfg.key)}
                    className={`group paper-card rounded-xl px-3 sm:px-4 py-3.5 text-center transition-all active:scale-[0.98] ${cfg.toneClass}`}
                  >
                    <div className="flex items-center justify-center gap-1.5">
                      <span className="text-[15px] sm:text-base font-medium text-[var(--ink-primary)]">
                        {cfg.label}
                      </span>
                      <kbd className="hidden sm:inline-flex items-center justify-center w-5 h-5 rounded-md bg-[var(--bg-subtle)] border border-[var(--border-hairline)] font-mono-num text-[11px] text-[var(--ink-muted)]">
                        {cfg.shortcut}
                      </kbd>
                    </div>
                    <div className="mt-1.5 flex items-center justify-center gap-1.5">
                      <span
                        className={`inline-block px-2 py-0.5 rounded-md font-mono-num text-[11px] font-medium ${cfg.badgeClass}`}
                      >
                        {currentItem.word.intervals[cfg.key]}
                      </span>
                      <span className="hidden sm:inline text-[11px] text-[var(--ink-muted)]">
                        {cfg.sublabel}
                      </span>
                    </div>
                  </button>
                ))}
              </motion.div>
            ) : (
              <motion.div
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.16 }}
                className="grid grid-cols-2 sm:grid-cols-4 gap-2.5"
              >
                {RATING_CONFIG.map((cfg) => (
                  <button
                    key={cfg.key}
                    type="button"
                    onClick={() => handleRate(cfg.key)}
                    className={`group paper-card rounded-xl px-3.5 py-3 text-left transition-all active:scale-[0.98] ${cfg.toneClass}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[15px] font-medium text-[var(--ink-primary)]">
                        {cfg.label}
                      </span>
                      <kbd className="hidden sm:inline-flex items-center justify-center w-5 h-5 rounded-md bg-[var(--bg-subtle)] border border-[var(--border-hairline)] font-mono-num text-[11px] text-[var(--ink-muted)]">
                        {cfg.shortcut}
                      </kbd>
                    </div>
                    <div className="mt-2 flex items-center justify-between gap-1">
                      <span
                        className={`inline-block px-2 py-0.5 rounded-md font-mono-num text-[11.5px] font-medium ${cfg.badgeClass}`}
                      >
                        {currentItem.word.intervals[cfg.key]}
                      </span>
                      <span className="text-[11px] text-[var(--ink-muted)] truncate">
                        {cfg.sublabel}
                      </span>
                    </div>
                  </button>
                ))}
              </motion.div>
            )}
          </div>
        </div>
      ) : (
        /* Editorial Session Complete Celebration */
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          className="paper-card rounded-2xl p-8 sm:p-12 text-center"
        >
          <div className="w-12 h-12 mx-auto rounded-2xl bg-[var(--sage-soft)] text-[var(--sage)] flex items-center justify-center mb-5">
            <CheckCircle2 className="w-6 h-6" />
          </div>

          <p className="font-mono-num text-xs uppercase tracking-[0.15em] text-[var(--accent)]">
            SESSION COMPLETE · 本轮达成
          </p>

          <h2 className="mt-2 font-serif-editorial text-3xl sm:text-4xl font-medium tracking-[-0.02em] text-[var(--ink-primary)]">
            今日记忆节律已完成
          </h2>

          <p className="mt-3 text-sm text-[var(--ink-secondary)] max-w-md mx-auto leading-relaxed">
            {sessionReviewed > 0
              ? '每一个在遗忘边缘被轻轻唤起的单词，都会在长期记忆里扎得更深。'
              : '当前词书的今日计划与到期复习均已清零，可以小憩片刻，或再加练一组新词。'}
          </p>

          {/* Session Metrics */}
          <div className="mt-8 grid grid-cols-3 gap-3 max-w-md mx-auto">
            <div className="rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] p-3.5">
              <div className="text-[11px] text-[var(--ink-muted)]">今日已学</div>
              <div className="mt-1 font-mono-num text-2xl font-medium text-[var(--ink-primary)]">
                {todayReviewed}
              </div>
            </div>
            <div className="rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] p-3.5">
              <div className="text-[11px] text-[var(--ink-muted)]">本轮认识率</div>
              <div className="mt-1 font-mono-num text-2xl font-medium text-[var(--sage)]">
                {sessionAccuracy}%
              </div>
            </div>
            <div className="rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] p-3.5">
              <div className="text-[11px] text-[var(--ink-muted)]">连续打卡</div>
              <div className="mt-1 font-mono-num text-2xl font-medium text-[var(--accent)]">
                {streakDays}天
              </div>
            </div>
          </div>

          {/* Primary Actions */}
          <div className="mt-8 flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => void handleOpenPoster()}
              className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-sm font-medium transition-colors"
            >
              <Share2 className="w-4 h-4" />
              生成极简打卡海报
            </button>

            <button
              type="button"
              disabled={loadingExtra}
              onClick={() => void handleLoadExtraWords()}
              className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-sm font-medium text-[var(--ink-primary)] transition-colors disabled:opacity-60"
            >
              <Plus className="w-4 h-4 text-[var(--accent)]" />
              {loadingExtra ? '正在准备新词…' : '再来 10 个新词'}
            </button>

            <button
              type="button"
              onClick={() => navigate('/practice')}
              className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[var(--bg-subtle)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-hairline)] text-sm text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] transition-colors"
            >
              <Headphones className="w-4 h-4" />
              去拼写 / 听音巩固
            </button>
          </div>
        </motion.div>
      )}

      {/* Share Poster Modal */}
      <SharePosterModal
        open={posterOpen}
        onClose={() => setPosterOpen(false)}
        stats={posterStats}
        user={user}
        deckTitle={deckTitle}
      />
    </div>
  );
};
