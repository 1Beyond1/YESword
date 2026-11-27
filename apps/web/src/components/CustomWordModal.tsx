import React, { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'framer-motion';
import { X, Plus, Star, Sparkles, Loader2 } from 'lucide-react';
import type { StudyWordItem } from '@yesword/shared';
import { api, ApiError } from '../lib/api';
import { stripLeadingPos } from '../lib/wordMatch';
import { toast } from '../store/useToastStore';

interface CustomWordModalProps {
  open: boolean;
  onClose: () => void;
  onCreated?: (word: StudyWordItem) => void;
}

const POS_OPTIONS = ['n.', 'v.', 'adj.', 'adv.', 'phr.'] as const;

export const CustomWordModal: React.FC<CustomWordModalProps> = ({
  open,
  onClose,
  onCreated,
}) => {
  const queryClient = useQueryClient();

  const [word, setWord] = useState('');
  const [pos, setPos] = useState<string>('n.');
  const [meaningZh, setMeaningZh] = useState('');
  const [phoneticUs, setPhoneticUs] = useState('');
  const [exampleEn, setExampleEn] = useState('');
  const [exampleZh, setExampleZh] = useState('');
  const [note, setNote] = useState('');

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Smart duplicate detection in the 18,308-word dictionary
  const [duplicateWord, setDuplicateWord] = useState<StudyWordItem | null>(null);
  const [favoritingDup, setFavoritingDup] = useState(false);

  useEffect(() => {
    if (!open) {
      setErrorMsg(null);
      setDuplicateWord(null);
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    const trimmed = word.trim();
    if (trimmed.length < 2) {
      setDuplicateWord(null);
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(() => {
      api
        .searchWords(trimmed, 3)
        .then((res) => {
          if (cancelled) return;
          const exact = res.words.find(
            (w) => w.word.toLowerCase() === trimmed.toLowerCase() && !w.isCustom
          );
          setDuplicateWord(exact ?? null);
        })
        .catch(() => {
          if (!cancelled) setDuplicateWord(null);
        });
    }, 300);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, word]);

  const resetForm = () => {
    setWord('');
    setPos('n.');
    setMeaningZh('');
    setPhoneticUs('');
    setExampleEn('');
    setExampleZh('');
    setNote('');
    setErrorMsg(null);
    setDuplicateWord(null);
  };

  const handleQuickFavoriteDuplicate = async () => {
    if (!duplicateWord || favoritingDup) return;
    setFavoritingDup(true);
    try {
      const res = await api.toggleFavorite(duplicateWord.id);
      setDuplicateWord((prev) =>
        prev
          ? {
              ...prev,
              progress: prev.progress
                ? { ...prev.progress, isFavorite: res.isFavorite }
                : {
                    wordId: prev.id,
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
            }
          : null
      );
      toast.success(
        res.isFavorite
          ? `已直接收藏「${duplicateWord.word}」到生词本`
          : `已取消收藏「${duplicateWord.word}」`
      );
      void queryClient.invalidateQueries({ queryKey: ['favorites'] });
    } catch {
      toast.error('收藏操作失败');
    } finally {
      setFavoritingDup(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const cleanWord = word.trim();
    const cleanMeaning = meaningZh.trim();
    if (!cleanWord) {
      setErrorMsg('请输入英文单词或短语');
      return;
    }
    if (!/^[a-zA-Z][a-zA-Z\s'-]*$/.test(cleanWord)) {
      setErrorMsg('词条请以英文字母开头，仅支持英文、空格、撇号与连字符');
      return;
    }
    if (!cleanMeaning) {
      setErrorMsg('请输入中文释义');
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.createCustomWord({
        word: cleanWord,
        pos,
        meaningZh: cleanMeaning,
        phoneticUs: phoneticUs.trim() || undefined,
        exampleEn: exampleEn.trim() || undefined,
        exampleZh: exampleZh.trim() || undefined,
        note: note.trim() || undefined,
      });

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['decks'] }),
        queryClient.invalidateQueries({ queryKey: ['deck-words'] }),
        queryClient.invalidateQueries({ queryKey: ['study-session'] }),
      ]);

      toast.success(`已将「${res.word.word}」收入我的私人词库`);
      onCreated?.(res.word);
      resetForm();
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : '创建私人词条失败，请稍后重试');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="添加私人词条"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-[#1F1E1D]/35 dark:bg-black/60 backdrop-blur-[2px]"
          />

          <motion.div
            initial={{ opacity: 0, y: 20, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 14, scale: 0.98 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            className="relative z-10 w-full sm:max-w-lg max-h-[90dvh] overflow-y-auto paper-card-elevated rounded-t-2xl sm:rounded-2xl p-6 sm:p-7"
          >
            {/* Header */}
            <div className="flex items-start justify-between gap-3 mb-5">
              <div>
                <p className="font-mono-num text-[11px] uppercase tracking-[0.14em] text-[var(--accent)]">
                  PERSONAL WORDBOOK · 我的私人词库
                </p>
                <h2 className="mt-1 font-serif-editorial text-2xl font-medium text-[var(--ink-primary)]">
                  添加私人词条
                </h2>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="p-2 rounded-xl border border-[var(--border-hairline)] text-[var(--ink-muted)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)] transition-colors"
                aria-label="关闭"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {errorMsg && (
              <div className="mb-4 px-3.5 py-2.5 rounded-xl bg-[var(--clay-soft)] border border-[var(--clay)]/20 text-xs text-[var(--clay)]">
                {errorMsg}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              {/* Word Input */}
              <div>
                <label className="block text-xs font-medium text-[var(--ink-secondary)] mb-1.5">
                  英文单词 / 短语 *
                </label>
                <input
                  type="text"
                  autoFocus
                  maxLength={60}
                  value={word}
                  onChange={(e) => setWord(e.target.value)}
                  placeholder="例如：serendipity 或 take for granted"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-hairline)] focus:border-[var(--accent)] focus:outline-none font-serif-editorial text-lg text-[var(--ink-primary)] placeholder:font-sans placeholder:text-sm placeholder:text-[var(--ink-muted)]"
                />
              </div>

              {/* Smart Duplicate Detection Callout */}
              <AnimatePresence>
                {duplicateWord && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    className="overflow-hidden"
                  >
                    <div className="rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] p-3.5 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--ink-primary)]">
                          <Sparkles className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
                          <span>开源词库已收录「{duplicateWord.word}」</span>
                        </div>
                        <p className="mt-0.5 text-[11.5px] text-[var(--ink-secondary)] truncate">
                          {duplicateWord.pos ? `${duplicateWord.pos} ` : ''}
                          {stripLeadingPos(duplicateWord.meaningZh, duplicateWord.pos)} · 可直接收藏到生词本，或继续创建私人版
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={favoritingDup}
                        onClick={() => void handleQuickFavoriteDuplicate()}
                        className={`shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                          duplicateWord.progress?.isFavorite
                            ? 'bg-[var(--ochre-soft)] border-[var(--ochre)]/35 text-[var(--ochre)]'
                            : 'bg-[var(--bg-surface)] hover:bg-[var(--accent-soft)] border-[var(--border-hairline)] hover:border-[var(--accent)]/35 text-[var(--ink-primary)] hover:text-[var(--accent)]'
                        }`}
                      >
                        <Star
                          className={`w-3.5 h-3.5 ${
                            duplicateWord.progress?.isFavorite ? 'fill-current' : ''
                          }`}
                        />
                        <span>{duplicateWord.progress?.isFavorite ? '已收藏' : '直接收藏'}</span>
                      </button>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              {/* POS Selector + Optional Phonetic */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-medium text-[var(--ink-secondary)] mb-1.5">
                    词性
                  </label>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {POS_OPTIONS.map((p) => (
                      <button
                        key={p}
                        type="button"
                        onClick={() => setPos(p)}
                        className={`px-2.5 py-1.5 rounded-lg font-serif-editorial italic text-xs border transition-colors ${
                          pos === p
                            ? 'bg-[var(--accent-soft)] border-[var(--accent)]/40 text-[var(--accent)] font-medium'
                            : 'bg-[var(--bg-canvas)] border-[var(--border-hairline)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                        }`}
                      >
                        {p}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[var(--ink-secondary)] mb-1.5">
                    音标（选填）
                  </label>
                  <input
                    type="text"
                    maxLength={48}
                    value={phoneticUs}
                    onChange={(e) => setPhoneticUs(e.target.value)}
                    placeholder="如 /ˌser.ənˈdɪp.ə.ti/"
                    className="w-full px-3 py-2 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-hairline)] focus:border-[var(--accent)] focus:outline-none font-mono-num text-xs text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)]"
                  />
                </div>
              </div>

              {/* Chinese Meaning */}
              <div>
                <label className="block text-xs font-medium text-[var(--ink-secondary)] mb-1.5">
                  中文释义 *
                </label>
                <input
                  type="text"
                  maxLength={200}
                  value={meaningZh}
                  onChange={(e) => setMeaningZh(e.target.value)}
                  placeholder="简洁精准地写下核心释义，如：意外发现珍奇事物的运气"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-hairline)] focus:border-[var(--accent)] focus:outline-none text-sm text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)]"
                />
              </div>

              {/* Optional Bilingual Context Example */}
              <div className="space-y-2.5 pt-1">
                <div className="text-[11px] font-medium uppercase tracking-[0.12em] text-[var(--ink-muted)]">
                  语境例句与助记（选填）
                </div>
                <input
                  type="text"
                  maxLength={300}
                  value={exampleEn}
                  onChange={(e) => setExampleEn(e.target.value)}
                  placeholder="英文例句（来自外刊、论文或日常摘录）"
                  className="w-full px-3.5 py-2 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-hairline)] focus:border-[var(--accent)] focus:outline-none font-serif-editorial text-sm text-[var(--ink-primary)] placeholder:font-sans placeholder:text-xs placeholder:text-[var(--ink-muted)]"
                />
                <input
                  type="text"
                  maxLength={300}
                  value={exampleZh}
                  onChange={(e) => setExampleZh(e.target.value)}
                  placeholder="例句中文译文"
                  className="w-full px-3.5 py-2 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-hairline)] focus:border-[var(--accent)] focus:outline-none text-xs text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)]"
                />
                <textarea
                  rows={2}
                  maxLength={300}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="个人助记笔记（词根联想、搭配或出处）"
                  className="w-full px-3.5 py-2 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-hairline)] focus:border-[var(--accent)] focus:outline-none text-xs text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] resize-none leading-relaxed"
                />
              </div>

              {/* Submit Row */}
              <div className="pt-3 border-t border-[var(--border-hairline)] flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-xl text-xs text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)] transition-colors"
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-medium transition-colors disabled:opacity-60"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      保存中…
                    </>
                  ) : (
                    <>
                      <Plus className="w-3.5 h-3.5" />
                      收入我的私人词库
                    </>
                  )}
                </button>
              </div>
            </form>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
