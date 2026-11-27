import React, { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'framer-motion';
import {
  X,
  Volume2,
  Star,
  Sparkles,
  BookMarked,
  Clock,
  Activity,
  CheckCheck,
  StickyNote,
  PenLine,
  Check,
  Trash2,
} from 'lucide-react';
import type { StudyWordItem } from '@yesword/shared';
import { api, ApiError } from '../lib/api';
import { playWordAudio, speakExampleSentence } from '../lib/audio';
import { renderHighlightedSentence, stripLeadingPos } from '../lib/wordMatch';
import { toast } from '../store/useToastStore';

interface WordDetailModalProps {
  word: StudyWordItem | null;
  accent: 'us' | 'uk';
  onClose: () => void;
  onToggleFavorite: (wordId: string) => void;
  onWordUpdated?: (updated: StudyWordItem) => void;
  onWordDeleted?: (wordId: string) => void;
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
  onWordUpdated,
  onWordDeleted,
}) => {
  const queryClient = useQueryClient();
  const [playingAccent, setPlayingAccent] = useState<'us' | 'uk' | null>(null);
  const [playingSentenceIdx, setPlayingSentenceIdx] = useState<number | null>(null);

  // Personal memory note state
  const [editingNote, setEditingNote] = useState(false);
  const [noteDraft, setNoteDraft] = useState('');
  const [savingNote, setSavingNote] = useState(false);

  // One-click master / unmaster state
  const [togglingMaster, setTogglingMaster] = useState(false);

  // Delete custom word two-step confirmation state
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    setEditingNote(false);
    setConfirmingDelete(false);
    setNoteDraft(word?.progress?.note ?? '');
  }, [word?.id]);

  useEffect(() => {
    if (!editingNote) {
      setNoteDraft(word?.progress?.note ?? '');
    }
  }, [word?.progress?.note, editingNote]);

  useEffect(() => {
    if (!word) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        if (editingNote) {
          setEditingNote(false);
          setNoteDraft(word.progress?.note ?? '');
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [word, editingNote, onClose]);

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

  const handleToggleMaster = async () => {
    if (!word || togglingMaster) return;
    const nextMastered = !(word.progress?.isMastered ?? false);
    setTogglingMaster(true);
    try {
      const res = await api.masterWord(word.id, nextMastered);
      const updated: StudyWordItem = {
        ...word,
        isNew: false,
        progress: res.progress,
        intervals: res.intervals,
      };
      onWordUpdated?.(updated);
      toast.success(
        nextMastered
          ? `已将「${word.word}」标为已掌握`
          : `已将「${word.word}」重新加入学习队列`
      );
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: ['decks'] }),
        queryClient.invalidateQueries({ queryKey: ['deck-words'] }),
        queryClient.invalidateQueries({ queryKey: ['favorites'] }),
        queryClient.invalidateQueries({ queryKey: ['stats-overview'] }),
        queryClient.invalidateQueries({ queryKey: ['study-session'] }),
      ]);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : '操作失败，请稍后重试');
    } finally {
      setTogglingMaster(false);
    }
  };

  const handleSaveNote = async () => {
    if (!word || savingNote) return;
    const trimmed = noteDraft.trim();
    setSavingNote(true);
    try {
      const res = await api.saveWordNote(word.id, trimmed);
      const updated: StudyWordItem = {
        ...word,
        progress: word.progress
          ? { ...word.progress, note: res.note }
          : {
              wordId: word.id,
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
      };
      onWordUpdated?.(updated);
      setEditingNote(false);
      toast.success(res.note ? '助记笔记已保存' : '助记笔记已清空');
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: ['deck-words'] }),
        queryClient.invalidateQueries({ queryKey: ['favorites'] }),
      ]);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : '保存笔记失败');
    } finally {
      setSavingNote(false);
    }
  };

  const handleDeleteCustom = async () => {
    if (!word || !word.isCustom || deleting) return;
    setDeleting(true);
    try {
      await api.deleteCustomWord(word.id);
      toast.info(`已删除自定义词条「${word.word}」`);
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: ['decks'] }),
        queryClient.invalidateQueries({ queryKey: ['deck-words'] }),
        queryClient.invalidateQueries({ queryKey: ['favorites'] }),
        queryClient.invalidateQueries({ queryKey: ['study-session'] }),
      ]);
      onWordDeleted?.(word.id);
      onClose();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : '删除失败，请稍后重试');
    } finally {
      setDeleting(false);
      setConfirmingDelete(false);
    }
  };

  const isMastered = word?.progress?.isMastered ?? false;
  const savedNote = word?.progress?.note ?? '';

  return (
    <AnimatePresence>
      {word && (
        <div
          className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center sm:p-4"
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
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap mb-1.5">
                  {word.tags.map((tag) => (
                    <span
                      key={tag}
                      className="px-2 py-0.5 rounded-full text-[11px] text-[var(--ink-muted)] bg-[var(--bg-subtle)] border border-[var(--border-hairline)]"
                    >
                      {tag}
                    </span>
                  ))}
                  {word.isCustom && (
                    <span className="px-2 py-0.5 rounded-full text-[11px] bg-[var(--accent-soft)] text-[var(--accent)] font-medium">
                      私人词条
                    </span>
                  )}
                  {isMastered && (
                    <span className="px-2 py-0.5 rounded-full text-[11px] bg-[var(--sage-soft)] text-[var(--sage)] font-medium">
                      已掌握
                    </span>
                  )}
                </div>

                <h2 className="font-serif-editorial text-3xl sm:text-4xl font-medium tracking-[-0.02em] text-[var(--ink-primary)] break-words">
                  {word.word}
                </h2>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  disabled={togglingMaster}
                  onClick={() => void handleToggleMaster()}
                  title={isMastered ? '重新加入学习队列' : '标为已掌握（90天内不再打扰）'}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-2 rounded-xl border text-xs font-medium transition-colors disabled:opacity-50 ${
                    isMastered
                      ? 'bg-[var(--sage-soft)] border-[var(--sage)]/35 text-[var(--sage)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] hover:border-[var(--border-strong)]'
                      : 'border-[var(--border-hairline)] text-[var(--ink-secondary)] hover:text-[var(--sage)] hover:bg-[var(--sage-soft)] hover:border-[var(--sage)]/35'
                  }`}
                >
                  <CheckCheck className="w-4 h-4 shrink-0" />
                  <span className="hidden sm:inline">
                    {isMastered ? '重新学习' : '标为已掌握'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => onToggleFavorite(word.id)}
                  className={`p-2 rounded-xl border transition-colors ${
                    word.progress?.isFavorite
                      ? 'bg-[var(--ochre-soft)] border-[var(--ochre)]/30 text-[var(--ochre)]'
                      : 'border-[var(--border-hairline)] text-[var(--ink-muted)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]'
                  }`}
                  aria-label="收藏"
                  title={word.progress?.isFavorite ? '取消收藏' : '收藏到生词本'}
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

            {/* Personal Memory Note */}
            <div className="mt-6 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-hairline)] p-4">
              <div className="flex items-center justify-between gap-2 mb-2">
                <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-[0.12em] text-[var(--ink-muted)]">
                  <StickyNote className="w-3.5 h-3.5 text-[var(--accent)]" />
                  <span>My Note · 我的助记笔记</span>
                </div>
                {!editingNote && savedNote && (
                  <button
                    type="button"
                    onClick={() => setEditingNote(true)}
                    className="inline-flex items-center gap-1 text-xs text-[var(--ink-secondary)] hover:text-[var(--accent)] transition-colors"
                  >
                    <PenLine className="w-3 h-3" />
                    编辑
                  </button>
                )}
              </div>

              {editingNote ? (
                <div className="space-y-2.5">
                  <textarea
                    rows={3}
                    maxLength={300}
                    autoFocus
                    value={noteDraft}
                    onChange={(e) => setNoteDraft(e.target.value)}
                    onKeyDown={(e) => {
                      e.stopPropagation();
                      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                        e.preventDefault();
                        void handleSaveNote();
                      }
                    }}
                    placeholder="记下你的联想、形近词对比或易混语境（最多 300 字）…"
                    className="w-full px-3 py-2 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] focus:border-[var(--accent)] focus:outline-none text-sm text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] resize-none leading-relaxed"
                  />
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono-num text-[11px] text-[var(--ink-muted)]">
                      {noteDraft.length} / 300
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingNote(false);
                          setNoteDraft(savedNote);
                        }}
                        className="px-3 py-1.5 rounded-lg text-xs text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)] transition-colors"
                      >
                        取消
                      </button>
                      <button
                        type="button"
                        disabled={savingNote}
                        onClick={() => void handleSaveNote()}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-medium transition-colors disabled:opacity-60"
                      >
                        <Check className="w-3.5 h-3.5" />
                        {savingNote ? '保存中…' : '保存笔记'}
                      </button>
                    </div>
                  </div>
                </div>
              ) : savedNote ? (
                <p className="text-[13.5px] leading-relaxed text-[var(--ink-primary)] whitespace-pre-wrap">
                  {savedNote}
                </p>
              ) : (
                <button
                  type="button"
                  onClick={() => setEditingNote(true)}
                  className="text-xs text-[var(--ink-muted)] hover:text-[var(--accent)] transition-colors"
                >
                  + 添加个人助记笔记（词根联想、易混辨析…）
                </button>
              )}
            </div>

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

            {/* Custom Word Delete Footer */}
            {word.isCustom && (
              <div className="mt-6 pt-4 border-t border-[var(--border-hairline)] flex items-center justify-between gap-3 flex-wrap">
                <span className="text-xs text-[var(--ink-muted)]">
                  该词条属于你的私人词库
                </span>
                {confirmingDelete ? (
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-[var(--clay)] font-medium">确认删除？</span>
                    <button
                      type="button"
                      onClick={() => setConfirmingDelete(false)}
                      className="px-2.5 py-1 rounded-lg text-xs text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)] transition-colors"
                    >
                      取消
                    </button>
                    <button
                      type="button"
                      disabled={deleting}
                      onClick={() => void handleDeleteCustom()}
                      className="px-3 py-1 rounded-lg bg-[var(--clay)] text-white text-xs font-medium hover:opacity-90 transition-opacity disabled:opacity-50"
                    >
                      {deleting ? '删除中…' : '确认删除'}
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmingDelete(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs text-[var(--ink-muted)] hover:text-[var(--clay)] hover:bg-[var(--clay-soft)] transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    删除自定义词条
                  </button>
                )}
              </div>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
