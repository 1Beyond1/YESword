import React, { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Flame,
  BookCheck,
  Sparkles,
  TrendingUp,
  Share2,
  Calendar,
  Clock,
  Sunrise,
  Sun,
  Moon,
  History,
  ChevronRight,
  Loader2,
} from 'lucide-react';
import type { RatingKey, StudyMode, StudyWordItem } from '@yesword/shared';
import { api } from '../lib/api';
import { stripLeadingPos } from '../lib/wordMatch';
import { useAuthStore } from '../store/useAuthStore';
import { useTheme } from '../lib/theme';
import { toast } from '../store/useToastStore';
import { Heatmap } from '../components/Heatmap';
import { SharePosterModal } from '../components/SharePosterModal';
import { WordDetailModal } from '../components/WordDetailModal';

const RATING_BADGES: Record<RatingKey, { label: string; cls: string }> = {
  easy: { label: '很熟', cls: 'bg-[var(--accent-soft)] text-[var(--accent)]' },
  good: { label: '认识', cls: 'bg-[var(--sage-soft)] text-[var(--sage)]' },
  hard: { label: '模糊', cls: 'bg-[var(--ochre-soft)] text-[var(--ochre)]' },
  again: { label: '重来', cls: 'bg-[var(--clay-soft)] text-[var(--clay)]' },
};

const MODE_LABELS: Record<StudyMode, string> = {
  card: '词卡',
  spelling: '拼写',
  listening: '听音',
};

function formatRelativeTime(iso: string): string {
  const ts = new Date(iso).getTime();
  if (Number.isNaN(ts)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return '刚刚';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} 分钟前`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour} 小时前`;
  const diffDay = Math.floor(diffHour / 24);
  if (diffDay === 1) return '昨天';
  if (diffDay < 7) return `${diffDay} 天前`;
  const d = new Date(ts);
  return `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export const StatsPage: React.FC = () => {
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const accent = user?.settings?.accent ?? 'us';
  const { isDark } = useTheme();

  const [posterOpen, setPosterOpen] = useState(false);
  const [hoveredHour, setHoveredHour] = useState<number | null>(null);
  const [selectedWord, setSelectedWord] = useState<StudyWordItem | null>(null);
  const [loadingWordId, setLoadingWordId] = useState<string | null>(null);

  const { data: stats, isLoading, isError, refetch } = useQuery({
    queryKey: ['stats-overview'],
    queryFn: api.getStatsOverview,
    staleTime: 20_000,
  });

  const { data: decksData } = useQuery({
    queryKey: ['decks'],
    queryFn: api.getDecks,
    staleTime: 60_000,
  });

  const activeDeckTitle =
    decksData?.decks.find((d) => d.isActive || d.id === user?.activeDeckId)?.title ??
    'FSRS 深度记忆词书';

  // Normalize 24 hourly buckets and compute rhythm persona
  const hourlyStats = useMemo(() => {
    const counts = Array.from({ length: 24 }, () => 0);
    for (const b of stats?.hourlyDistribution ?? []) {
      if (b.hour >= 0 && b.hour < 24) {
        counts[b.hour] = b.count;
      }
    }
    const maxCount = Math.max(1, ...counts);
    const total = counts.reduce((acc, c) => acc + c, 0);

    let morning = 0; // 5..10
    let midday = 0; // 11..17
    let evening = 0; // 18..23 & 0..4
    for (let h = 0; h < 24; h += 1) {
      if (h >= 5 && h <= 10) morning += counts[h];
      else if (h >= 11 && h <= 17) midday += counts[h];
      else evening += counts[h];
    }

    let persona: {
      label: string;
      desc: string;
      icon: 'morning' | 'midday' | 'evening';
    } = {
      label: '静候启程',
      desc: '完成几轮背词后，这里将描绘你的专注黄金时段',
      icon: 'morning',
    };

    if (total > 0) {
      if (morning >= midday && morning >= evening) {
        persona = {
          label: '清晨书房派',
          desc: '偏爱在 05:00–10:59 晨光中唤醒记忆',
          icon: 'morning',
        };
      } else if (midday >= morning && midday >= evening) {
        persona = {
          label: '午间精进派',
          desc: '习惯在 11:00–17:59 白昼缝隙稳步推进',
          icon: 'midday',
        };
      } else {
        persona = {
          label: '深夜沉浸派',
          desc: '常在 18:00–04:59 静谧夜色里深度消化',
          icon: 'evening',
        };
      }
    }

    let peakHour = 0;
    for (let h = 1; h < 24; h += 1) {
      if (counts[h] > counts[peakHour]) peakHour = h;
    }

    return { counts, maxCount, total, persona, peakHour };
  }, [stats?.hourlyDistribution]);

  const handleOpenRecentWord = async (wordId: string) => {
    if (loadingWordId) return;
    setLoadingWordId(wordId);
    try {
      const res = await api.getWordById(wordId);
      setSelectedWord(res.word);
    } catch {
      toast.error('无法加载该词条详情');
    } finally {
      setLoadingWordId(null);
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
      void queryClient.invalidateQueries({ queryKey: ['favorites'] });
    } catch {
      toast.error('收藏操作失败');
    }
  };

  if (isLoading) {
    return (
      <div className="max-w-5xl mx-auto px-4 sm:px-6 pt-6 sm:pt-9 space-y-6 animate-pulse">
        <div className="h-9 w-48 rounded-lg bg-[var(--bg-sidebar)]" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="paper-card rounded-2xl p-5 h-28" />
          ))}
        </div>
        <div className="paper-card rounded-2xl p-6 h-56" />
      </div>
    );
  }

  if (isError || !stats) {
    return (
      <div className="max-w-xl mx-auto px-4 pt-16 text-center">
        <div className="paper-card rounded-2xl p-8 space-y-3">
          <p className="font-serif-editorial text-xl">暂时无法读取统计数据</p>
          <button
            type="button"
            onClick={() => void refetch()}
            className="px-4 py-2 rounded-xl bg-[var(--accent)] text-white text-sm"
          >
            重新加载
          </button>
        </div>
      </div>
    );
  }

  const maxDue = Math.max(1, ...stats.forecast.map((f) => f.dueCount));
  const mb = stats.masteryBreakdown;
  const mbTotal = Math.max(
    1,
    mb.masteredCount + mb.reviewCount + mb.learningCount + mb.newCount
  );

  const breakdownSegments = [
    {
      key: 'mastered',
      label: '已掌握',
      desc: 'FSRS 稳定度 ≥ 14 天',
      count: mb.masteredCount,
      pct: Math.round((mb.masteredCount / mbTotal) * 100),
      color: 'var(--sage)',
    },
    {
      key: 'review',
      label: '复习巩固中',
      desc: '已进入长期复习队列',
      count: mb.reviewCount,
      pct: Math.round((mb.reviewCount / mbTotal) * 100),
      color: 'var(--accent)',
    },
    {
      key: 'learning',
      label: '初学记忆中',
      desc: '短期强化阶段',
      count: mb.learningCount,
      pct: Math.round((mb.learningCount / mbTotal) * 100),
      color: 'var(--ochre)',
    },
    {
      key: 'new',
      label: '待学习',
      desc: '尚未开启的新词',
      count: mb.newCount,
      pct: Math.round((mb.newCount / mbTotal) * 100),
      color: isDark ? '#403D37' : '#DCD8CC',
    },
  ];

  const rb = stats.ratingBreakdown ?? { again: 0, hard: 0, good: 0, easy: 0 };
  const rbTotal = rb.easy + rb.good + rb.hard + rb.again;
  const ratingRows = [
    {
      key: 'easy' as const,
      label: '很熟',
      desc: '脱口而出',
      count: rb.easy,
      pct: rbTotal > 0 ? Math.round((rb.easy / rbTotal) * 100) : 0,
      color: 'var(--accent)',
    },
    {
      key: 'good' as const,
      label: '认识',
      desc: '顺利回忆',
      count: rb.good,
      pct: rbTotal > 0 ? Math.round((rb.good / rbTotal) * 100) : 0,
      color: 'var(--sage)',
    },
    {
      key: 'hard' as const,
      label: '模糊',
      desc: '需要片刻回想',
      count: rb.hard,
      pct: rbTotal > 0 ? Math.round((rb.hard / rbTotal) * 100) : 0,
      color: 'var(--ochre)',
    },
    {
      key: 'again' as const,
      label: '重来',
      desc: '本轮再巩固',
      count: rb.again,
      pct: rbTotal > 0 ? Math.round((rb.again / rbTotal) * 100) : 0,
      color: 'var(--clay)',
    },
  ];

  const todayGoalPct =
    stats.dailyGoalTarget > 0
      ? Math.min(100, Math.round((stats.todayReviewed / stats.dailyGoalTarget) * 100))
      : 0;

  const PersonaIcon =
    hourlyStats.persona.icon === 'morning'
      ? Sunrise
      : hourlyStats.persona.icon === 'midday'
        ? Sun
        : Moon;

  const inspectedHour = hoveredHour ?? (hourlyStats.total > 0 ? hourlyStats.peakHour : null);

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 pt-6 sm:pt-9 space-y-6">
      {/* Header */}
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="font-mono-num text-[11px] uppercase tracking-[0.14em] text-[var(--accent)]">
            LEARNING TELEMETRY · 记忆沉淀
          </p>
          <h1 className="mt-1 font-serif-editorial text-2xl sm:text-3xl font-medium tracking-[-0.02em]">
            学习统计与 FSRS 预测
          </h1>
        </div>

        <button
          type="button"
          onClick={() => setPosterOpen(true)}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-sm font-medium shadow-xs transition-colors"
        >
          <Share2 className="w-4 h-4" />
          生成打卡分享海报
        </button>
      </header>

      {/* 4 Minimalist Editorial KPI Cards */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">
        <div className="paper-card rounded-2xl p-5">
          <div className="flex items-center justify-between text-xs text-[var(--ink-muted)]">
            <span>连续打卡天数</span>
            <Flame className="w-4 h-4 text-[var(--accent)]" />
          </div>
          <div className="mt-3 flex items-baseline gap-1.5">
            <span className="font-serif-editorial text-4xl font-medium text-[var(--ink-primary)] font-mono-num">
              {stats.streakDays}
            </span>
            <span className="text-xs text-[var(--ink-secondary)]">天</span>
          </div>
          <div className="mt-2 text-[11.5px] text-[var(--ink-muted)] font-mono-num">
            最长连续 {stats.longestStreak} 天 · 累计 {stats.totalCheckInDays} 天
          </div>
        </div>

        <div className="paper-card rounded-2xl p-5">
          <div className="flex items-center justify-between text-xs text-[var(--ink-muted)]">
            <span>今日已复习</span>
            <Clock className="w-4 h-4 text-[var(--ochre)]" />
          </div>
          <div className="mt-3 flex items-baseline gap-1.5">
            <span className="font-serif-editorial text-4xl font-medium text-[var(--ink-primary)] font-mono-num">
              {stats.todayReviewed}
            </span>
            <span className="text-xs text-[var(--ink-secondary)]">词</span>
          </div>
          <div className="mt-2 flex items-center justify-between text-[11.5px] text-[var(--ink-muted)] font-mono-num">
            <span>
              新词 {stats.todayNewLearned} · {stats.todayMinutes} 分钟
            </span>
            <span className="text-[var(--accent)]">{todayGoalPct}%</span>
          </div>
        </div>

        <div className="paper-card rounded-2xl p-5">
          <div className="flex items-center justify-between text-xs text-[var(--ink-muted)]">
            <span>累计掌握词汇</span>
            <BookCheck className="w-4 h-4 text-[var(--sage)]" />
          </div>
          <div className="mt-3 flex items-baseline gap-1.5">
            <span className="font-serif-editorial text-4xl font-medium text-[var(--ink-primary)] font-mono-num">
              {stats.totalMastered}
            </span>
            <span className="text-xs text-[var(--ink-secondary)]">词</span>
          </div>
          <div className="mt-2 text-[11.5px] text-[var(--ink-muted)] font-mono-num">
            累计涉猎 {stats.totalLearned} 词
          </div>
        </div>

        <div className="paper-card rounded-2xl p-5">
          <div className="flex items-center justify-between text-xs text-[var(--ink-muted)]">
            <span>记忆保持率</span>
            <TrendingUp className="w-4 h-4 text-[var(--sage)]" />
          </div>
          <div className="mt-3 flex items-baseline gap-1">
            <span className="font-serif-editorial text-4xl font-medium text-[var(--ink-primary)] font-mono-num">
              {stats.retentionRate}
            </span>
            <span className="text-sm font-mono-num text-[var(--sage)]">%</span>
          </div>
          <div className="mt-2 text-[11.5px] text-[var(--ink-muted)] font-mono-num">
            累计 {stats.totalReviews} 次有效回忆
          </div>
        </div>
      </section>

      {/* 16-Week Warm Terracotta Heatmap */}
      <section className="paper-card rounded-2xl p-5 sm:p-7">
        <div className="flex items-center justify-between gap-2 mb-5">
          <div className="flex items-center gap-2">
            <Calendar className="w-4 h-4 text-[var(--accent)]" />
            <h2 className="font-serif-editorial text-lg sm:text-xl font-medium">
              16 周记忆热力图
            </h2>
          </div>
          <span className="text-xs text-[var(--ink-muted)]">轻触或悬停查看当日详情</span>
        </div>

        <Heatmap days={stats.heatmap} isDark={isDark} />
      </section>

      {/* 7-Day Forecast & Mastery Breakdown */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* 7-Day FSRS Review Forecast */}
        <div className="paper-card rounded-2xl p-5 sm:p-7 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-1">
              <h2 className="font-serif-editorial text-lg sm:text-xl font-medium">
                未来 7 日 FSRS 复习预测
              </h2>
              <span className="font-mono-num text-[11px] text-[var(--ink-muted)]">DUE FORECAST</span>
            </div>
            <p className="text-xs text-[var(--ink-secondary)]">
              算法预估每日即将到期唤醒的词条数，帮你从容安排节奏
            </p>
          </div>

          <div className="mt-7 grid grid-cols-7 gap-2 sm:gap-3 items-end h-44 pt-4">
            {stats.forecast.map((day, idx) => {
              const barPct =
                day.dueCount === 0
                  ? 4
                  : Math.max(12, Math.round((day.dueCount / maxDue) * 100));
              const isToday = idx === 0;
              return (
                <div key={day.date} className="flex flex-col items-center h-full justify-end gap-2">
                  <span
                    className={`font-mono-num text-[11.5px] ${
                      isToday ? 'text-[var(--accent)] font-medium' : 'text-[var(--ink-secondary)]'
                    }`}
                  >
                    {day.dueCount}
                  </span>
                  <div className="w-full flex-1 flex items-end justify-center">
                    <div
                      className="w-full max-w-[34px] rounded-t-lg transition-all duration-300"
                      style={{
                        height: `${barPct}%`,
                        backgroundColor: isToday
                          ? 'var(--accent)'
                          : day.dueCount > 0
                            ? isDark
                              ? 'rgba(222, 132, 101, 0.36)'
                              : 'rgba(217, 119, 87, 0.32)'
                            : 'var(--border-hairline)',
                      }}
                    />
                  </div>
                  <span
                    className={`text-[11px] font-mono-num ${
                      isToday ? 'text-[var(--ink-primary)] font-medium' : 'text-[var(--ink-muted)]'
                    }`}
                  >
                    {day.label}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Mastery Breakdown */}
        <div className="paper-card rounded-2xl p-5 sm:p-7 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-1">
              <h2 className="font-serif-editorial text-lg sm:text-xl font-medium">
                词汇掌握度分布
              </h2>
              <span className="font-mono-num text-[11px] text-[var(--ink-muted)]">
                共 {mb.masteredCount + mb.reviewCount + mb.learningCount + mb.newCount} 词
              </span>
            </div>
            <p className="text-xs text-[var(--ink-secondary)]">
              当前词书各记忆阶段分布情况
            </p>

            {/* Stacked Horizontal Bar */}
            <div className="mt-6 h-3.5 w-full rounded-full overflow-hidden flex bg-[var(--bg-subtle)] gap-[2px]">
              {breakdownSegments.map((seg) =>
                seg.count > 0 ? (
                  <div
                    key={seg.key}
                    style={{
                      width: `${Math.max(2, (seg.count / mbTotal) * 100)}%`,
                      backgroundColor: seg.color,
                    }}
                    title={`${seg.label}: ${seg.count} 词 (${seg.pct}%)`}
                    className="h-full first:rounded-l-full last:rounded-r-full transition-all"
                  />
                ) : null
              )}
            </div>
          </div>

          <div className="mt-6 space-y-2.5">
            {breakdownSegments.map((seg) => (
              <div
                key={seg.key}
                className="flex items-center justify-between gap-3 py-1.5 border-b border-[var(--border-hairline)] last:border-b-0"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: seg.color }}
                  />
                  <div className="min-w-0">
                    <span className="text-sm text-[var(--ink-primary)] font-medium">
                      {seg.label}
                    </span>
                    <span className="text-xs text-[var(--ink-muted)] ml-2 hidden sm:inline">
                      {seg.desc}
                    </span>
                  </div>
                </div>
                <div className="flex items-baseline gap-2 shrink-0 font-mono-num">
                  <span className="text-sm font-medium text-[var(--ink-primary)]">
                    {seg.count}
                  </span>
                  <span className="text-xs text-[var(--ink-muted)] w-9 text-right">
                    {seg.pct}%
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Rhythm Insights: 24-Hour Spectrum & 30-Day Rating Feel */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Left: 24-Hour Active Distribution */}
        <div className="paper-card rounded-2xl p-5 sm:p-7 flex flex-col justify-between">
          <div>
            <div className="flex items-start justify-between gap-3 flex-wrap">
              <div>
                <h2 className="font-serif-editorial text-lg sm:text-xl font-medium">
                  学习节律画像
                </h2>
                <p className="text-xs text-[var(--ink-secondary)] mt-0.5">
                  {hourlyStats.persona.desc}
                </p>
              </div>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] text-xs font-medium shrink-0">
                <PersonaIcon className="w-3.5 h-3.5" />
                {hourlyStats.persona.label}
              </span>
            </div>

            <div className="mt-4 flex items-center justify-between text-[11px] font-mono-num text-[var(--ink-muted)]">
              <span>
                {inspectedHour !== null
                  ? `${String(inspectedHour).padStart(2, '0')}:00 — ${String(inspectedHour).padStart(2, '0')}:59 · ${hourlyStats.counts[inspectedHour]} 次复习`
                  : '24 小时分布'}
              </span>
              <span>{stats.timezone || 'Asia/Shanghai'}</span>
            </div>
          </div>

          <div className="mt-4">
            <div
              className="grid grid-cols-24 gap-[3px] items-end h-32 pt-2"
              onMouseLeave={() => setHoveredHour(null)}
            >
              {hourlyStats.counts.map((cnt, hr) => {
                const heightPct =
                  cnt === 0 ? 5 : Math.max(14, Math.round((cnt / hourlyStats.maxCount) * 100));
                const isPeak = hourlyStats.total > 0 && hr === hourlyStats.peakHour;
                const isHovered = hoveredHour === hr;
                return (
                  <button
                    key={hr}
                    type="button"
                    onMouseEnter={() => setHoveredHour(hr)}
                    onFocus={() => setHoveredHour(hr)}
                    onClick={() => setHoveredHour(hr)}
                    aria-label={`${String(hr).padStart(2, '0')}点: ${cnt}次复习`}
                    className="h-full flex items-end justify-center group focus:outline-none"
                  >
                    <div
                      className="w-full rounded-t-[3px] transition-all duration-150"
                      style={{
                        height: `${heightPct}%`,
                        backgroundColor:
                          isHovered || isPeak
                            ? 'var(--accent)'
                            : cnt > 0
                              ? isDark
                                ? 'rgba(222, 132, 101, 0.4)'
                                : 'rgba(217, 119, 87, 0.36)'
                              : 'var(--border-hairline)',
                      }}
                    />
                  </button>
                );
              })}
            </div>

            <div className="mt-2 flex items-center justify-between font-mono-num text-[10.5px] text-[var(--ink-muted)]">
              <span>00:00</span>
              <span>06:00</span>
              <span>12:00</span>
              <span>18:00</span>
              <span>23:00</span>
            </div>
          </div>
        </div>

        {/* Right: 30-Day Memory Feel (Rating Breakdown) */}
        <div className="paper-card rounded-2xl p-5 sm:p-7 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-1">
              <h2 className="font-serif-editorial text-lg sm:text-xl font-medium">
                近 30 日记忆手感分布
              </h2>
              <span className="font-mono-num text-[11px] text-[var(--ink-muted)]">
                共 {rbTotal} 次评价
              </span>
            </div>
            <p className="text-xs text-[var(--ink-secondary)]">
              从每次回忆的主观反馈，观察词汇内化的流畅度
            </p>
          </div>

          <div className="mt-5 space-y-3.5">
            {ratingRows.map((row) => (
              <div key={row.key} className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <div className="flex items-baseline gap-2">
                    <span className="font-medium text-[var(--ink-primary)]">{row.label}</span>
                    <span className="text-[11px] text-[var(--ink-muted)]">{row.desc}</span>
                  </div>
                  <div className="font-mono-num flex items-baseline gap-2">
                    <span className="text-[var(--ink-primary)] font-medium">{row.count}</span>
                    <span className="text-[var(--ink-muted)] w-9 text-right">{row.pct}%</span>
                  </div>
                </div>
                <div className="h-2 rounded-full bg-[var(--bg-subtle)] overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{
                      width: `${row.count > 0 ? Math.max(3, row.pct) : 0}%`,
                      backgroundColor: row.color,
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Recent Review Trail */}
      <section className="paper-card rounded-2xl p-5 sm:p-7">
        <div className="flex items-center justify-between gap-2 mb-4">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-[var(--accent)]" />
            <h2 className="font-serif-editorial text-lg sm:text-xl font-medium">
              最近复习足迹
            </h2>
          </div>
          <span className="text-xs text-[var(--ink-muted)]">点击词条随时回看详情</span>
        </div>

        {!stats.recentReviews || stats.recentReviews.length === 0 ? (
          <div className="py-8 text-center text-xs text-[var(--ink-muted)]">
            还没有复习足迹，完成一组学习后这里将按时间顺序记录你刚走过的词条
          </div>
        ) : (
          <div className="divide-y divide-[var(--border-hairline)]">
            {stats.recentReviews.map((item) => {
              const ratingBadge = RATING_BADGES[item.rating] ?? RATING_BADGES.good;
              const isLoadingThis = loadingWordId === item.wordId;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => void handleOpenRecentWord(item.wordId)}
                  className="w-full py-3 px-2 -mx-2 rounded-xl hover:bg-[var(--bg-subtle)]/75 transition-colors flex items-center justify-between gap-3 text-left group"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline gap-2 flex-wrap">
                      <span className="font-serif-editorial text-[17.5px] font-medium text-[var(--ink-primary)] group-hover:text-[var(--accent)] transition-colors">
                        {item.word}
                      </span>
                      {item.pos && (
                        <span className="font-serif-editorial italic text-xs text-[var(--ink-muted)]">
                          {item.pos}
                        </span>
                      )}
                      <span className="text-xs text-[var(--ink-secondary)] truncate">
                        {stripLeadingPos(item.meaningZh, item.pos)}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <span className={`px-2 py-0.5 rounded-full text-[10.5px] font-medium ${ratingBadge.cls}`}>
                      {ratingBadge.label}
                    </span>
                    <span className="hidden sm:inline-block px-2 py-0.5 rounded-md bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-[10.5px] text-[var(--ink-muted)]">
                      {MODE_LABELS[item.mode] ?? '词卡'}
                    </span>
                    <span className="font-mono-num text-[11px] text-[var(--ink-muted)] min-w-[54px] text-right">
                      {formatRelativeTime(item.reviewedAt)}
                    </span>
                    {isLoadingThis ? (
                      <Loader2 className="w-3.5 h-3.5 text-[var(--accent)] animate-spin" />
                    ) : (
                      <ChevronRight className="w-3.5 h-3.5 text-[var(--ink-muted)] group-hover:translate-x-0.5 transition-transform" />
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Editorial Quote Footer */}
      {stats.recentQuote && (
        <section className="rounded-2xl bg-[var(--bg-sidebar)] border border-[var(--border-hairline)] px-6 py-5 flex items-start gap-4">
          <Sparkles className="w-4 h-4 text-[var(--accent)] shrink-0 mt-1" />
          <div>
            <p className="font-serif-editorial italic text-[16px] text-[var(--ink-primary)] leading-relaxed">
              “{stats.recentQuote.en}”
            </p>
            <p className="mt-1 text-xs text-[var(--ink-secondary)]">
              {stats.recentQuote.zh}{' '}
              <span className="font-mono-num text-[var(--ink-muted)] ml-1">
                — {stats.recentQuote.author}
              </span>
            </p>
          </div>
        </section>
      )}

      <SharePosterModal
        open={posterOpen}
        onClose={() => setPosterOpen(false)}
        stats={stats}
        user={user}
        deckTitle={activeDeckTitle}
      />

      <WordDetailModal
        word={selectedWord}
        accent={accent}
        onClose={() => setSelectedWord(null)}
        onToggleFavorite={(id) => void handleToggleFavorite(id)}
        onWordUpdated={(updated) => setSelectedWord(updated)}
        onWordDeleted={() => {
          setSelectedWord(null);
          void refetch();
        }}
      />
    </div>
  );
};
