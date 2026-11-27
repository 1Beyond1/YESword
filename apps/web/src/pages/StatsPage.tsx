import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Flame, BookCheck, Sparkles, TrendingUp, Share2, Calendar, Clock } from 'lucide-react';
import { api } from '../lib/api';
import { useAuthStore } from '../store/useAuthStore';
import { useTheme } from '../lib/theme';
import { Heatmap } from '../components/Heatmap';
import { SharePosterModal } from '../components/SharePosterModal';

export const StatsPage: React.FC = () => {
  const user = useAuthStore((s) => s.user);
  const { isDark } = useTheme();
  const [posterOpen, setPosterOpen] = useState(false);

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
      bgSoft: 'var(--sage-soft)',
    },
    {
      key: 'review',
      label: '复习巩固中',
      desc: '已进入长期复习队列',
      count: mb.reviewCount,
      pct: Math.round((mb.reviewCount / mbTotal) * 100),
      color: 'var(--accent)',
      bgSoft: 'var(--accent-soft)',
    },
    {
      key: 'learning',
      label: '初学记忆中',
      desc: '短期强化阶段',
      count: mb.learningCount,
      pct: Math.round((mb.learningCount / mbTotal) * 100),
      color: 'var(--ochre)',
      bgSoft: 'var(--ochre-soft)',
    },
    {
      key: 'new',
      label: '待学习',
      desc: '尚未开启的新词',
      count: mb.newCount,
      pct: Math.round((mb.newCount / mbTotal) * 100),
      color: isDark ? '#403D37' : '#DCD8CC',
      bgSoft: 'var(--bg-subtle)',
    },
  ];

  const todayGoalPct =
    stats.dailyGoalTarget > 0
      ? Math.min(100, Math.round((stats.todayReviewed / stats.dailyGoalTarget) * 100))
      : 0;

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
          <span className="text-xs text-[var(--ink-muted)]">每日点滴皆有回响</span>
        </div>

        <Heatmap days={stats.heatmap} isDark={isDark} />
      </section>

      {/* Bottom 2-Column Analytics: 7-Day Forecast & Mastery Breakdown */}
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
    </div>
  );
};
