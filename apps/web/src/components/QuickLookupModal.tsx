import React, { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'framer-motion';
import { Search, Volume2, Star, X, CornerDownLeft, Sparkles, Loader2 } from 'lucide-react';
import type { StudyWordItem } from '@yesword/shared';
import { api } from '../lib/api';
import { playWordAudio } from '../lib/audio';
import { stripLeadingPos } from '../lib/wordMatch';
import { useAuthStore } from '../store/useAuthStore';
import { toast } from '../store/useToastStore';
import { WordDetailModal } from './WordDetailModal';

interface QuickLookupModalProps {
  open: boolean;
  onClose: () => void;
}

const SUGGESTED_WORDS = ['ephemeral', 'sensible', 'resilient', 'paradigm', 'pragmatic', 'ubiquitous'];

export const QuickLookupModal: React.FC<QuickLookupModalProps> = ({ open, onClose }) => {
  const queryClient = useQueryClient();
  const accent = useAuthStore((s) => s.user?.settings?.accent ?? 'us');

  const [query, setQuery] = useState('');
  const [results, setResults] = useState<StudyWordItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchedQuery, setSearchedQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [detailWord, setDetailWord] = useState<StudyWordItem | null>(null);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  // Focus input on open
  useEffect(() => {
    if (open) {
      window.setTimeout(() => inputRef.current?.focus(), 30);
    } else {
      setDetailWord(null);
      setActiveIndex(0);
    }
  }, [open]);

  // Debounced cross-deck search
  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    if (!trimmed) {
      setResults([]);
      setSearchedQuery('');
      setLoading(false);
      setActiveIndex(0);
      return;
    }

    let cancelled = false;
    setLoading(true);
    const timer = window.setTimeout(() => {
      api
        .searchWords(trimmed, 20)
        .then((res) => {
          if (cancelled) return;
          setResults(res.words);
          setSearchedQuery(trimmed);
          setActiveIndex(0);
        })
        .catch(() => {
          if (!cancelled) {
            setResults([]);
            setSearchedQuery(trimmed);
          }
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }, 180);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, query]);

  // Scroll highlighted row into view
  useEffect(() => {
    if (!listRef.current) return;
    const el = listRef.current.querySelector<HTMLElement>(`[data-lookup-idx="${activeIndex}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex]);

  // Keyboard navigation when palette is open and detail modal is NOT open
  useEffect(() => {
    if (!open || detailWord) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((prev) => (results.length > 0 ? (prev + 1) % results.length : 0));
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((prev) =>
          results.length > 0 ? (prev - 1 + results.length) % results.length : 0
        );
        return;
      }
      if (e.key === 'Enter' && results[activeIndex]) {
        e.preventDefault();
        setDetailWord(results[activeIndex]);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, detailWord, results, activeIndex, onClose]);

  const handleToggleFavorite = async (wordId: string) => {
    try {
      const res = await api.toggleFavorite(wordId);
      const applyFav = (w: StudyWordItem): StudyWordItem => {
        if (w.id !== wordId) return w;
        return {
          ...w,
          progress: w.progress
            ? { ...w.progress, isFavorite: res.isFavorite }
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
                isFavorite: res.isFavorite,
                isMastered: false,
                note: '',
              },
        };
      };
      setResults((prev) => prev.map(applyFav));
      setDetailWord((curr) => (curr ? applyFav(curr) : null));
      toast.info(res.isFavorite ? '已收藏到生词本' : '已取消收藏');
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: ['favorites'] }),
        queryClient.invalidateQueries({ queryKey: ['deck-words'] }),
      ]);
    } catch {
      toast.error('收藏操作失败');
    }
  };

  const handleWordUpdated = (updated: StudyWordItem) => {
    setResults((prev) => prev.map((w) => (w.id === updated.id ? updated : w)));
    setDetailWord((curr) => (curr && curr.id === updated.id ? updated : curr));
  };

  return (
    <>
      <AnimatePresence>
        {open && (
          <div
            className="fixed inset-0 z-50 flex items-start justify-center px-4 pt-[8vh] sm:pt-[11vh]"
            role="dialog"
            aria-modal="true"
            aria-label="全局快速查词"
          >
            {/* Calm Backdrop */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.15 }}
              onClick={onClose}
              className="fixed inset-0 bg-[#1F1E1D]/35 dark:bg-black/60 backdrop-blur-[2px]"
            />

            {/* Floating Editorial Command Palette */}
            <motion.div
              initial={{ opacity: 0, y: -12, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -8, scale: 0.98 }}
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
              className="relative z-10 w-full max-w-xl paper-card-elevated rounded-2xl overflow-hidden flex flex-col max-h-[76dvh]"
            >
              {/* Search Input Header */}
              <div className="flex items-center gap-3 px-4 sm:px-5 py-3.5 border-b border-[var(--border-hairline)]">
                {loading ? (
                  <Loader2 className="w-4 h-4 text-[var(--accent)] animate-spin shrink-0" />
                ) : (
                  <Search className="w-4 h-4 text-[var(--ink-muted)] shrink-0" />
                )}
                <input
                  ref={inputRef}
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="全库即时查词（英文或中文释义，覆盖全部词书）…"
                  className="flex-1 bg-transparent text-[15px] text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:outline-none min-w-0"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => {
                      setQuery('');
                      inputRef.current?.focus();
                    }}
                    className="p-1 rounded-lg text-[var(--ink-muted)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)] transition-colors"
                    aria-label="清空搜索"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  className="hidden sm:inline-flex items-center px-1.5 py-0.5 rounded-md bg-[var(--bg-subtle)] border border-[var(--border-hairline)] font-mono-num text-[11px] text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                >
                  ESC
                </button>
              </div>

              {/* Results Body */}
              <div ref={listRef} className="overflow-y-auto flex-1">
                {!query.trim() ? (
                  <div className="p-5 sm:p-6 space-y-4">
                    <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-[0.12em] text-[var(--ink-muted)]">
                      <Sparkles className="w-3.5 h-3.5 text-[var(--accent)]" />
                      <span>快速试查 · 跨词书全量词典</span>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {SUGGESTED_WORDS.map((word) => (
                        <button
                          key={word}
                          type="button"
                          onClick={() => {
                            setQuery(word);
                            inputRef.current?.focus();
                          }}
                          className="px-3 py-1.5 rounded-xl bg-[var(--bg-subtle)] hover:bg-[var(--accent-soft)] border border-[var(--border-hairline)] hover:border-[var(--accent)]/35 font-serif-editorial text-[15px] text-[var(--ink-primary)] hover:text-[var(--accent)] transition-colors"
                        >
                          {word}
                        </button>
                      ))}
                    </div>
                    <p className="text-xs text-[var(--ink-muted)] leading-relaxed">
                      随时按{' '}
                      <kbd className="font-mono-num px-1.5 py-0.5 rounded bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-[var(--ink-secondary)]">
                        ⌘K
                      </kbd>{' '}
                      /{' '}
                      <kbd className="font-mono-num px-1.5 py-0.5 rounded bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-[var(--ink-secondary)]">
                        Ctrl K
                      </kbd>{' '}
                      呼出，支持查看例句语源、收藏生词、一键标熟与记录个人笔记。
                    </p>
                  </div>
                ) : loading && results.length === 0 ? (
                  <div className="py-12 text-center text-xs text-[var(--ink-muted)]">
                    正在全库检索「{query.trim()}」…
                  </div>
                ) : results.length === 0 && searchedQuery === query.trim() ? (
                  <div className="py-12 px-6 text-center space-y-1.5">
                    <p className="font-serif-editorial text-lg text-[var(--ink-primary)]">
                      未找到「{searchedQuery}」
                    </p>
                    <p className="text-xs text-[var(--ink-muted)]">
                      请尝试输入词干前缀或中文释义关键词
                    </p>
                  </div>
                ) : (
                  <div className="p-2 divide-y divide-[var(--border-hairline)]/60">
                    {results.map((word, idx) => {
                      const isActive = idx === activeIndex;
                      const isFav = word.progress?.isFavorite ?? false;
                      const isMastered = word.progress?.isMastered ?? false;
                      const phonetic =
                        accent === 'uk'
                          ? word.phoneticUk || word.phoneticUs
                          : word.phoneticUs || word.phoneticUk;

                      return (
                        <div
                          key={word.id}
                          data-lookup-idx={idx}
                          onMouseEnter={() => setActiveIndex(idx)}
                          onClick={() => setDetailWord(word)}
                          className={`px-3 py-2.5 rounded-xl flex items-center justify-between gap-3 cursor-pointer transition-colors ${
                            isActive
                              ? 'bg-[var(--bg-subtle)]'
                              : 'hover:bg-[var(--bg-subtle)]/60'
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-baseline gap-2 flex-wrap">
                              <span
                                className={`font-serif-editorial text-[18px] font-medium transition-colors ${
                                  isActive
                                    ? 'text-[var(--accent)]'
                                    : 'text-[var(--ink-primary)]'
                                }`}
                              >
                                {word.word}
                              </span>
                              {phonetic && (
                                <span className="font-mono-num text-[11.5px] text-[var(--ink-muted)]">
                                  {phonetic}
                                </span>
                              )}
                              {isMastered && (
                                <span className="px-1.5 py-0.5 rounded-full bg-[var(--sage-soft)] text-[var(--sage)] text-[10px] font-medium">
                                  已掌握
                                </span>
                              )}
                            </div>
                            <p className="mt-0.5 text-xs text-[var(--ink-secondary)] truncate">
                              {word.pos && (
                                <span className="font-serif-editorial italic text-[var(--ink-muted)] mr-1.5">
                                  {word.pos}
                                </span>
                              )}
                              {stripLeadingPos(word.meaningZh, word.pos)}
                            </p>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                void playWordAudio(word.word, accent);
                              }}
                              aria-label={`朗读 ${word.word}`}
                              className="p-1.5 rounded-lg text-[var(--ink-muted)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-surface)] transition-colors"
                            >
                              <Volume2 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleToggleFavorite(word.id);
                              }}
                              aria-label={isFav ? '取消收藏' : '收藏'}
                              className={`p-1.5 rounded-lg transition-colors ${
                                isFav
                                  ? 'text-[var(--ochre)] bg-[var(--ochre-soft)]/80'
                                  : 'text-[var(--ink-muted)] hover:text-[var(--ochre)] hover:bg-[var(--bg-surface)]'
                              }`}
                            >
                              <Star className={`w-3.5 h-3.5 ${isFav ? 'fill-current' : ''}`} />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Footer Keyboard Legend */}
              <div className="hidden sm:flex items-center justify-between px-4 py-2.5 bg-[var(--bg-sidebar)]/70 border-t border-[var(--border-hairline)] text-[11px] text-[var(--ink-muted)]">
                <div className="flex items-center gap-3.5">
                  <span className="inline-flex items-center gap-1">
                    <kbd className="font-mono-num px-1 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)]">
                      ↑
                    </kbd>
                    <kbd className="font-mono-num px-1 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)]">
                      ↓
                    </kbd>
                    选择
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <kbd className="inline-flex items-center font-mono-num px-1.5 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)]">
                      <CornerDownLeft className="w-2.5 h-2.5" />
                    </kbd>
                    查看词条详情
                  </span>
                </div>
                <span className="font-mono-num">
                  {results.length > 0 ? `${results.length} 条结果` : 'YESword 全局词典'}
                </span>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <WordDetailModal
        word={detailWord}
        accent={accent}
        onClose={() => setDetailWord(null)}
        onToggleFavorite={(id) => void handleToggleFavorite(id)}
        onWordUpdated={handleWordUpdated}
        onWordDeleted={(deletedId) => {
          setResults((prev) => prev.filter((w) => w.id !== deletedId));
          setDetailWord(null);
        }}
      />
    </>
  );
};
