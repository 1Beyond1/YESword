import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Search,
  Volume2,
  Star,
  Check,
  BookOpen,
  ArrowRight,
  ChevronRight,
  Sparkles,
  Headphones,
  Plus,
} from 'lucide-react';
import type { DeckSummary, StudyWordItem } from '@yesword/shared';
import { api, type DeckWordFilter } from '../lib/api';
import { playWordAudio } from '../lib/audio';
import { stripLeadingPos } from '../lib/wordMatch';
import { useAuthStore } from '../store/useAuthStore';
import { toast } from '../store/useToastStore';
import { WordDetailModal } from '../components/WordDetailModal';
import { CustomWordModal } from '../components/CustomWordModal';

const FILTER_OPTIONS: { key: DeckWordFilter; label: string }[] = [
  { key: 'all', label: '全部词条' },
  { key: 'new', label: '未学' },
  { key: 'learning', label: '学习中' },
  { key: 'mastered', label: '已掌握' },
  { key: 'favorite', label: '已收藏' },
];

function getStatusPill(word: StudyWordItem) {
  if (!word.progress || word.progress.state === 'new' || word.isNew) {
    return { label: '未学', cls: 'bg-[var(--bg-subtle)] text-[var(--ink-muted)]' };
  }
  if (word.progress.isMastered) {
    return { label: '已掌握', cls: 'bg-[var(--sage-soft)] text-[var(--sage)]' };
  }
  if (word.progress.state === 'relearning') {
    return { label: '重学中', cls: 'bg-[var(--clay-soft)] text-[var(--clay)]' };
  }
  if (word.progress.state === 'review') {
    return { label: '复习中', cls: 'bg-[var(--accent-soft)] text-[var(--accent)]' };
  }
  return { label: '学习中', cls: 'bg-[var(--ochre-soft)] text-[var(--ochre)]' };
}

export const DecksPage: React.FC = () => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const updateUser = useAuthStore((s) => s.updateUser);
  const accent = user?.settings?.accent ?? 'us';

  const [browsingScope, setBrowsingScope] = useState<string>('active');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [filter, setFilter] = useState<DeckWordFilter>('all');
  const [limit, setLimit] = useState(60);
  const [selectingDeckId, setSelectingDeckId] = useState<string | null>(null);
  const [selectedWord, setSelectedWord] = useState<StudyWordItem | null>(null);
  const [customModalOpen, setCustomModalOpen] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(searchInput.trim());
    }, 220);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const { data: decksData, isLoading: decksLoading } = useQuery({
    queryKey: ['decks'],
    queryFn: api.getDecks,
  });

  const decks: DeckSummary[] = decksData?.decks ?? [];
  const activeDeck = decks.find((d) => d.isActive || d.id === user?.activeDeckId) ?? decks[0];
  const targetDeckId =
    browsingScope === 'favorites'
      ? null
      : browsingScope === 'active'
        ? activeDeck?.id ?? null
        : browsingScope;

  const { data: deckWordsData, isLoading: wordsLoading } = useQuery({
    queryKey: ['deck-words', targetDeckId, debouncedQuery, filter, limit],
    queryFn: () =>
      api.getDeckWords(targetDeckId!, {
        q: debouncedQuery || undefined,
        filter,
        limit,
        offset: 0,
      }),
    enabled: Boolean(targetDeckId),
  });

  const { data: favoritesData, isLoading: favLoading } = useQuery({
    queryKey: ['favorites'],
    queryFn: api.getFavorites,
    enabled: browsingScope === 'favorites',
  });

  const displayedWords: StudyWordItem[] =
    browsingScope === 'favorites'
      ? (favoritesData?.words ?? []).filter((w) => {
          if (!debouncedQuery) return true;
          const q = debouncedQuery.toLowerCase();
          return (
            w.word.toLowerCase().includes(q) ||
            w.meaningZh.toLowerCase().includes(q)
          );
        })
      : deckWordsData?.words ?? [];

  const totalCount =
    browsingScope === 'favorites'
      ? displayedWords.length
      : deckWordsData?.total ?? 0;

  const handleSelectDeck = async (deck: DeckSummary) => {
    setSelectingDeckId(deck.id);
    try {
      const res = await api.selectDeck(deck.id);
      updateUser(res.user);
      setBrowsingScope(deck.id);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['decks'] }),
        queryClient.invalidateQueries({ queryKey: ['study-session'] }),
        queryClient.invalidateQueries({ queryKey: ['practice-session'] }),
      ]);
      toast.success(`已切换当前词书为「${deck.title}」`);
    } catch {
      toast.error('切换词书失败，请重试');
    } finally {
      setSelectingDeckId(null);
    }
  };

  const handleToggleFavorite = async (wordId: string) => {
    try {
      const res = await api.toggleFavorite(wordId);
      setSelectedWord((curr) => {
        if (!curr || curr.id !== wordId) return curr;
        return {
          ...curr,
          progress: curr.progress
            ? { ...curr.progress, isFavorite: res.isFavorite }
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
      });
      toast.info(res.isFavorite ? '已收藏到生词本' : '已取消收藏');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['deck-words'] }),
        queryClient.invalidateQueries({ queryKey: ['favorites'] }),
      ]);
    } catch {
      toast.error('收藏操作失败');
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 pt-6 sm:pt-9 space-y-10">
      {/* Section 1: Curated Decks */}
      <section>
        <div className="flex items-end justify-between gap-4 flex-wrap mb-5">
          <div>
            <p className="font-mono-num text-[11px] uppercase tracking-[0.14em] text-[var(--accent)]">
              CURATED DECKS · 精选词书
            </p>
            <h1 className="mt-1 font-serif-editorial text-2xl sm:text-3xl font-medium tracking-[-0.02em]">
              选择你的学习词书
            </h1>
          </div>

          <div className="flex items-center gap-3 flex-wrap">
            <button
              type="button"
              onClick={() => setCustomModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-medium shadow-xs transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>添加私人词条</span>
            </button>

            <button
              type="button"
              onClick={() => navigate('/')}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--accent)] hover:text-[var(--accent-hover)] transition-colors"
            >
              <span>返回今日学习</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {decksLoading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {[1, 2, 3].map((n) => (
              <div key={n} className="paper-card rounded-2xl p-6 h-52 animate-pulse" />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {decks.map((deck) => {
              const pct =
                deck.totalWords > 0
                  ? Math.min(100, Math.round((deck.learnedWords / deck.totalWords) * 100))
                  : 0;
              const isSelectedForBrowse =
                browsingScope === deck.id ||
                (browsingScope === 'active' && deck.isActive);

              return (
                <div
                  key={deck.id}
                  onClick={() => setBrowsingScope(deck.id)}
                  className={`paper-card rounded-2xl p-5 sm:p-6 flex flex-col justify-between cursor-pointer transition-all ${
                    deck.isActive
                      ? 'ring-1 ring-[var(--accent)]/45 border-[var(--accent)]/40'
                      : isSelectedForBrowse
                        ? 'border-[var(--border-strong)]'
                        : 'hover:border-[var(--border-strong)]'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-3">
                      <div className="flex items-center gap-1.5">
                        <span className="px-2 py-0.5 rounded-md bg-[var(--bg-subtle)] border border-[var(--border-hairline)] font-mono-num text-[11px] text-[var(--ink-secondary)]">
                          {deck.level}
                        </span>
                        <span className="text-[11px] text-[var(--ink-muted)]">
                          {deck.category}
                        </span>
                      </div>
                      {deck.isActive && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] text-[11px] font-medium">
                          <Check className="w-3 h-3" /> 当前在学
                        </span>
                      )}
                    </div>

                    <h2 className="font-serif-editorial text-xl font-medium text-[var(--ink-primary)] leading-snug">
                      {deck.title}
                    </h2>
                    <p className="text-xs text-[var(--accent)] mt-0.5">{deck.subtitle}</p>
                    <p className="mt-2.5 text-xs text-[var(--ink-secondary)] leading-relaxed line-clamp-2">
                      {deck.description}
                    </p>
                  </div>

                  <div className="mt-5 pt-4 border-t border-[var(--border-hairline)]">
                    <div className="flex items-center justify-between text-xs font-mono-num mb-1.5">
                      <span className="text-[var(--ink-secondary)]">
                        已学 {deck.learnedWords} / {deck.totalWords}
                      </span>
                      <span className="text-[var(--ink-muted)]">{pct}%</span>
                    </div>
                    <div className="h-[3px] rounded-full bg-[var(--border-hairline)] overflow-hidden">
                      <div
                        className="h-full bg-[var(--accent)] rounded-full transition-all"
                        style={{ width: `${pct}%` }}
                      />
                    </div>

                    <div className="mt-3.5 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-3 text-[11px] font-mono-num text-[var(--ink-muted)] whitespace-nowrap">
                        <span>掌握 {deck.masteredWords}</span>
                        <span>待复习 {deck.dueWords}</span>
                      </div>

                      {deck.isActive ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            navigate('/');
                          }}
                          className="text-xs font-medium text-[var(--accent)] hover:underline whitespace-nowrap shrink-0"
                        >
                          去学习
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={selectingDeckId === deck.id}
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleSelectDeck(deck);
                          }}
                          className="px-2.5 py-1 rounded-lg bg-[var(--bg-subtle)] hover:bg-[var(--accent)] hover:text-white border border-[var(--border-hairline)] text-xs font-medium text-[var(--ink-primary)] transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
                        >
                          {selectingDeckId === deck.id ? '切换中…' : '设为当前词书'}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Section 2: Vocabulary Browser & Favorites */}
      <section className="paper-card rounded-2xl p-5 sm:p-7">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-[var(--border-hairline)]">
          <div>
            <h2 className="font-serif-editorial text-xl sm:text-2xl font-medium">
              词库检索与生词本
            </h2>
            <p className="text-xs text-[var(--ink-muted)] mt-0.5">
              点击任意词条可展开完整例句、词源拆解与 FSRS 记忆参数
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <select
              aria-label="选择浏览词书范围"
              value={browsingScope === 'active' && activeDeck ? activeDeck.id : browsingScope}
              onChange={(e) => {
                setBrowsingScope(e.target.value);
                setLimit(60);
              }}
              className="px-3 py-2 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-hairline)] text-xs text-[var(--ink-primary)] focus:outline-none focus:border-[var(--accent)]"
            >
              {decks.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.title} ({d.totalWords})
                </option>
              ))}
              <option value="favorites">★ 我的全部收藏生词本</option>
            </select>

            <button
              type="button"
              onClick={() =>
                setBrowsingScope((prev) =>
                  prev === 'favorites' ? activeDeck?.id ?? 'active' : 'favorites'
                )
              }
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-medium transition-colors ${
                browsingScope === 'favorites'
                  ? 'bg-[var(--ochre-soft)] border-[var(--ochre)]/40 text-[var(--ochre)]'
                  : 'bg-[var(--bg-canvas)] border-[var(--border-hairline)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
              }`}
            >
              <Star className={`w-3.5 h-3.5 ${browsingScope === 'favorites' ? 'fill-current' : ''}`} />
              生词收藏本
            </button>

            {targetDeckId === 'deck-custom' && (
              <button
                type="button"
                onClick={() => setCustomModalOpen(true)}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-medium transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                添加词条
              </button>
            )}
          </div>
        </div>

        {/* Search & Filter Row */}
        <div className="mt-4 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-[var(--ink-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="搜索英文单词或中文释义…"
              className="w-full pl-9 pr-3.5 py-2 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-hairline)] focus:border-[var(--accent)] focus:outline-none text-sm text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)]"
            />
          </div>

          {browsingScope === 'favorites' ? (
            (favoritesData?.words.length ?? 0) > 0 && (
              <button
                type="button"
                onClick={() => navigate('/practice?source=favorites&mode=spelling')}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--accent-soft)] hover:bg-[var(--accent)] text-[var(--accent)] hover:text-white border border-[var(--accent)]/30 text-xs font-medium transition-colors shrink-0"
              >
                <Headphones className="w-3.5 h-3.5" />
                <span>去生词本听音 / 拼写专练</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )
          ) : (
            <div className="flex items-center gap-1.5 flex-wrap">
              {FILTER_OPTIONS.map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => {
                    setFilter(opt.key);
                    setLimit(60);
                  }}
                  className={`px-3 py-1.5 rounded-full text-xs transition-colors ${
                    filter === opt.key
                      ? 'bg-[var(--accent)] text-white font-medium'
                      : 'bg-[var(--bg-subtle)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Count Telemetry */}
        <div className="mt-4 flex items-center justify-between text-xs text-[var(--ink-muted)]">
          <span className="font-mono-num">
            共 {totalCount} 个匹配词条
          </span>
          <span className="inline-flex items-center gap-1">
            <BookOpen className="w-3.5 h-3.5" />
            点击词条查看详情
          </span>
        </div>

        {/* Word Rows */}
        <div className="mt-3 divide-y divide-[var(--border-hairline)] border-t border-[var(--border-hairline)]">
          {wordsLoading || favLoading ? (
            <div className="py-10 text-center text-sm text-[var(--ink-muted)]">正在检索词库…</div>
          ) : displayedWords.length === 0 ? (
            <div className="py-12 text-center space-y-2.5">
              <Sparkles className="w-5 h-5 mx-auto text-[var(--ink-muted)]" />
              <p className="text-sm text-[var(--ink-secondary)]">
                {targetDeckId === 'deck-custom' && !debouncedQuery
                  ? '你的私人词库还没有词条'
                  : '没有找到符合条件的词条'}
              </p>
              <p className="text-xs text-[var(--ink-muted)]">
                {targetDeckId === 'deck-custom' && !debouncedQuery
                  ? '阅读外刊、专业文献或追剧遇到的好词，都可以收入这里用 FSRS 复习'
                  : '尝试清除搜索关键词或切换筛选标签'}
              </p>
              {targetDeckId === 'deck-custom' && !debouncedQuery && (
                <div className="pt-1">
                  <button
                    type="button"
                    onClick={() => setCustomModalOpen(true)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-medium transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    添加第一个私人词条
                  </button>
                </div>
              )}
            </div>
          ) : (
            displayedWords.map((word) => {
              const status = getStatusPill(word);
              const isFav = word.progress?.isFavorite ?? false;
              const phonetic =
                accent === 'uk' ? word.phoneticUk || word.phoneticUs : word.phoneticUs || word.phoneticUk;

              return (
                <div
                  key={word.id}
                  onClick={() => setSelectedWord(word)}
                  className="group py-3.5 px-2 -mx-2 rounded-xl hover:bg-[var(--bg-subtle)]/75 transition-colors flex items-center justify-between gap-3 cursor-pointer"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline gap-2.5 flex-wrap">
                      <span className="font-serif-editorial text-[19px] font-medium text-[var(--ink-primary)] group-hover:text-[var(--accent)] transition-colors">
                        {word.word}
                      </span>
                      {phonetic && (
                        <span className="font-mono-num text-xs text-[var(--ink-muted)]">
                          {phonetic}
                        </span>
                      )}
                      <span className={`px-2 py-0.5 rounded-full text-[10.5px] font-medium ${status.cls}`}>
                        {status.label}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs sm:text-[13px] text-[var(--ink-secondary)] truncate">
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
                      className="p-2 rounded-lg text-[var(--ink-muted)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-surface)] transition-colors"
                      aria-label={`朗读 ${word.word}`}
                    >
                      <Volume2 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleToggleFavorite(word.id);
                      }}
                      className={`p-2 rounded-lg transition-colors ${
                        isFav
                          ? 'text-[var(--ochre)] bg-[var(--ochre-soft)]/70'
                          : 'text-[var(--ink-muted)] hover:text-[var(--ochre)] hover:bg-[var(--bg-surface)]'
                      }`}
                      aria-label={isFav ? '取消收藏' : '收藏'}
                    >
                      <Star className={`w-4 h-4 ${isFav ? 'fill-current' : ''}`} />
                    </button>
                    <ChevronRight className="w-4 h-4 text-[var(--ink-muted)] hidden sm:block" />
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Load More */}
        {browsingScope !== 'favorites' && totalCount > displayedWords.length && (
          <div className="mt-5 text-center">
            <button
              type="button"
              onClick={() => setLimit((prev) => prev + 60)}
              className="px-5 py-2 rounded-xl bg-[var(--bg-subtle)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-hairline)] text-xs font-medium text-[var(--ink-primary)] transition-colors"
            >
              加载更多词条（已显示 {displayedWords.length} / {totalCount}）
            </button>
          </div>
        )}
      </section>

      <WordDetailModal
        word={selectedWord}
        accent={accent}
        onClose={() => setSelectedWord(null)}
        onToggleFavorite={(id) => void handleToggleFavorite(id)}
        onWordUpdated={(updated) => setSelectedWord(updated)}
        onWordDeleted={() => setSelectedWord(null)}
      />

      <CustomWordModal
        open={customModalOpen}
        onClose={() => setCustomModalOpen(false)}
        onCreated={() => {
          setBrowsingScope('deck-custom');
          setSearchInput('');
          setDebouncedQuery('');
          setFilter('all');
        }}
      />
    </div>
  );
};
