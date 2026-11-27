import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { X, Volume2, Star, Sparkles, BookMarked, Clock, Activity } from 'lucide-react';
import type { StudyWordItem } from '@yesword/shared';
import { playWordAudio, speakExampleSentence } from '../lib/audio';
import { renderHighlightedSentence, stripLeadingPos } from '../lib/wordMatch';

interface WordDetailModalProps {
  word: StudyWordItem | null;
  accent: 'us' | 'uk';
  onClose: () => void;
  onToggleFavorite: (wordId: string) => void;
}

function formatDueRelative(dueAt: string): string {
  const diffMs = new Date(dueAt).getTime() - Date.now();
  if (diffMs <= 0) return '现在待复习';
  const mins = Math.round(diffMs / 60000);
  if (mins < 60) return `${mins} 分钟后`;
  const hours = Math.round(diffMs / 3600000);
  if (hours < 24) return `${hours} 小时后`;
  const days = Math.round(diffMs / 86400000);
  return `${days} 天后`;
}

export const WordDetailModal: React.FC<WordDetailModalProps> = ({
  word,
  accent,
  onClose,
  onToggleFavorite,
}) => {
  const [playingAccent, setPlayingAccent] = useState<'us' | 'uk' | null>(null);
  const [playingSentenceIdx, setPlayingSentenceIdx] = useState<number | null>(null);

  useEffect(() => {
    if (!word) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [word, onClose]);

  const handlePlay = async (targetAccent: 'us' | 'uk') => {
    if (!word) return;
    setPlayingAccent(targetAccent);
    try {
      await playWordAudio(word.word, targetAccent);
    } finally {
      setPlayingAccent(null);
    }
  };

  const handlePlaySentence = async (text: string, idx: number) => {
    setPlayingSentenceIdx(idx);
    try {
      await speakExampleSentence(text, accent);
    } finally {
      setPlayingSentenceIdx((curr) => (curr === idx ? null : curr));
    }
  };

  return (
    <AnimatePresence>
      {word && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`词条详情 ${word.word}`}
        >
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={onClose}
            className="fixed inset-0 bg-[#1F1E1D]/35 dark:bg-black/60 backdrop-blur-[2px]"
          />

          {/* Modal Paper Sheet */}
          <motion.div
            initial={{ opacity: 0, y: 24, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 18, scale: 0.98 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            className="relative z-10 w-full sm:max-w-2xl max-h-[88dvh] overflow-y-auto paper-card-elevated rounded-t-2xl sm:rounded-2xl p-6 sm:p-8"
          >
            {/* Header */}
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="flex items-center gap-2 flex-wrap mb-1.5">
                  {word.tags.map((tag) => (
                    <span
                      key={tag}
                      className="px-2 py-0.5 rounded-full text-[11px] text-[var(--ink-muted)] bg-[var(--bg-subtle)] border border-[var(--border-hairline)]"
                    >
                      {tag}
                    </span>
                  ))}
                  {word.progress?.isMastered && (
                    <span className="px-2 py-0.5 rounded-full text-[11px] bg-[var(--sage-soft)] text-[var(--sage)] font-medium">
                      已掌握
                    </span>
                  )}
                </div>

                <h2 className="font-serif-editorial text-3xl sm:text-4xl font-medium tracking-[-0.02em] text-[var(--ink-primary)]">
                  {word.word}
                </h2>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => onToggleFavorite(word.id)}
                  className={`p-2 rounded-xl border transition-colors ${
                    word.progress?.isFavorite
                      ? 'bg-[var(--ochre-soft)] border-[var(--ochre)]/30 text-[var(--ochre)]'
                      : 'border-[var(--border-hairline)] text-[var(--ink-muted)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]'
                  }`}
                  aria-label="收藏"
                >
                  <Star
                    className={`w-4 h-4 ${word.progress?.isFavorite ? 'fill-current' : ''}`}
                  />
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="p-2 rounded-xl border border-[var(--border-hairline)] text-[var(--ink-muted)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)] transition-colors"
                  aria-label="关闭"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Dual US / UK Audio Pills */}
            <div className="mt-4 flex items-center flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void handlePlay('us')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs border transition-colors ${
                  playingAccent === 'us'
                    ? 'bg-[var(--accent-soft)] border-[var(--accent)]/40 text-[var(--accent)]'
                    : 'bg-[var(--bg-subtle)] border-[var(--border-hairline)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                }`}
              >
                <Volume2 className="w-3.5 h-3.5" />
                <span className="font-medium">美</span>
                <span className="font-mono-num">{word.phoneticUs || '—'}</span>
              </button>

              <button
                type="button"
                onClick={() => void handlePlay('uk')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs border transition-colors ${
                  playingAccent === 'uk'
                    ? 'bg-[var(--accent-soft)] border-[var(--accent)]/40 text-[var(--accent)]'
                    : 'bg-[var(--bg-subtle)] border-[var(--border-hairline)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                }`}
              >
                <Volume2 className="w-3.5 h-3.5" />
                <span className="font-medium">英</span>
                <span className="font-mono-num">{word.phoneticUk || '—'}</span>
              </button>
            </div>

            {/* Meanings */}
            <div className="mt-6 pt-5 border-t border-[var(--border-hairline)] space-y-2">
              <div className="flex items-baseline gap-2.5 flex-wrap">
                {word.pos && (
                  <span className="px-2 py-0.5 rounded-md text-xs font-serif-editorial italic bg-[var(--accent-soft)] text-[var(--accent)]">
                    {word.pos}
                  </span>
                )}
                <p className="text-lg font-medium text-[var(--ink-primary)]">
                  {stripLeadingPos(word.meaningZh, word.pos)}
                </p>
              </div>
              {word.meaningEn && (
                <p className="font-serif-editorial italic text-[15px] text-[var(--ink-secondary)] leading-relaxed">
                  {word.meaningEn}
                </p>
              )}
            </div>

            {/* FSRS Memory Telemetry */}
            {word.progress && word.progress.reps > 0 && (
              <div className="mt-5 grid grid-cols-3 gap-2.5">
                <div className="rounded-xl bg-[var(--bg-subtle)] px-3.5 py-2.5 border border-[var(--border-hairline)]">
                  <div className="flex items-center gap-1 text-[11px] text-[var(--ink-muted)]">
                    <Activity className="w-3 h-3" /> 记忆稳定度
                  </div>
                  <div className="mt-1 font-mono-num text-sm font-medium text-[var(--ink-primary)]">
                    {word.progress.stability.toFixed(1)} 天
                  </div>
                </div>
                <div className="rounded-xl bg-[var(--bg-subtle)] px-3.5 py-2.5 border border-[var(--border-hairline)]">
                  <div className="text-[11px] text-[var(--ink-muted)]">累计复习 / 遗忘</div>
                  <div className="mt-1 font-mono-num text-sm font-medium text-[var(--ink-primary)]">
                    {word.progress.reps} / {word.progress.lapses}
                  </div>
                </div>
                <div className="rounded-xl bg-[var(--bg-subtle)] px-3.5 py-2.5 border border-[var(--border-hairline)]">
                  <div className="flex items-center gap-1 text-[11px] text-[var(--ink-muted)]">
                    <Clock className="w-3 h-3" /> 下次复习
                  </div>
                  <div className="mt-1 font-mono-num text-sm font-medium text-[var(--ink-primary)]">
                    {formatDueRelative(word.progress.dueAt)}
                  </div>
                </div>
              </div>
            )}

            {/* Examples */}
            {word.examples.length > 0 && (
              <div className="mt-6 space-y-3">
                <div className="text-[11px] font-medium uppercase tracking-[0.12em] text-[var(--ink-muted)]">
                  双语语境例句
                </div>
                {word.examples.map((ex, idx) => (
                  <div
                    key={idx}
                    className="pl-4 pr-3 py-3 rounded-xl bg-[var(--bg-subtle)]/70 border-l-2 border-[var(--accent)]/45"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="font-serif-editorial text-[16px] leading-relaxed text-[var(--ink-primary)]">
                        {renderHighlightedSentence(ex.en, word.word)}
                      </p>
                      <button
                        type="button"
                        onClick={() => void handlePlaySentence(ex.en, idx)}
                        className={`p-1.5 rounded-lg shrink-0 transition-colors ${
                          playingSentenceIdx === idx
                            ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                            : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                        }`}
                        aria-label="朗读例句"
                      >
                        <Volume2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="mt-1 flex items-baseline justify-between gap-2 flex-wrap">
                      <p className="text-[13px] text-[var(--ink-secondary)]">{ex.zh}</p>
                      {ex.source && (
                        <span className="text-[11px] font-mono-num text-[var(--ink-muted)]">
                          — {ex.source}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Etymology */}
            {word.etymology && (
              <div className="mt-6 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] p-4">
                <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-[0.12em] text-[var(--accent)] mb-1.5">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>词根词缀与语源</span>
                </div>
                <p className="text-[13.5px] leading-[1.7] text-[var(--ink-primary)]">
                  {word.etymology}
                </p>
              </div>
            )}

            {/* Derivatives & Synonyms */}
            {word.derivatives.length > 0 && (
              <div className="mt-6 space-y-2">
                <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-[0.12em] text-[var(--ink-muted)]">
                  <BookMarked className="w-3.5 h-3.5" />
                  <span>派生词</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {word.derivatives.map((der, idx) => (
                    <span
                      key={idx}
                      className="inline-flex items-baseline gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-hairline)] text-xs"
                    >
                      <span className="font-serif-editorial text-[14px] font-medium text-[var(--ink-primary)]">
                        {der.word}
                      </span>
                      <span className="font-serif-editorial italic text-[var(--ink-muted)]">
                        {der.pos}
                      </span>
                      <span className="text-[var(--ink-secondary)]">{der.meaning}</span>
                    </span>
                  ))}
                </div>
              </div>
            )}

            {word.synonyms.length > 0 && (
              <div className="mt-6 space-y-2">
                <div className="text-[11px] font-medium uppercase tracking-[0.12em] text-[var(--ink-muted)]">
                  近义词辨析
                </div>
                <div className="rounded-xl border border-[var(--border-hairline)] divide-y divide-[var(--border-hairline)] bg-[var(--bg-canvas)]/60">
                  {word.synonyms.map((syn, idx) => (
                    <div key={idx} className="px-3.5 py-2.5 flex items-baseline gap-2.5">
                      <span className="font-serif-editorial text-[15px] font-medium text-[var(--ink-primary)] shrink-0">
                        {syn.word}
                      </span>
                      <span className="text-xs text-[var(--ink-secondary)] leading-relaxed">
                        {syn.diff}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
