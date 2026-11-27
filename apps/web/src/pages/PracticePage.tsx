import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'framer-motion';
import {
  PenLine,
  Headphones,
  Volume2,
  Lightbulb,
  ArrowRight,
  RotateCcw,
  Check,
  X,
  Eye,
  Star,
  CheckCircle2,
  BookOpen,
  Flame,
  Radio,
} from 'lucide-react';
import type { PracticeItem, PracticeSource, RatingKey, StudyWordItem } from '@yesword/shared';
import { ImmersionPlayer } from '../components/ImmersionPlayer';
import { api, reviewQueue } from '../lib/api';
import { playWordAudio, preloadWordAudio, stopAllAudio } from '../lib/audio';
import { renderHighlightedSentence, renderMaskedSentence, stripLeadingPos } from '../lib/wordMatch';
import { useAuthStore } from '../store/useAuthStore';
import { toast } from '../store/useToastStore';

type PracticeMode = 'spelling' | 'listening' | 'immersion';

interface ChoiceOption {
  id: string;
  meaningZh: string;
  pos: string;
  isCorrect: boolean;
}

interface PracticeOutcome {
  word: StudyWordItem;
  correct: boolean;
}

function deterministicShuffle<T>(arr: T[], seedStr: string): T[] {
  const copy = [...arr];
  let seed = 0;
  for (let i = 0; i < seedStr.length; i++) {
    seed = (seed * 31 + seedStr.charCodeAt(i)) >>> 0;
  }
  for (let i = copy.length - 1; i > 0; i--) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const j = seed % (i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

const SOURCE_OPTIONS: {
  key: PracticeSource;
  label: string;
  desc: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { key: 'deck', label: '当前词书', desc: '从在学词书抽取', icon: BookOpen },
  { key: 'favorites', label: '收藏生词本', desc: '专攻手动收藏词汇', icon: Star },
  { key: 'mistakes', label: '易错强化', desc: '专攻近期遗忘与模糊词', icon: Flame },
];

function parseModeParam(raw: string | null): PracticeMode {
  if (raw === 'listening' || raw === 'immersion') return raw;
  return 'spelling';
}

function parseSourceParam(raw: string | null): PracticeSource {
  if (raw === 'favorites' || raw === 'mistakes') return raw;
  return 'deck';
}

export const PracticePage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const accent = user?.settings?.accent ?? 'us';
  const autoPlayAudio = user?.settings?.autoPlayAudio ?? true;

  const [mode, setMode] = useState<PracticeMode>(() => parseModeParam(searchParams.get('mode')));
  const [source, setSource] = useState<PracticeSource>(() => parseSourceParam(searchParams.get('source')));
  const [count, setCount] = useState<number>(12);
  const [sessionSeed, setSessionSeed] = useState<number>(1);

  // Sync from URL query params when navigated from DecksPage or external links
  useEffect(() => {
    const paramMode = searchParams.get('mode');
    const paramSource = searchParams.get('source');
    if (paramMode === 'spelling' || paramMode === 'listening' || paramMode === 'immersion') {
      setMode(paramMode);
    }
    if (paramSource === 'deck' || paramSource === 'favorites' || paramSource === 'mistakes') {
      setSource(paramSource);
    }
  }, [searchParams]);

  const handleChangeMode = (nextMode: PracticeMode) => {
    stopAllAudio();
    setMode(nextMode);
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set('mode', nextMode);
    setSearchParams(nextParams, { replace: true });
  };

  const handleChangeSource = (nextSource: PracticeSource) => {
    setSource(nextSource);
    const nextParams = new URLSearchParams(searchParams);
    if (nextSource === 'deck') {
      nextParams.delete('source');
    } else {
      nextParams.set('source', nextSource);
    }
    setSearchParams(nextParams, { replace: true });
  };

  const [index, setIndex] = useState(0);
  const [outcomes, setOutcomes] = useState<PracticeOutcome[]>([]);

  // Spelling state
  const [typed, setTyped] = useState('');
  const [usedHint, setUsedHint] = useState(false);
  const [attempts, setAttempts] = useState(0);
  const [spellingState, setSpellingState] = useState<'typing' | 'wrong' | 'passed' | 'revealed'>('typing');
  const [showHintZh, setShowHintZh] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  // Listening state
  const [selectedChoiceId, setSelectedChoiceId] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);

  const itemShownAtRef = useRef<number>(Date.now());

  const apiPracticeMode: 'spelling' | 'listening' =
    mode === 'spelling' ? 'spelling' : 'listening';

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['practice-session', apiPracticeMode, source, user?.activeDeckId, count, sessionSeed],
    queryFn: () =>
      api.getPracticeSession({
        mode: apiPracticeMode,
        source,
        deckId: user?.activeDeckId,
        count,
      }),
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });

  const items: PracticeItem[] = data?.items ?? [];
  const currentItem = items[index] ?? null;
  const nextItem = items[index + 1] ?? null;
  const isFinished =
    mode !== 'immersion' && !isLoading && items.length > 0 && index >= items.length;

  // Reset per-session state when mode/source/count/seed changes
  useEffect(() => {
    setIndex(0);
    setOutcomes([]);
    setTyped('');
    setUsedHint(false);
    setAttempts(0);
    setSpellingState('typing');
    setShowHintZh(false);
    setSelectedChoiceId(null);
  }, [mode, source, count, sessionSeed, user?.activeDeckId]);

  // Reset per-question state and auto-play audio (spelling & listening modes only)
  useEffect(() => {
    if (!currentItem || mode === 'immersion') return;
    setTyped('');
    setUsedHint(false);
    setAttempts(0);
    setSpellingState('typing');
    setShowHintZh(false);
    setSelectedChoiceId(null);
    itemShownAtRef.current = Date.now();

    if (mode === 'spelling') {
      window.setTimeout(() => inputRef.current?.focus(), 40);
    }

    if (autoPlayAudio || mode === 'listening') {
      setIsPlaying(true);
      void playWordAudio(currentItem.word.word, accent).finally(() => setIsPlaying(false));
    }

    if (nextItem) {
      preloadWordAudio(nextItem.word.word, accent);
    }
  }, [currentItem?.word.id, index, mode, accent, autoPlayAudio, nextItem?.word.word]);

  const listeningOptions: ChoiceOption[] = useMemo(() => {
    if (!currentItem) return [];
    const raw: ChoiceOption[] = [
      {
        id: currentItem.word.id,
        meaningZh: currentItem.word.meaningZh,
        pos: currentItem.word.pos,
        isCorrect: true,
      },
      ...currentItem.distractors.slice(0, 3).map((d) => ({
        id: d.wordId,
        meaningZh: d.meaningZh,
        pos: d.pos,
        isCorrect: false,
      })),
    ];
    return deterministicShuffle(raw, `${currentItem.word.id}-${sessionSeed}`);
  }, [currentItem, sessionSeed]);

  const handlePlayCurrent = useCallback(async () => {
    if (!currentItem) return;
    setIsPlaying(true);
    try {
      await playWordAudio(currentItem.word.word, accent);
    } finally {
      setIsPlaying(false);
    }
  }, [currentItem, accent]);

  const recordOutcomeAndSubmit = useCallback(
    (word: StudyWordItem, rating: RatingKey, correct: boolean) => {
      const durationMs = Math.min(600000, Math.max(200, Date.now() - itemShownAtRef.current));
      const submitMode: 'spelling' | 'listening' =
        mode === 'spelling' ? 'spelling' : 'listening';
      reviewQueue.enqueue({
        wordId: word.id,
        rating,
        mode: submitMode,
        durationMs,
        clientReviewedAt: new Date().toISOString(),
      });
      setOutcomes((prev) => [...prev, { word, correct }]);
      void queryClient.invalidateQueries({ queryKey: ['stats-overview'] });
    },
    [mode, queryClient]
  );

  const handleAdvance = useCallback(() => {
    setIndex((i) => i + 1);
  }, []);

  // --- Spelling Mode Handlers ---
  const handleSpellingHint = useCallback(() => {
    if (!currentItem || spellingState === 'passed' || spellingState === 'revealed') return;
    const target = currentItem.word.word;
    // Find first index where typed doesn't match target (case-insensitive)
    let mismatch = 0;
    while (
      mismatch < target.length &&
      mismatch < typed.length &&
      typed[mismatch].toLowerCase() === target[mismatch].toLowerCase()
    ) {
      mismatch++;
    }
    const nextVal = target.slice(0, Math.min(target.length, mismatch + 1));
    setTyped(nextVal);
    setUsedHint(true);
    setSpellingState('typing');
    inputRef.current?.focus();
  }, [currentItem, typed, spellingState]);

  const handleSpellingReveal = useCallback(() => {
    if (!currentItem || spellingState === 'passed' || spellingState === 'revealed') return;
    setTyped(currentItem.word.word);
    setSpellingState('revealed');
    recordOutcomeAndSubmit(currentItem.word, 'again', false);
    void playWordAudio(currentItem.word.word, accent);
  }, [currentItem, spellingState, recordOutcomeAndSubmit, accent]);

  const handleSpellingSubmit = useCallback(
    (e?: React.FormEvent) => {
      e?.preventDefault();
      if (!currentItem) return;

      if (spellingState === 'passed' || spellingState === 'revealed') {
        handleAdvance();
        return;
      }

      const target = currentItem.word.word.trim().toLowerCase();
      const guess = typed.trim().toLowerCase();
      if (!guess) return;

      if (guess === target) {
        setSpellingState('passed');
        const rating: RatingKey = !usedHint && attempts === 0 ? 'good' : 'hard';
        recordOutcomeAndSubmit(currentItem.word, rating, !usedHint && attempts === 0);
        void playWordAudio(currentItem.word.word, accent);
      } else {
        setAttempts((a) => a + 1);
        setSpellingState('wrong');
      }
    },
    [currentItem, spellingState, typed, usedHint, attempts, recordOutcomeAndSubmit, accent, handleAdvance]
  );

  // --- Listening Mode Handlers ---
  const handleChooseOption = useCallback(
    (option: ChoiceOption) => {
      if (!currentItem || selectedChoiceId !== null) return;
      setSelectedChoiceId(option.id);
      recordOutcomeAndSubmit(
        currentItem.word,
        option.isCorrect ? 'good' : 'again',
        option.isCorrect
      );
    },
    [currentItem, selectedChoiceId, recordOutcomeAndSubmit]
  );

  // Keyboard shortcuts for Listening & general navigation
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!currentItem) return;
      if (document.querySelector('[role="dialog"]')) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (mode === 'listening') {
        if (e.key === 'r' || e.key === 'R') {
          e.preventDefault();
          void handlePlayCurrent();
          return;
        }
        if (selectedChoiceId === null) {
          const num = Number(e.key);
          if (num >= 1 && num <= listeningOptions.length) {
            e.preventDefault();
            handleChooseOption(listeningOptions[num - 1]);
          }
        } else if (e.key === 'Enter' || e.code === 'Space') {
          e.preventDefault();
          handleAdvance();
        }
      } else if (mode === 'spelling') {
        if (e.key === 'Tab') {
          e.preventDefault();
          handleSpellingHint();
        } else if (
          (spellingState === 'passed' || spellingState === 'revealed') &&
          e.key === 'Enter'
        ) {
          e.preventDefault();
          handleAdvance();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    currentItem,
    mode,
    selectedChoiceId,
    listeningOptions,
    spellingState,
    handlePlayCurrent,
    handleChooseOption,
    handleAdvance,
    handleSpellingHint,
  ]);

  const handleToggleFavorite = (wordId: string) => {
    api
      .toggleFavorite(wordId)
      .then((res) => {
        toast.info(res.isFavorite ? '已加入生词收藏本' : '已取消收藏');
        void queryClient.invalidateQueries({ queryKey: ['favorites'] });
      })
      .catch(() => toast.error('操作失败'));
  };

  const progressPct = items.length > 0 ? Math.min(100, Math.round((index / items.length) * 100)) : 0;
  const correctCount = outcomes.filter((o) => o.correct).length;
  const accuracyPct = outcomes.length > 0 ? Math.round((correctCount / outcomes.length) * 100) : 100;

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 pt-5 sm:pt-8">
      {/* Editorial Mode Switcher & Header */}
      <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-4">
        <div>
          <h1 className="font-serif-editorial text-2xl sm:text-3xl font-medium tracking-[-0.02em]">
            拼写与听音巩固
          </h1>
          <p className="text-xs text-[var(--ink-secondary)] mt-1">
            {data?.deckTitle ? `${data.deckTitle} · ` : ''}主动回忆与听觉辨义同步写入 FSRS 记忆模型
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div className="inline-flex p-1 rounded-xl bg-[var(--bg-sidebar)] border border-[var(--border-hairline)]">
            <button
              type="button"
              onClick={() => handleChangeMode('spelling')}
              className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${
                mode === 'spelling'
                  ? 'bg-[var(--bg-surface)] text-[var(--ink-primary)] shadow-xs'
                  : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
              }`}
            >
              <PenLine className="w-3.5 h-3.5 text-[var(--accent)]" />
              拼写模式
            </button>
            <button
              type="button"
              onClick={() => handleChangeMode('listening')}
              className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${
                mode === 'listening'
                  ? 'bg-[var(--bg-surface)] text-[var(--ink-primary)] shadow-xs'
                  : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
              }`}
            >
              <Headphones className="w-3.5 h-3.5 text-[var(--accent)]" />
              听音辨义
            </button>
            <button
              type="button"
              onClick={() => handleChangeMode('immersion')}
              className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${
                mode === 'immersion'
                  ? 'bg-[var(--bg-surface)] text-[var(--ink-primary)] shadow-xs'
                  : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
              }`}
            >
              <Radio className="w-3.5 h-3.5 text-[var(--accent)]" />
              磨耳朵
            </button>
          </div>

          <select
            aria-label="练习题数"
            value={count}
            onChange={(e) => setCount(Number(e.target.value))}
            className="px-2.5 py-2 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-xs font-mono-num text-[var(--ink-secondary)] focus:outline-none focus:border-[var(--accent)]"
          >
            <option value={8}>8 词</option>
            <option value={12}>12 词</option>
            <option value={20}>20 词</option>
          </select>
        </div>
      </header>

      {/* Focused Practice Source Pill Bar */}
      <div className="flex items-center gap-2 flex-wrap mb-5">
        <span className="text-[11px] text-[var(--ink-muted)] mr-0.5">出题来源</span>
        {SOURCE_OPTIONS.map((opt) => {
          const Icon = opt.icon;
          const active = source === opt.key;
          return (
            <button
              key={opt.key}
              type="button"
              onClick={() => handleChangeSource(opt.key)}
              title={opt.desc}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs transition-all border ${
                active
                  ? 'bg-[var(--accent-soft)] border-[var(--accent)]/40 text-[var(--accent)] font-medium'
                  : 'bg-[var(--bg-surface)] border-[var(--border-hairline)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:border-[var(--border-strong)]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{opt.label}</span>
            </button>
          );
        })}
      </div>

      {/* Hairline Progress (spelling & listening only) */}
      {mode !== 'immersion' && items.length > 0 && !isFinished && (
        <div className="mb-5">
          <div className="flex items-center justify-between text-xs text-[var(--ink-muted)] font-mono-num mb-2">
            <span>
              第 {Math.min(index + 1, items.length)} / {items.length} 题
            </span>
            <span>正确 {correctCount}</span>
          </div>
          <div className="h-[3px] rounded-full bg-[var(--border-hairline)] overflow-hidden">
            <motion.div
              className="h-full bg-[var(--accent)] rounded-full"
              animate={{ width: `${progressPct}%` }}
              transition={{ duration: 0.3 }}
            />
          </div>
        </div>
      )}

      {/* Loading */}
      {isLoading && (
        <div className="paper-card rounded-2xl p-8 sm:p-10 space-y-5 animate-pulse">
          <div className="h-5 w-32 rounded bg-[var(--bg-subtle)] mx-auto" />
          <div className="h-12 w-64 rounded-xl bg-[var(--bg-subtle)] mx-auto" />
          <div className="h-24 rounded-xl bg-[var(--bg-subtle)]" />
        </div>
      )}

      {/* Error */}
      {isError && (
        <div className="paper-card rounded-2xl p-8 text-center space-y-4">
          <p className="text-sm text-[var(--ink-secondary)]">无法加载练习题集，请重试</p>
          <button
            type="button"
            onClick={() => void refetch()}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[var(--accent)] text-white text-sm"
          >
            <RotateCcw className="w-4 h-4" /> 重新获取
          </button>
        </div>
      )}

      {/* Tailored Warm Empty States */}
      {!isLoading && !isError && items.length === 0 && (
        <div className="paper-card rounded-2xl p-8 sm:p-10 text-center space-y-4">
          <div className="w-11 h-11 mx-auto rounded-2xl bg-[var(--bg-subtle)] text-[var(--accent)] flex items-center justify-center">
            {source === 'favorites' ? (
              <Star className="w-5 h-5" />
            ) : source === 'mistakes' ? (
              <Flame className="w-5 h-5" />
            ) : (
              <BookOpen className="w-5 h-5" />
            )}
          </div>
          <div className="space-y-1.5">
            <p className="font-serif-editorial text-xl text-[var(--ink-primary)]">
              {source === 'favorites'
                ? '生词收藏本暂时还是空的'
                : source === 'mistakes'
                  ? '目前没有需要强化的易错词'
                  : '当前词书暂无可练习词条'}
            </p>
            <p className="text-sm text-[var(--ink-secondary)] max-w-md mx-auto leading-relaxed">
              {source === 'favorites'
                ? '在今日学习、词库浏览或 ⌘K 快速查词中点亮星标，即可随时来这里进行生词专练。'
                : source === 'mistakes'
                  ? '你在学习中标记为「重来」或遗忘次数较多的词会自动归集到此，记忆状态很稳健！'
                  : '请先到今日学习中学习几个新词，或切换其他词书。'}
            </p>
          </div>
          <div className="flex items-center justify-center gap-2.5 flex-wrap pt-1">
            {source !== 'deck' && (
              <button
                type="button"
                onClick={() => handleChangeSource('deck')}
                className="px-4 py-2 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-medium transition-colors"
              >
                切回当前词书练习
              </button>
            )}
            <button
              type="button"
              onClick={() => navigate('/')}
              className="px-4 py-2 rounded-xl bg-[var(--bg-subtle)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-hairline)] text-xs font-medium text-[var(--ink-primary)] transition-colors"
            >
              前往今日学习
            </button>
          </div>
        </div>
      )}

      {/* IMMERSION AUTO-PLAY MODE (磨耳朵) */}
      {!isLoading && !isError && items.length > 0 && mode === 'immersion' && (
        <ImmersionPlayer
          items={items}
          deckTitle={data?.deckTitle ?? '精选词书'}
          accent={accent}
          onReload={() => setSessionSeed((s) => s + 1)}
        />
      )}

      {/* SPELLING MODE */}
      {!isLoading && currentItem && mode === 'spelling' && (
        <AnimatePresence mode="wait">
          <motion.div
            key={`spell-${currentItem.word.id}-${index}`}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ duration: 0.18 }}
            className="paper-card rounded-2xl p-6 sm:p-8 lg:p-10"
          >
            {/* Prompt Meaning + Audio */}
            <div className="text-center space-y-3">
              <div className="inline-flex items-center gap-2">
                {currentItem.word.pos && (
                  <span className="px-2 py-0.5 rounded-md bg-[var(--accent-soft)] text-[var(--accent)] font-serif-editorial italic text-xs">
                    {currentItem.word.pos}
                  </span>
                )}
                <span className="text-xs text-[var(--ink-muted)] font-mono-num">
                  {currentItem.word.word.length} 个字母
                </span>
              </div>

              <h2 className="text-2xl sm:text-[26px] font-medium text-[var(--ink-primary)] leading-snug">
                {stripLeadingPos(currentItem.word.meaningZh, currentItem.word.pos)}
              </h2>

              {currentItem.word.meaningEn && (
                <p className="font-serif-editorial italic text-sm text-[var(--ink-secondary)]">
                  {currentItem.word.meaningEn}
                </p>
              )}

              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => void handlePlayCurrent()}
                  className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full border text-xs transition-colors ${
                    isPlaying
                      ? 'bg-[var(--accent-soft)] border-[var(--accent)]/40 text-[var(--accent)]'
                      : 'bg-[var(--bg-subtle)] border-[var(--border-hairline)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                  }`}
                >
                  <Volume2 className={`w-3.5 h-3.5 ${isPlaying ? 'animate-pulse' : ''}`} />
                  <span>听读音辅助拼写</span>
                </button>
              </div>
            </div>

            {/* Masked Context Sentence */}
            {currentItem.word.examples[0] && (
              <div className="mt-6 pl-4 pr-3 py-3 rounded-xl bg-[var(--bg-subtle)]/70 border-l-2 border-[var(--accent)]/45">
                <p className="font-serif-editorial text-[16px] leading-relaxed text-[var(--ink-primary)]">
                  {renderMaskedSentence(
                    currentItem.word.examples[0].en,
                    currentItem.word.word,
                    spellingState === 'passed' || spellingState === 'revealed'
                  )}
                </p>
                <div className="mt-1.5 flex items-center justify-between gap-2">
                  <p
                    style={{
                      filter:
                        showHintZh || spellingState === 'passed' || spellingState === 'revealed'
                          ? 'none'
                          : 'blur(4px)',
                    }}
                    className={`text-xs text-[var(--ink-secondary)] transition-opacity duration-150 ${
                      showHintZh || spellingState === 'passed' || spellingState === 'revealed'
                        ? 'opacity-100'
                        : 'opacity-50 select-none cursor-pointer'
                    }`}
                    onClick={() => setShowHintZh(true)}
                  >
                    {currentItem.word.examples[0].zh}
                  </p>
                  {!showHintZh && spellingState !== 'passed' && spellingState !== 'revealed' && (
                    <button
                      type="button"
                      onClick={() => setShowHintZh(true)}
                      className="text-[11px] text-[var(--ink-muted)] hover:text-[var(--ink-primary)] shrink-0"
                    >
                      看例句译文
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Interactive Letter Slots + Real Input */}
            <form onSubmit={handleSpellingSubmit} className="mt-7 space-y-4">
              <div
                onClick={() => inputRef.current?.focus()}
                className="flex flex-wrap items-center justify-center gap-1.5 sm:gap-2 py-2 cursor-text"
              >
                {Array.from(currentItem.word.word).map((targetChar, i) => {
                  const isSpaceOrHyphen = targetChar === ' ' || targetChar === '-';
                  const typedChar = typed[i] ?? '';
                  const isCaret = i === typed.length && spellingState === 'typing';

                  let slotClass =
                    'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-primary)]';

                  if (isSpaceOrHyphen) {
                    return (
                      <span
                        key={i}
                        className="w-4 text-center font-mono-num text-[var(--ink-muted)]"
                      >
                        {targetChar === '-' ? '-' : ''}
                      </span>
                    );
                  }

                  if (spellingState === 'passed') {
                    slotClass = 'border-[var(--sage)]/50 bg-[var(--sage-soft)] text-[var(--sage)]';
                  } else if (spellingState === 'revealed') {
                    slotClass = 'border-[var(--accent)]/40 bg-[var(--accent-soft)] text-[var(--accent)]';
                  } else if (spellingState === 'wrong') {
                    const match = typedChar.toLowerCase() === targetChar.toLowerCase();
                    slotClass = match
                      ? 'border-[var(--sage)]/45 bg-[var(--sage-soft)] text-[var(--sage)]'
                      : 'border-[var(--clay)]/55 bg-[var(--clay-soft)] text-[var(--clay)]';
                  } else if (isCaret) {
                    slotClass =
                      'border-[var(--accent)] bg-[var(--bg-surface)] ring-2 ring-[var(--accent-soft)]';
                  } else if (typedChar) {
                    slotClass =
                      'border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--ink-primary)]';
                  }

                  const isLongWord = currentItem.word.word.length >= 10;

                  return (
                    <div
                      key={i}
                      className={`${
                        isLongWord
                          ? 'w-7 h-9 sm:w-9 sm:h-11 text-base sm:text-lg'
                          : 'w-9 h-11 sm:w-10 sm:h-12 text-lg sm:text-xl'
                      } rounded-xl border flex items-center justify-center font-mono-num font-medium transition-all ${slotClass}`}
                    >
                      {typedChar || (isCaret ? <span className="w-0.5 h-5 bg-[var(--accent)] animate-pulse" /> : '')}
                    </div>
                  );
                })}
              </div>

              {/* Accessible text input directly below slots for comfortable mobile & desktop typing */}
              <div className="max-w-md mx-auto">
                <input
                  ref={inputRef}
                  type="text"
                  autoComplete="off"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  disabled={spellingState === 'passed' || spellingState === 'revealed'}
                  value={typed}
                  onChange={(e) => {
                    setTyped(e.target.value);
                    if (spellingState === 'wrong') setSpellingState('typing');
                  }}
                  placeholder="直接输入完整英文单词，按 Enter 核对…"
                  className="w-full px-4 py-2.5 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-hairline)] focus:border-[var(--accent)] focus:outline-none text-center font-mono-num text-base tracking-wide text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] disabled:opacity-70"
                />
              </div>

              {/* Feedback Banner */}
              {spellingState === 'wrong' && (
                <div className="max-w-md mx-auto px-3.5 py-2 rounded-xl bg-[var(--clay-soft)] text-[var(--clay)] text-xs text-center">
                  有字母拼写偏差，红色格子为差异位置，可修改重试或点提示字母
                </div>
              )}

              {(spellingState === 'passed' || spellingState === 'revealed') && (
                <div
                  className={`max-w-md mx-auto px-4 py-3 rounded-xl text-center space-y-1 ${
                    spellingState === 'passed'
                      ? 'bg-[var(--sage-soft)] text-[var(--sage)]'
                      : 'bg-[var(--accent-soft)] text-[var(--accent)]'
                  }`}
                >
                  <div className="flex items-center justify-center gap-1.5 text-sm font-medium">
                    {spellingState === 'passed' ? (
                      <>
                        <Check className="w-4 h-4" />
                        <span>{usedHint || attempts > 0 ? '拼写正确（已记为模糊强化）' : '一次拼对，记忆清晰'}</span>
                      </>
                    ) : (
                      <span>正确拼写已揭晓（已记为重来）</span>
                    )}
                  </div>
                  <div className="font-serif-editorial text-xl text-[var(--ink-primary)]">
                    {currentItem.word.word}{' '}
                    <span className="font-mono-num text-xs text-[var(--ink-secondary)]">
                      {accent === 'uk' ? currentItem.word.phoneticUk : currentItem.word.phoneticUs}
                    </span>
                  </div>
                </div>
              )}

              {/* Actions Row */}
              <div className="pt-2 flex items-center justify-center gap-2.5 flex-wrap">
                {spellingState !== 'passed' && spellingState !== 'revealed' ? (
                  <>
                    <button
                      type="button"
                      onClick={handleSpellingHint}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-[var(--bg-subtle)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-hairline)] text-xs text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] transition-colors"
                    >
                      <Lightbulb className="w-3.5 h-3.5 text-[var(--ochre)]" />
                      <span>
                        提示一字母<span className="hidden sm:inline"> (Tab)</span>
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={handleSpellingReveal}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-[var(--bg-subtle)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-hairline)] text-xs text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] transition-colors"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      查看答案
                    </button>

                    <button
                      type="submit"
                      className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-sm font-medium transition-colors"
                    >
                      <span>
                        核对拼写<span className="hidden sm:inline"> (Enter)</span>
                      </span>
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={handleAdvance}
                    className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-sm font-medium transition-colors"
                  >
                    <span>
                      下一题<span className="hidden sm:inline"> (Enter)</span>
                    </span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                )}
              </div>
            </form>
          </motion.div>
        </AnimatePresence>
      )}

      {/* LISTENING MODE */}
      {!isLoading && currentItem && mode === 'listening' && (
        <AnimatePresence mode="wait">
          <motion.div
            key={`listen-${currentItem.word.id}-${index}`}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ duration: 0.18 }}
            className="space-y-4"
          >
            {/* Audio Centerpiece Card */}
            <div className="paper-card rounded-2xl p-8 sm:p-10 text-center">
              <p className="text-xs font-mono-num uppercase tracking-[0.14em] text-[var(--ink-muted)] mb-5">
                LISTEN & SELECT · 听音辨义
              </p>

              <div className="relative inline-flex items-center justify-center">
                {isPlaying && (
                  <span className="absolute inset-0 rounded-full bg-[var(--accent)]/20 animate-ping" />
                )}
                <button
                  type="button"
                  onClick={() => void handlePlayCurrent()}
                  aria-label="播放单词发音"
                  className="relative w-20 h-20 rounded-full bg-[var(--accent-soft)] border border-[var(--accent)]/35 hover:border-[var(--accent)] text-[var(--accent)] flex items-center justify-center transition-all hover:scale-[1.03] active:scale-[0.97]"
                >
                  <Volume2 className={`w-8 h-8 ${isPlaying ? 'scale-110 transition-transform' : ''}`} />
                </button>
              </div>

              <div className="mt-4 text-xs text-[var(--ink-muted)]">
                <span className="sm:hidden">轻触图标重听发音，选择正确释义</span>
                <span className="hidden sm:inline">
                  点击图标或按{' '}
                  <kbd className="font-mono-num px-1.5 py-0.5 rounded bg-[var(--bg-subtle)] border border-[var(--border-hairline)]">
                    R
                  </kbd>{' '}
                  重听 · 按{' '}
                  <kbd className="font-mono-num px-1.5 py-0.5 rounded bg-[var(--bg-subtle)] border border-[var(--border-hairline)]">
                    1-4
                  </kbd>{' '}
                  快速作答
                </span>
              </div>

              {/* Revealed Word & Context after answering */}
              <AnimatePresence>
                {selectedChoiceId !== null && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    className="overflow-hidden"
                  >
                    <div className="mt-6 pt-6 border-t border-[var(--border-hairline)]">
                      <div className="font-serif-editorial text-3xl font-medium text-[var(--ink-primary)]">
                        {currentItem.word.word}
                      </div>
                      <div className="mt-1 font-mono-num text-xs text-[var(--ink-secondary)]">
                        {accent === 'uk' ? currentItem.word.phoneticUk : currentItem.word.phoneticUs}
                      </div>
                      {currentItem.word.examples[0] && (
                        <div className="mt-4 text-left pl-3.5 py-2.5 rounded-xl bg-[var(--bg-subtle)] border-l-2 border-[var(--accent)]/45">
                          <p className="font-serif-editorial text-[15px] text-[var(--ink-primary)]">
                            {renderHighlightedSentence(
                              currentItem.word.examples[0].en,
                              currentItem.word.word
                            )}
                          </p>
                          <p className="text-xs text-[var(--ink-secondary)] mt-1">
                            {currentItem.word.examples[0].zh}
                          </p>
                        </div>
                      )}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* 4 Editorial Option Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {listeningOptions.map((opt, idx) => {
                const answered = selectedChoiceId !== null;
                const isSelected = selectedChoiceId === opt.id;

                let cardStyle =
                  'paper-card hover:border-[var(--border-strong)] hover:bg-[var(--bg-surface-hover)]';
                if (answered) {
                  if (opt.isCorrect) {
                    cardStyle =
                      'bg-[var(--sage-soft)] border border-[var(--sage)]/50 text-[var(--ink-primary)]';
                  } else if (isSelected && !opt.isCorrect) {
                    cardStyle =
                      'bg-[var(--clay-soft)] border border-[var(--clay)]/50 text-[var(--ink-primary)]';
                  } else {
                    cardStyle =
                      'paper-card opacity-55';
                  }
                }

                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={answered}
                    onClick={() => handleChooseOption(opt)}
                    className={`rounded-xl px-4 py-4 text-left transition-all flex items-start gap-3 ${cardStyle}`}
                  >
                    <span className="shrink-0 w-6 h-6 rounded-lg bg-[var(--bg-subtle)] border border-[var(--border-hairline)] flex items-center justify-center font-mono-num text-xs text-[var(--ink-secondary)] mt-0.5">
                      {answered && opt.isCorrect ? (
                        <Check className="w-3.5 h-3.5 text-[var(--sage)]" />
                      ) : answered && isSelected && !opt.isCorrect ? (
                        <X className="w-3.5 h-3.5 text-[var(--clay)]" />
                      ) : (
                        idx + 1
                      )}
                    </span>
                    <div className="min-w-0 flex-1">
                      {opt.pos && (
                        <span className="font-serif-editorial italic text-xs text-[var(--ink-muted)] mr-1.5">
                          {opt.pos}
                        </span>
                      )}
                      <span className="text-[14.5px] leading-snug text-[var(--ink-primary)]">
                        {stripLeadingPos(opt.meaningZh, opt.pos)}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>

            {selectedChoiceId !== null && (
              <div className="flex justify-end pt-1">
                <button
                  type="button"
                  onClick={handleAdvance}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-sm font-medium transition-colors"
                >
                  <span>
                    下一题<span className="hidden sm:inline"> (Enter)</span>
                  </span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            )}
          </motion.div>
        </AnimatePresence>
      )}

      {/* COMPLETION SUMMARY */}
      {isFinished && (
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          className="paper-card rounded-2xl p-7 sm:p-10"
        >
          <div className="text-center">
            <div className="w-12 h-12 mx-auto rounded-2xl bg-[var(--sage-soft)] text-[var(--sage)] flex items-center justify-center mb-4">
              <CheckCircle2 className="w-6 h-6" />
            </div>
            <h2 className="font-serif-editorial text-3xl font-medium">
              本组{mode === 'spelling' ? '拼写' : '听音'}巩固完成
            </h2>
            <p className="mt-2 text-sm text-[var(--ink-secondary)]">
              共练习 <span className="font-mono-num text-[var(--ink-primary)]">{outcomes.length}</span> 词 · 一次正确率{' '}
              <span className="font-mono-num text-[var(--sage)] font-medium">{accuracyPct}%</span>
            </p>
          </div>

          {/* Recap List */}
          <div className="mt-7 border-t border-[var(--border-hairline)] pt-5">
            <div className="text-xs font-medium text-[var(--ink-muted)] mb-3">本组词条回顾</div>
            <div className="divide-y divide-[var(--border-hairline)] max-h-72 overflow-y-auto">
              {outcomes.map((o, idx) => (
                <div
                  key={`${o.word.id}-${idx}`}
                  className="py-2.5 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0 flex items-baseline gap-2.5">
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${
                        o.correct ? 'bg-[var(--sage)]' : 'bg-[var(--clay)]'
                      }`}
                    />
                    <span className="font-serif-editorial text-lg font-medium text-[var(--ink-primary)]">
                      {o.word.word}
                    </span>
                    <span className="text-xs text-[var(--ink-secondary)] truncate">
                      {o.word.meaningZh}
                    </span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => void playWordAudio(o.word.word, accent)}
                      className="p-1.5 rounded-lg text-[var(--ink-muted)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]"
                      aria-label="朗读"
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleToggleFavorite(o.word.id)}
                      className="p-1.5 rounded-lg text-[var(--ink-muted)] hover:text-[var(--ochre)] hover:bg-[var(--ochre-soft)]"
                      aria-label="收藏"
                    >
                      <Star className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="mt-7 flex items-center justify-center gap-3 flex-wrap">
            <button
              type="button"
              onClick={() => setSessionSeed((s) => s + 1)}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-sm font-medium transition-colors"
            >
              <RotateCcw className="w-4 h-4" />
              再来一组练习
            </button>
            <button
              type="button"
              onClick={() => handleChangeMode(mode === 'spelling' ? 'listening' : 'spelling')}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)] text-sm text-[var(--ink-primary)] transition-colors"
            >
              切换到{mode === 'spelling' ? '听音辨义' : '拼写模式'}
            </button>
          </div>
        </motion.div>
      )}
    </div>
  );
};
