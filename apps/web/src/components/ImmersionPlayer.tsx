import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Repeat1,
  Star,
  CheckCheck,
  Eye,
  EyeOff,
  Radio,
  RotateCcw,
  Volume2,
  ListMusic,
} from 'lucide-react';
import type { PracticeItem, StudyWordItem } from '@yesword/shared';
import { api } from '../lib/api';
import {
  playWordAudio,
  preloadWordAudio,
  speakExampleSentence,
  stopAllAudio,
} from '../lib/audio';
import { renderHighlightedSentence, stripLeadingPos } from '../lib/wordMatch';
import { toast } from '../store/useToastStore';

interface ImmersionPlayerProps {
  items: PracticeItem[];
  deckTitle: string;
  accent: 'us' | 'uk';
  onReload: () => void;
}

type RepeatCount = 1 | 2 | 3;
type PlaybackRate = 0.8 | 1.0 | 1.15;
type PauseSeconds = 1.5 | 3 | 5;
type PlayPhase = 'idle' | 'word' | 'sentence' | 'pause';

export const ImmersionPlayer: React.FC<ImmersionPlayerProps> = ({
  items,
  deckTitle,
  accent,
  onReload,
}) => {
  const queryClient = useQueryClient();

  const [trackIdx, setTrackIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [phase, setPhase] = useState<PlayPhase>('idle');
  const [currentRepeat, setCurrentRepeat] = useState(1);
  const [cycleTick, setCycleTick] = useState(0);

  // Player Preferences
  const [repeatCount, setRepeatCount] = useState<RepeatCount>(2);
  const [rate, setRate] = useState<PlaybackRate>(1.0);
  const [pauseSec, setPauseSec] = useState<PauseSeconds>(3);
  const [readExample, setReadExample] = useState(true);
  const [hideMeaningZh, setHideMeaningZh] = useState(false);
  const [blindMaskAll, setBlindMaskAll] = useState(false);
  const [peeked, setPeeked] = useState(false);
  const [loopSingle, setLoopSingle] = useState(false);
  const [showPlaylist, setShowPlaylist] = useState(false);

  // Optimistic status overrides for current session
  const [favMap, setFavMap] = useState<Record<string, boolean>>({});
  const [masterMap, setMasterMap] = useState<Record<string, boolean>>({});

  const runTokenRef = useRef(0);
  const timerRef = useRef<number | null>(null);

  // Reset playlist index cleanly when items change
  useEffect(() => {
    setTrackIdx(0);
    setPlaying(false);
    setPhase('idle');
    setPeeked(false);
    stopAllAudio();
  }, [items]);

  // Reset peek when track changes
  useEffect(() => {
    setPeeked(false);
  }, [trackIdx]);

  // Cleanup audio & timers reliably on unmount
  useEffect(() => {
    return () => {
      runTokenRef.current += 1;
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      stopAllAudio();
      if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
        try {
          navigator.mediaSession.playbackState = 'none';
          navigator.mediaSession.setActionHandler('play', null);
          navigator.mediaSession.setActionHandler('pause', null);
          navigator.mediaSession.setActionHandler('previoustrack', null);
          navigator.mediaSession.setActionHandler('nexttrack', null);
        } catch {
          // ignore
        }
      }
    };
  }, []);

  const currentWord: StudyWordItem | null = items[trackIdx]?.word ?? null;
  const nextWord: StudyWordItem | null =
    items.length > 1 ? items[(trackIdx + 1) % items.length]?.word ?? null : null;

  const isFav = currentWord
    ? favMap[currentWord.id] ?? currentWord.progress?.isFavorite ?? false
    : false;
  const isMastered = currentWord
    ? masterMap[currentWord.id] ?? currentWord.progress?.isMastered ?? false
    : false;

  const cancellableWait = useCallback((ms: number, token: number): Promise<boolean> => {
    return new Promise((resolve) => {
      if (runTokenRef.current !== token) {
        resolve(false);
        return;
      }
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        resolve(runTokenRef.current === token);
      }, ms);
    });
  }, []);

  const cancelRunningAudio = useCallback(() => {
    runTokenRef.current += 1;
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    stopAllAudio();
  }, []);

  const handlePrev = useCallback(() => {
    if (!items.length) return;
    cancelRunningAudio();
    setTrackIdx((prev) => (prev - 1 + items.length) % items.length);
  }, [items.length, cancelRunningAudio]);

  const handleNext = useCallback(() => {
    if (!items.length) return;
    cancelRunningAudio();
    setTrackIdx((prev) => (prev + 1) % items.length);
  }, [items.length, cancelRunningAudio]);

  const handleTogglePlay = useCallback(() => {
    if (!items.length) return;
    setPlaying((prev) => {
      if (prev) {
        cancelRunningAudio();
        setPhase('idle');
      }
      return !prev;
    });
  }, [items.length, cancelRunningAudio]);

  // Main Async Cancellable Playback Loop
  useEffect(() => {
    if (!playing || !currentWord) {
      setPhase('idle');
      return;
    }

    const token = ++runTokenRef.current;
    if (nextWord) {
      preloadWordAudio(nextWord.word, accent);
    }

    const run = async () => {
      // Repeat target word 1..3 times
      for (let r = 1; r <= repeatCount; r += 1) {
        if (runTokenRef.current !== token) return;
        setPhase('word');
        setCurrentRepeat(r);
        await playWordAudio(currentWord.word, accent, rate);
        if (runTokenRef.current !== token) return;

        if (r < repeatCount) {
          const ok = await cancellableWait(550, token);
          if (!ok) return;
        }
      }

      // Optional English example sentence narration
      const firstExample = currentWord.examples[0]?.en;
      if (readExample && firstExample) {
        const okBeforeSentence = await cancellableWait(450, token);
        if (!okBeforeSentence) return;
        setPhase('sentence');
        await speakExampleSentence(firstExample, accent, Math.min(1.2, Math.max(0.72, rate * 0.93)));
        if (runTokenRef.current !== token) return;
      }

      // Inter-word reflection pause
      setPhase('pause');
      const okAfterPause = await cancellableWait(pauseSec * 1000, token);
      if (!okAfterPause) return;

      // Advance or repeat single track
      if (loopSingle) {
        setCycleTick((t) => t + 1);
      } else {
        setTrackIdx((prev) => {
          const next = (prev + 1) % items.length;
          if (next === 0 && items.length > 1) {
            toast.info('本组词单已播完，继续从头磨耳朵');
          }
          return next;
        });
      }
    };

    void run();

    return () => {
      runTokenRef.current += 1;
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      stopAllAudio();
    };
  }, [
    playing,
    trackIdx,
    cycleTick,
    currentWord,
    nextWord,
    accent,
    repeatCount,
    rate,
    pauseSec,
    readExample,
    loopSingle,
    items.length,
    cancellableWait,
  ]);

  // Navigator Media Session API integration (lock-screen / headphone controls)
  useEffect(() => {
    if (!currentWord || typeof navigator === 'undefined' || !('mediaSession' in navigator)) {
      return;
    }
    try {
      const cleanZh = stripLeadingPos(currentWord.meaningZh, currentWord.pos);
      navigator.mediaSession.metadata = new MediaMetadata({
        title: currentWord.word,
        artist: `${currentWord.pos ? `${currentWord.pos} ` : ''}${cleanZh}`,
        album: `YESword 磨耳朵 · ${deckTitle}`,
      });
      navigator.mediaSession.playbackState = playing ? 'playing' : 'paused';
      navigator.mediaSession.setActionHandler('play', () => setPlaying(true));
      navigator.mediaSession.setActionHandler('pause', () => {
        cancelRunningAudio();
        setPlaying(false);
        setPhase('idle');
      });
      navigator.mediaSession.setActionHandler('previoustrack', handlePrev);
      navigator.mediaSession.setActionHandler('nexttrack', handleNext);
    } catch {
      // ignore unsupported MediaSession properties
    }
  }, [currentWord, deckTitle, playing, cancelRunningAudio, handlePrev, handleNext]);

  const handleToggleFav = useCallback(async () => {
    if (!currentWord) return;
    const nextFav = !isFav;
    setFavMap((prev) => ({ ...prev, [currentWord.id]: nextFav }));
    try {
      const res = await api.toggleFavorite(currentWord.id);
      setFavMap((prev) => ({ ...prev, [currentWord.id]: res.isFavorite }));
      toast.info(res.isFavorite ? '已收藏到生词本' : '已取消收藏');
      void queryClient.invalidateQueries({ queryKey: ['favorites'] });
    } catch {
      setFavMap((prev) => ({ ...prev, [currentWord.id]: !nextFav }));
      toast.error('收藏操作失败');
    }
  }, [currentWord, isFav, queryClient]);

  const handleToggleMaster = useCallback(async () => {
    if (!currentWord) return;
    const nextMaster = !isMastered;
    setMasterMap((prev) => ({ ...prev, [currentWord.id]: nextMaster }));
    try {
      await api.masterWord(currentWord.id, nextMaster);
      toast.success(
        nextMaster
          ? `已标熟「${currentWord.word}」，90 天内不再打扰`
          : `已将「${currentWord.word}」重新加入学习`
      );
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: ['decks'] }),
        queryClient.invalidateQueries({ queryKey: ['stats-overview'] }),
        queryClient.invalidateQueries({ queryKey: ['study-session'] }),
      ]);
      if (nextMaster && playing && items.length > 1) {
        handleNext();
      }
    } catch {
      setMasterMap((prev) => ({ ...prev, [currentWord.id]: !nextMaster }));
      toast.error('标熟同步失败');
    }
  }, [currentWord, isMastered, queryClient, playing, items.length, handleNext]);

  // Keyboard shortcuts for Immersion Player
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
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

      if (e.code === 'Space') {
        e.preventDefault();
        handleTogglePlay();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handlePrev();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        handleNext();
      } else if (e.key === 's' || e.key === 'S') {
        e.preventDefault();
        void handleToggleFav();
      } else if (e.key === 'k' || e.key === 'K') {
        e.preventDefault();
        void handleToggleMaster();
      } else if (e.key === 'b' || e.key === 'B') {
        e.preventDefault();
        setBlindMaskAll((v) => !v);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleTogglePlay, handlePrev, handleNext, handleToggleFav, handleToggleMaster]);

  if (!currentWord) return null;

  const phonetic =
    accent === 'uk'
      ? currentWord.phoneticUk || currentWord.phoneticUs
      : currentWord.phoneticUs || currentWord.phoneticUk;

  const maskWord = blindMaskAll && !peeked;
  const maskZh = (blindMaskAll || hideMeaningZh) && !peeked;

  const phaseLabel =
    !playing
      ? '已暂停 · 按 Space 开始随身听连播'
      : phase === 'word'
        ? `朗读单词 · 第 ${currentRepeat}/${repeatCount} 遍`
        : phase === 'sentence'
          ? '朗读真实语境例句'
          : `静默回味 · ${pauseSec}s 后切换下一词`;

  return (
    <div className="space-y-4">
      {/* Main Serene Editorial Audio Player Card */}
      <div className="paper-card rounded-2xl p-6 sm:p-8 lg:p-10">
        {/* Top Bar: Track telemetry + Blind Mode Toggle */}
        <div className="flex items-center justify-between gap-3 flex-wrap mb-6">
          <div className="flex items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium ${
                playing
                  ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                  : 'bg-[var(--bg-subtle)] text-[var(--ink-secondary)]'
              }`}
            >
              <Radio className={`w-3.5 h-3.5 ${playing ? 'animate-pulse' : ''}`} />
              <span>{phaseLabel}</span>
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setBlindMaskAll((v) => !v)}
              title="盲听遮词 (B)"
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs transition-colors ${
                blindMaskAll
                  ? 'bg-[var(--accent-soft)] border-[var(--accent)]/40 text-[var(--accent)] font-medium'
                  : 'bg-[var(--bg-subtle)] border-[var(--border-hairline)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
              }`}
            >
              {blindMaskAll ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              <span>盲听遮词</span>
            </button>

            <span className="font-mono-num text-xs text-[var(--ink-muted)] px-2">
              {trackIdx + 1} / {items.length}
            </span>
          </div>
        </div>

        {/* Quiet Vinyl / Acoustic Wave Centerpiece + Editorial Word */}
        <div
          onClick={() => {
            if (maskWord || maskZh) setPeeked((v) => !v);
          }}
          className={`text-center py-3 sm:py-5 rounded-2xl transition-colors ${
            maskWord || maskZh ? 'cursor-pointer hover:bg-[var(--bg-subtle)]/40' : ''
          }`}
        >
          {/* Acoustic Minimalist Waveform Bars */}
          <div
            className="flex items-end justify-center gap-1.5 h-7 mb-5"
            aria-hidden="true"
          >
            {[0.45, 0.85, 0.65, 1, 0.7, 0.9, 0.5].map((heightRatio, i) => (
              <motion.span
                key={i}
                className={`w-[3px] rounded-full ${
                  playing && phase !== 'pause'
                    ? 'bg-[var(--accent)]'
                    : 'bg-[var(--border-strong)]'
                }`}
                animate={
                  playing && phase !== 'pause'
                    ? {
                        height: [
                          `${Math.round(heightRatio * 10)}px`,
                          `${Math.round(heightRatio * 26)}px`,
                          `${Math.round(heightRatio * 12)}px`,
                        ],
                      }
                    : { height: '6px' }
                }
                transition={
                  playing && phase !== 'pause'
                    ? {
                        duration: 0.75 + (i % 3) * 0.16,
                        repeat: Infinity,
                        ease: 'easeInOut',
                        delay: i * 0.08,
                      }
                    : { duration: 0.2 }
                }
              />
            ))}
          </div>

          <AnimatePresence mode="wait">
            <motion.div
              key={currentWord.id}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2 }}
              className="space-y-3"
            >
              <h2
                style={{ filter: maskWord ? 'blur(10px)' : 'none' }}
                className={`font-serif-editorial text-4xl sm:text-5xl font-medium tracking-[-0.025em] text-[var(--ink-primary)] transition-opacity duration-200 ${
                  maskWord ? 'opacity-35 select-none' : 'opacity-100'
                }`}
              >
                {currentWord.word}
              </h2>

              <div
                style={{ filter: maskWord ? 'blur(6px)' : 'none' }}
                className={`flex items-center justify-center gap-2 text-xs text-[var(--ink-secondary)] transition-opacity ${
                  maskWord ? 'opacity-35 select-none' : 'opacity-100'
                }`}
              >
                {phonetic && <span className="font-mono-num">{phonetic}</span>}
                {currentWord.pos && (
                  <span className="font-serif-editorial italic text-[var(--ink-muted)]">
                    {currentWord.pos}
                  </span>
                )}
              </div>

              <p
                style={{ filter: maskZh ? 'blur(7px)' : 'none' }}
                className={`text-lg sm:text-xl text-[var(--ink-primary)] font-medium pt-1 transition-opacity duration-200 ${
                  maskZh ? 'opacity-40 select-none' : 'opacity-100'
                }`}
              >
                {stripLeadingPos(currentWord.meaningZh, currentWord.pos)}
              </p>

              {(maskWord || maskZh) && (
                <p className="text-[11px] text-[var(--ink-muted)] pt-0.5">
                  轻触词卡即可临时透视原文与释义
                </p>
              )}

              {/* Context Example */}
              {currentWord.examples[0] && (
                <div className="mt-5 max-w-xl mx-auto text-left pl-4 pr-3 py-3 rounded-xl bg-[var(--bg-subtle)]/70 border-l-2 border-[var(--accent)]/45">
                  <p
                    style={{ filter: maskWord ? 'blur(6px)' : 'none' }}
                    className={`font-serif-editorial text-[15.5px] leading-relaxed text-[var(--ink-primary)] transition-opacity ${
                      maskWord ? 'opacity-40 select-none' : 'opacity-100'
                    }`}
                  >
                    {renderHighlightedSentence(currentWord.examples[0].en, currentWord.word)}
                  </p>
                  <p
                    style={{ filter: maskZh ? 'blur(5px)' : 'none' }}
                    className={`mt-1 text-xs text-[var(--ink-secondary)] transition-opacity ${
                      maskZh ? 'opacity-40 select-none' : 'opacity-100'
                    }`}
                  >
                    {currentWord.examples[0].zh}
                  </p>
                </div>
              )}
            </motion.div>
          </AnimatePresence>
        </div>

        {/* Transport Controls Row */}
        <div className="mt-7 pt-6 border-t border-[var(--border-hairline)] flex items-center justify-between gap-3 flex-wrap">
          {/* Left Quick Actions: Loop Single */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setLoopSingle((v) => !v)}
              title={loopSingle ? '取消单曲循环' : '单曲循环当前词'}
              aria-label="单曲循环"
              className={`p-2.5 rounded-xl border transition-colors ${
                loopSingle
                  ? 'bg-[var(--accent-soft)] border-[var(--accent)]/40 text-[var(--accent)]'
                  : 'border-[var(--border-hairline)] text-[var(--ink-muted)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]'
              }`}
            >
              <Repeat1 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setShowPlaylist((v) => !v)}
              title="查看当前词单"
              aria-label="当前词单"
              className={`p-2.5 rounded-xl border transition-colors ${
                showPlaylist
                  ? 'bg-[var(--bg-subtle)] border-[var(--border-strong)] text-[var(--ink-primary)]'
                  : 'border-[var(--border-hairline)] text-[var(--ink-muted)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]'
              }`}
            >
              <ListMusic className="w-4 h-4" />
            </button>
          </div>

          {/* Center Primary Transport: Prev / Play-Pause / Next */}
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={handlePrev}
              aria-label="上一词"
              title="上一词 (←)"
              className="p-3 rounded-full bg-[var(--bg-subtle)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-hairline)] text-[var(--ink-primary)] transition-colors"
            >
              <SkipBack className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={handleTogglePlay}
              aria-label={playing ? '暂停连播' : '开始随身听连播'}
              title={playing ? '暂停 (Space)' : '开始连播 (Space)'}
              className="w-14 h-14 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white shadow-sm flex items-center justify-center transition-all active:scale-95"
            >
              {playing ? (
                <Pause className="w-6 h-6" />
              ) : (
                <Play className="w-6 h-6 translate-x-[1px]" />
              )}
            </button>

            <button
              type="button"
              onClick={handleNext}
              aria-label="下一词"
              title="下一词 (→)"
              className="p-3 rounded-full bg-[var(--bg-subtle)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-hairline)] text-[var(--ink-primary)] transition-colors"
            >
              <SkipForward className="w-4 h-4" />
            </button>
          </div>

          {/* Right Quick Actions: Favorite + Master */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void handleToggleFav()}
              title={isFav ? '已收藏 (S)' : '收藏生词 (S)'}
              aria-label="收藏"
              className={`p-2.5 rounded-xl border transition-colors ${
                isFav
                  ? 'bg-[var(--ochre-soft)] border-[var(--ochre)]/35 text-[var(--ochre)]'
                  : 'border-[var(--border-hairline)] text-[var(--ink-muted)] hover:text-[var(--ochre)] hover:bg-[var(--bg-subtle)]'
              }`}
            >
              <Star className={`w-4 h-4 ${isFav ? 'fill-current' : ''}`} />
            </button>

            <button
              type="button"
              onClick={() => void handleToggleMaster()}
              title={isMastered ? '已标熟，点击恢复学习 (K)' : '一键标熟 (K)'}
              aria-label="标熟"
              className={`p-2.5 rounded-xl border transition-colors ${
                isMastered
                  ? 'bg-[var(--sage-soft)] border-[var(--sage)]/40 text-[var(--sage)]'
                  : 'border-[var(--border-hairline)] text-[var(--ink-muted)] hover:text-[var(--sage)] hover:bg-[var(--sage-soft)] hover:border-[var(--sage)]/35'
              }`}
            >
              <CheckCheck className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Subtle Tuning Strip Underneath */}
      <div className="paper-card rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
          {/* Repeat count */}
          <div className="space-y-1.5">
            <div className="text-[11px] text-[var(--ink-muted)]">单词复读次数</div>
            <div className="grid grid-cols-3 p-0.5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)]">
              {([1, 2, 3] as const).map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setRepeatCount(n)}
                  className={`py-1.5 rounded-lg font-mono-num text-xs transition-colors ${
                    repeatCount === n
                      ? 'bg-[var(--bg-surface)] text-[var(--ink-primary)] font-medium shadow-xs'
                      : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                  }`}
                >
                  {n}遍
                </button>
              ))}
            </div>
          </div>

          {/* Playback Rate */}
          <div className="space-y-1.5">
            <div className="text-[11px] text-[var(--ink-muted)]">朗读语速</div>
            <div className="grid grid-cols-3 p-0.5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)]">
              {([0.8, 1.0, 1.15] as const).map((spd) => (
                <button
                  key={spd}
                  type="button"
                  onClick={() => setRate(spd)}
                  className={`py-1.5 rounded-lg font-mono-num text-xs transition-colors ${
                    rate === spd
                      ? 'bg-[var(--bg-surface)] text-[var(--ink-primary)] font-medium shadow-xs'
                      : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                  }`}
                >
                  {spd}x
                </button>
              ))}
            </div>
          </div>

          {/* Inter-word Pause */}
          <div className="space-y-1.5">
            <div className="text-[11px] text-[var(--ink-muted)]">词间停顿</div>
            <div className="grid grid-cols-3 p-0.5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)]">
              {([1.5, 3, 5] as const).map((sec) => (
                <button
                  key={sec}
                  type="button"
                  onClick={() => setPauseSec(sec)}
                  className={`py-1.5 rounded-lg font-mono-num text-xs transition-colors ${
                    pauseSec === sec
                      ? 'bg-[var(--bg-surface)] text-[var(--ink-primary)] font-medium shadow-xs'
                      : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                  }`}
                >
                  {sec}s
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Toggle Pills + Refresh Playlist */}
        <div className="pt-3 border-t border-[var(--border-hairline)] flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => setReadExample((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs border transition-colors ${
                readExample
                  ? 'bg-[var(--accent-soft)] border-[var(--accent)]/35 text-[var(--accent)] font-medium'
                  : 'bg-[var(--bg-canvas)] border-[var(--border-hairline)] text-[var(--ink-secondary)]'
              }`}
            >
              <Volume2 className="w-3.5 h-3.5" />
              连读英文例句
            </button>

            <button
              type="button"
              onClick={() => setHideMeaningZh((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs border transition-colors ${
                hideMeaningZh
                  ? 'bg-[var(--accent-soft)] border-[var(--accent)]/35 text-[var(--accent)] font-medium'
                  : 'bg-[var(--bg-canvas)] border-[var(--border-hairline)] text-[var(--ink-secondary)]'
              }`}
            >
              <EyeOff className="w-3.5 h-3.5" />
              隐藏中文盲听
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              cancelRunningAudio();
              setPlaying(false);
              onReload();
            }}
            className="inline-flex items-center gap-1.5 text-xs text-[var(--ink-secondary)] hover:text-[var(--accent)] transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            换一组词单
          </button>
        </div>
      </div>

      {/* Expandable Playlist Queue */}
      <AnimatePresence>
        {showPlaylist && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className="overflow-hidden"
          >
            <div className="paper-card rounded-2xl p-4 sm:p-5">
              <div className="flex items-center justify-between text-xs text-[var(--ink-muted)] mb-2.5">
                <span>本轮磨耳朵词单（共 {items.length} 词）</span>
                <span>点击跳转播放</span>
              </div>
              <div className="divide-y divide-[var(--border-hairline)] max-h-64 overflow-y-auto">
                {items.map((item, idx) => {
                  const active = idx === trackIdx;
                  return (
                    <button
                      key={`${item.word.id}-${idx}`}
                      type="button"
                      onClick={() => {
                        cancelRunningAudio();
                        setTrackIdx(idx);
                        setPlaying(true);
                      }}
                      className={`w-full py-2.5 px-2.5 rounded-lg flex items-center justify-between gap-3 text-left transition-colors ${
                        active
                          ? 'bg-[var(--accent-soft)]/70 text-[var(--accent)]'
                          : 'hover:bg-[var(--bg-subtle)]'
                      }`}
                    >
                      <div className="flex items-baseline gap-2.5 min-w-0">
                        <span className="font-mono-num text-[11px] text-[var(--ink-muted)] w-5 shrink-0">
                          {String(idx + 1).padStart(2, '0')}
                        </span>
                        <span className="font-serif-editorial text-base font-medium text-[var(--ink-primary)]">
                          {item.word.word}
                        </span>
                        <span className="text-xs text-[var(--ink-secondary)] truncate">
                          {stripLeadingPos(item.word.meaningZh, item.word.pos)}
                        </span>
                      </div>
                      {active && playing && (
                        <Radio className="w-3.5 h-3.5 text-[var(--accent)] animate-pulse shrink-0" />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
