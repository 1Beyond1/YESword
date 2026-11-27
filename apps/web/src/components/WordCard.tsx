import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Volume2,
  Star,
  Eye,
  EyeOff,
  BookMarked,
  Sparkles,
  ChevronDown,
  CheckCheck,
  StickyNote,
  PenLine,
  Check,
} from 'lucide-react';
import type { StudyWordItem } from '@yesword/shared';
import { playWordAudio, speakExampleSentence } from '../lib/audio';
import { renderHighlightedSentence, stripLeadingPos } from '../lib/wordMatch';

interface WordCardProps {
  word: StudyWordItem;
  accent: 'us' | 'uk';
  showPhonetic: boolean;
  showContextTranslation: boolean;
  showWordTags?: boolean;
  showExtendedBreakdown?: boolean;
  revealed: boolean;
  isRequeued?: boolean;
  onReveal: () => void;
  onToggleFavorite: (wordId: string) => void;
  onToggleAccent: () => void;
  onMasterWord?: (wordId: string) => void;
  onSaveNote?: (wordId: string, note: string) => Promise<void> | void;
}

function getCardStatusBadge(word: StudyWordItem, isRequeued?: boolean) {
  if (isRequeued) {
    return {
      label: '本轮巩固',
      className: 'bg-[var(--clay-soft)] text-[var(--clay)]',
    };
  }
  if (!word.progress || word.isNew || word.progress.state === 'new') {
    return {
      label: '新词初见',
      className: 'bg-[var(--accent-soft)] text-[var(--accent)]',
    };
  }
  if (word.progress.isMastered) {
    return {
      label: `已掌握 · 复习 ${word.progress.reps} 次`,
      className: 'bg-[var(--sage-soft)] text-[var(--sage)]',
    };
  }
  if (word.progress.state === 'relearning') {
    return {
      label: '强化重学',
      className: 'bg-[var(--clay-soft)] text-[var(--clay)]',
    };
  }
  if (word.progress.state === 'learning') {
    return {
      label: '记忆巩固中',
      className: 'bg-[var(--ochre-soft)] text-[var(--ochre)]',
    };
  }
  return {
    label: `复习第 ${word.progress.reps + 1} 次`,
    className: 'bg-[var(--sage-soft)] text-[var(--sage)]',
  };
}

export const WordCard: React.FC<WordCardProps> = ({
  word,
  accent,
  showPhonetic,
  showContextTranslation,
  showWordTags = true,
  showExtendedBreakdown = true,
  revealed,
  isRequeued,
  onReveal,
  onToggleFavorite,
  onToggleAccent,
  onMasterWord,
  onSaveNote,
}) => {
  const [speakingWord, setSpeakingWord] = useState(false);
  const [speakingIdx, setSpeakingIdx] = useState<number | null>(null);
  const [peekTranslation, setPeekTranslation] = useState(false);

  // Personal memory note inline editor state
  const [editingNote, setEditingNote] = useState(false);
  const [noteDraft, setNoteDraft] = useState(word.progress?.note ?? '');
  const [savingNote, setSavingNote] = useState(false);

  // Safely reset local state whenever the active word changes
  useEffect(() => {
    setPeekTranslation(false);
    setEditingNote(false);
    setNoteDraft(word.progress?.note ?? '');
  }, [word.id]);

  // Keep draft synced if note updates externally while not editing
  useEffect(() => {
    if (!editingNote) {
      setNoteDraft(word.progress?.note ?? '');
    }
  }, [word.progress?.note, editingNote]);

  const phonetic =
    accent === 'uk' ? word.phoneticUk || word.phoneticUs : word.phoneticUs || word.phoneticUk;
  const isFavorite = word.progress?.isFavorite ?? false;
  const savedNote = word.progress?.note ?? '';
  const badge = getCardStatusBadge(word, isRequeued);
  const translationVisible = revealed || showContextTranslation || peekTranslation;

  const handlePlayWord = async (e: React.MouseEvent) => {
    e.stopPropagation();
    setSpeakingWord(true);
    try {
      await playWordAudio(word.word, accent);
    } finally {
      setSpeakingWord(false);
    }
  };

  const handlePlaySentence = async (e: React.MouseEvent, text: string, idx: number) => {
    e.stopPropagation();
    setSpeakingIdx(idx);
    try {
      await speakExampleSentence(text, accent);
    } finally {
      setSpeakingIdx((curr) => (curr === idx ? null : curr));
    }
  };

  const handleCommitNote = async (e?: React.MouseEvent) => {
    e?.stopPropagation();
    if (!onSaveNote || savingNote) return;
    setSavingNote(true);
    try {
      await onSaveNote(word.id, noteDraft.trim());
      setEditingNote(false);
    } finally {
      setSavingNote(false);
    }
  };

  return (
    <article
      onClick={() => {
        if (!revealed) onReveal();
      }}
      className={`paper-card rounded-2xl p-5 sm:p-7 lg:p-8 transition-colors ${
        !revealed ? 'cursor-pointer hover:border-[var(--border-strong)]' : ''
      }`}
    >
      {/* Top Meta Row */}
      <div className="flex items-center justify-between gap-3 mb-4 sm:mb-5">
        <div className="flex items-center flex-wrap gap-2">
          <span
            className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${badge.className}`}
          >
            {badge.label}
          </span>
          {showWordTags &&
            word.tags.slice(0, 3).map((tag) => (
              <span
                key={tag}
                className="px-2 py-0.5 rounded-full text-[11px] text-[var(--ink-muted)] bg-[var(--bg-subtle)] border border-[var(--border-hairline)]"
              >
                {tag}
              </span>
            ))}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleAccent();
            }}
            className="px-2.5 py-1 rounded-lg text-[11px] font-mono-num uppercase tracking-wider text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] bg-[var(--bg-subtle)] border border-[var(--border-hairline)] transition-colors"
            title="切换美音 / 英音"
          >
            {accent === 'us' ? 'US 美' : 'UK 英'}
          </button>

          {onMasterWord && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onMasterWord(word.id);
              }}
              aria-label="标熟该词"
              title="已完全掌握，不再反复出现 (K)"
              className="inline-flex items-center gap-1 px-2 sm:px-2.5 py-1.5 rounded-lg border border-[var(--border-hairline)] text-[var(--ink-muted)] hover:text-[var(--sage)] hover:bg-[var(--sage-soft)] hover:border-[var(--sage)]/35 text-xs transition-all"
            >
              <CheckCheck className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline font-medium">标熟</span>
            </button>
          )}

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleFavorite(word.id);
            }}
            aria-label={isFavorite ? '取消收藏' : '收藏到生词本'}
            title={isFavorite ? '已收藏 (S)' : '收藏到生词本 (S)'}
            className={`p-2 rounded-lg border transition-all ${
              isFavorite
                ? 'bg-[var(--ochre-soft)] border-[var(--ochre)]/30 text-[var(--ochre)]'
                : 'bg-transparent border-[var(--border-hairline)] text-[var(--ink-muted)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]'
            }`}
          >
            <Star className={`w-4 h-4 ${isFavorite ? 'fill-current' : ''}`} />
          </button>
        </div>
      </div>

      {/* Hero Editorial Word & Phonetic */}
      <div className="text-center py-1 sm:py-2.5">
        <h1 className="font-word-display text-4xl sm:text-[48px] font-medium tracking-[-0.025em] leading-[1.12] text-[var(--ink-primary)] break-words">
          {word.word}
        </h1>

        <div className="mt-3 sm:mt-3.5 flex items-center justify-center gap-2.5 flex-wrap">
          <button
            type="button"
            onClick={handlePlayWord}
            className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full border transition-all ${
              speakingWord
                ? 'bg-[var(--accent-soft)] border-[var(--accent)]/40 text-[var(--accent)]'
                : 'bg-[var(--bg-subtle)] border-[var(--border-hairline)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:border-[var(--border-strong)]'
            }`}
            title="朗读发音 (R)"
          >
            <Volume2 className={`w-4 h-4 ${speakingWord ? 'animate-pulse text-[var(--accent)]' : ''}`} />
            {showPhonetic && phonetic ? (
              <span className="font-mono-num text-[13.5px] tracking-tight">{phonetic}</span>
            ) : (
              <span className="text-xs">朗读发音</span>
            )}
          </button>

          {word.pos && (
            <span className="font-serif-editorial italic text-[15px] text-[var(--ink-muted)]">
              {word.pos}
            </span>
          )}
        </div>
      </div>

      {/* Authentic Context Sentences (Always visible for contextual memory) */}
      {word.examples.length > 0 && (
        <div className="mt-5 sm:mt-6 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium uppercase tracking-[0.12em] text-[var(--ink-muted)]">
              Authentic Context · 真实语境
            </span>
            {!revealed && !showContextTranslation && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setPeekTranslation((v) => !v);
                }}
                className="inline-flex items-center gap-1 text-[11.5px] text-[var(--ink-muted)] hover:text-[var(--ink-primary)] transition-colors"
              >
                {peekTranslation ? (
                  <>
                    <EyeOff className="w-3.5 h-3.5" /> 隐藏译文
                  </>
                ) : (
                  <>
                    <Eye className="w-3.5 h-3.5" /> 轻看译文
                  </>
                )}
              </button>
            )}
          </div>

          <div className="space-y-3">
            {word.examples.slice(0, 2).map((example, idx) => (
              <div
                key={idx}
                className="group relative pl-4 pr-3 py-3 rounded-xl bg-[var(--bg-subtle)]/65 border-l-2 border-[var(--accent)]/45 hover:bg-[var(--bg-subtle)] transition-colors"
              >
                <div className="flex items-start justify-between gap-3">
                  <p className="font-serif-editorial text-[16.5px] sm:text-[17.5px] leading-[1.6] text-[var(--ink-primary)]">
                    {renderHighlightedSentence(example.en, word.word)}
                  </p>
                  <button
                    type="button"
                    onClick={(e) => void handlePlaySentence(e, example.en, idx)}
                    aria-label="朗读例句"
                    title="朗读例句"
                    className={`shrink-0 p-1.5 rounded-lg transition-colors mt-0.5 ${
                      speakingIdx === idx
                        ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                        : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-surface)]'
                    }`}
                  >
                    <Volume2 className={`w-3.5 h-3.5 ${speakingIdx === idx ? 'animate-pulse' : ''}`} />
                  </button>
                </div>

                <div className="mt-1.5 flex items-baseline justify-between gap-3 flex-wrap">
                  <p
                    onClick={(e) => {
                      if (!translationVisible) {
                        e.stopPropagation();
                        setPeekTranslation(true);
                      }
                    }}
                    style={{ filter: translationVisible ? 'none' : 'blur(5px)' }}
                    className={`text-[13.5px] leading-relaxed text-[var(--ink-secondary)] transition-opacity duration-150 ${
                      translationVisible
                        ? 'opacity-100'
                        : 'opacity-55 select-none hover:opacity-75 cursor-pointer'
                    }`}
                  >
                    {example.zh}
                  </p>
                  {example.source && (
                    <span className="text-[11px] font-mono-num text-[var(--ink-muted)] shrink-0">
                      — {example.source}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Pre-reveal Subtle Prompt */}
      {!revealed && (
        <div className="mt-5 pt-4 border-t border-dashed border-[var(--border-hairline)] flex items-center justify-center">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onReveal();
            }}
            className="inline-flex items-center gap-1.5 text-sm text-[var(--ink-secondary)] hover:text-[var(--accent)] transition-colors group"
          >
            <span className="sm:hidden">轻触卡片展开释义与词源</span>
            <span className="hidden sm:inline-flex items-center gap-2">
              <span>轻触卡片或按</span>
              <kbd className="px-2 py-0.5 rounded-md bg-[var(--bg-subtle)] border border-[var(--border-hairline)] font-mono-num text-xs text-[var(--ink-primary)]">
                Space
              </kbd>
              <span>展开释义与词源拆解</span>
            </span>
            <ChevronDown className="w-4 h-4 text-[var(--ink-muted)] group-hover:translate-y-0.5 transition-transform" />
          </button>
        </div>
      )}

      {/* Progressive Deep Reveal Drawer */}
      <AnimatePresence initial={false}>
        {revealed && (
          <motion.div
            key="reveal-drawer"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            className="overflow-hidden"
          >
            <div className="mt-5 pt-5 border-t border-[var(--border-hairline)] space-y-4 sm:space-y-5">
              {/* Primary Definitions */}
              <div className="space-y-2">
                <div className="flex items-baseline gap-2.5 flex-wrap">
                  {word.pos && (
                    <span className="px-2 py-0.5 rounded-md text-xs font-serif-editorial italic bg-[var(--accent-soft)] text-[var(--accent)]">
                      {word.pos}
                    </span>
                  )}
                  <h2 className="text-xl sm:text-[22px] font-medium text-[var(--ink-primary)] leading-snug">
                    {stripLeadingPos(word.meaningZh, word.pos)}
                  </h2>
                </div>
                {word.meaningEn && (
                  <p className="font-serif-editorial italic text-[15.5px] leading-relaxed text-[var(--ink-secondary)]">
                    {word.meaningEn}
                  </p>
                )}
              </div>

              {/* Etymology Callout */}
              {showExtendedBreakdown && word.etymology && (
                <div className="rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] p-4 sm:p-5">
                  <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-[0.12em] text-[var(--accent)] mb-2">
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Etymology · 词根词缀与语源记忆</span>
                  </div>
                  <p className="text-[14px] leading-[1.7] text-[var(--ink-primary)]">
                    {word.etymology}
                  </p>
                </div>
              )}

              {/* Personal Memory Note Section */}
              {onSaveNote && (
                <div
                  onClick={(e) => e.stopPropagation()}
                  className={
                    savedNote || editingNote
                      ? 'rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-hairline)] p-4'
                      : ''
                  }
                >
                  {editingNote ? (
                    <div className="space-y-2.5">
                      <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-[0.12em] text-[var(--ink-muted)]">
                        <StickyNote className="w-3.5 h-3.5 text-[var(--accent)]" />
                        <span>我的助记笔记</span>
                      </div>
                      <textarea
                        rows={2}
                        maxLength={300}
                        autoFocus
                        value={noteDraft}
                        onChange={(e) => setNoteDraft(e.target.value)}
                        onClick={(e) => e.stopPropagation()}
                        onKeyDown={(e) => {
                          e.stopPropagation();
                          if (e.key === 'Escape') {
                            e.preventDefault();
                            setEditingNote(false);
                            setNoteDraft(savedNote);
                          } else if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                            e.preventDefault();
                            void handleCommitNote();
                          }
                        }}
                        placeholder="写下联想记忆、形近词对比或容易弄混的语境（最多 300 字）…"
                        className="w-full px-3 py-2 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] focus:border-[var(--accent)] focus:outline-none text-sm text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] resize-none leading-relaxed"
                      />
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono-num text-[11px] text-[var(--ink-muted)]">
                          {noteDraft.length} / 300
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setEditingNote(false);
                              setNoteDraft(savedNote);
                            }}
                            className="px-3 py-1 rounded-lg text-xs text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)] transition-colors"
                          >
                            取消
                          </button>
                          <button
                            type="button"
                            disabled={savingNote}
                            onClick={(e) => void handleCommitNote(e)}
                            className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-medium transition-colors disabled:opacity-60"
                          >
                            <Check className="w-3.5 h-3.5" />
                            {savingNote ? '保存中…' : '保存'}
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : savedNote ? (
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-[0.12em] text-[var(--ink-muted)]">
                          <StickyNote className="w-3.5 h-3.5 text-[var(--accent)]" />
                          <span>我的助记笔记</span>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setEditingNote(true);
                          }}
                          className="inline-flex items-center gap-1 text-xs text-[var(--ink-secondary)] hover:text-[var(--accent)] transition-colors"
                        >
                          <PenLine className="w-3 h-3" />
                          编辑
                        </button>
                      </div>
                      <p className="text-[13.5px] leading-relaxed text-[var(--ink-primary)] whitespace-pre-wrap">
                        {savedNote}
                      </p>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setEditingNote(true);
                      }}
                      className="inline-flex items-center gap-1.5 text-xs text-[var(--ink-muted)] hover:text-[var(--accent)] transition-colors"
                    >
                      <StickyNote className="w-3.5 h-3.5" />
                      <span>+ 添加个人助记笔记</span>
                    </button>
                  )}
                </div>
              )}

              {/* Derivatives & Synonyms Grid */}
              {showExtendedBreakdown &&
                (word.derivatives.length > 0 || word.synonyms.length > 0) && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                  {word.derivatives.length > 0 && (
                    <div className="space-y-2.5">
                      <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-[0.12em] text-[var(--ink-muted)]">
                        <BookMarked className="w-3.5 h-3.5" />
                        <span>派生词族</span>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {word.derivatives.map((der, idx) => (
                          <div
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
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {word.synonyms.length > 0 && (
                    <div className="space-y-2.5">
                      <div className="text-[11px] font-medium uppercase tracking-[0.12em] text-[var(--ink-muted)]">
                        近义辨析
                      </div>
                      <div className="rounded-xl border border-[var(--border-hairline)] divide-y divide-[var(--border-hairline)] bg-[var(--bg-canvas)]/60">
                        {word.synonyms.map((syn, idx) => (
                          <div key={idx} className="px-3.5 py-2.5 flex items-baseline gap-2.5">
                            <span className="font-serif-editorial text-[15px] font-medium text-[var(--ink-primary)] shrink-0">
                              {syn.word}
                            </span>
                            <span className="text-xs leading-relaxed text-[var(--ink-secondary)]">
                              {syn.diff}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </article>
  );
};
