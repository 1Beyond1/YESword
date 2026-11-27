import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Flame, Crown, Award, Users, BookCheck, Heart } from 'lucide-react';
import type {
  LeaderboardEntry,
  LeaderboardPeriod,
  LeaderboardResponse,
} from '@yesword/shared';
import { api } from '../lib/api';
import { toast } from '../store/useToastStore';

const PERIOD_TABS: { key: LeaderboardPeriod; label: string; desc: string }[] = [
  { key: 'today', label: '今日背词', desc: '按今日有效学习与复习词数排序' },
  { key: 'week', label: '本周精进', desc: '按近 7 日累计学习词数排序' },
  { key: 'streak', label: '连续打卡', desc: '按当前连续打卡天数排序' },
  { key: 'mastered', label: '累计掌握', desc: '按 FSRS 长期掌握词汇总量排序' },
];

const PODIUM_META: Record<
  1 | 2 | 3,
  { badge: string; border: string; accent: string; softBg: string }
> = {
  1: {
    badge: 'No. 1',
    border: 'border-[var(--ochre)]/40',
    accent: 'text-[var(--ochre)]',
    softBg: 'bg-[var(--ochre-soft)]',
  },
  2: {
    badge: 'No. 2',
    border: 'border-[var(--border-strong)]',
    accent: 'text-[var(--ink-secondary)]',
    softBg: 'bg-[var(--bg-subtle)]',
  },
  3: {
    badge: 'No. 3',
    border: 'border-[var(--accent)]/35',
    accent: 'text-[var(--accent)]',
    softBg: 'bg-[var(--accent-soft)]',
  },
};

export const LeaderboardPage: React.FC = () => {
  const queryClient = useQueryClient();
  const [period, setPeriod] = useState<LeaderboardPeriod>('today');
  const [cheeringUserId, setCheeringUserId] = useState<string | null>(null);

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['leaderboard', period],
    queryFn: () => api.getLeaderboard(period),
    staleTime: 25_000,
  });

  const handleToggleCheer = async (entry: LeaderboardEntry) => {
    if (entry.isCurrentUser || cheeringUserId === entry.userId) return;
    setCheeringUserId(entry.userId);

    const queryKey = ['leaderboard', period] as const;
    const previous = queryClient.getQueryData<LeaderboardResponse>(queryKey);
    const nextCheered = !entry.cheeredByMe;
    const nextCount = Math.max(0, entry.cheersCount + (nextCheered ? 1 : -1));

    // Optimistic cache update across current period
    queryClient.setQueryData<LeaderboardResponse>(queryKey, (old) => {
      if (!old) return old;
      const patchEntry = (item: LeaderboardEntry): LeaderboardEntry =>
        item.userId === entry.userId
          ? { ...item, cheeredByMe: nextCheered, cheersCount: nextCount }
          : item;
      return {
        ...old,
        entries: old.entries.map(patchEntry),
        currentUserRank: old.currentUserRank ? patchEntry(old.currentUserRank) : null,
      };
    });

    try {
      const res = await api.toggleCheer(entry.userId);
      queryClient.setQueryData<LeaderboardResponse>(queryKey, (old) => {
        if (!old) return old;
        const syncEntry = (item: LeaderboardEntry): LeaderboardEntry =>
          item.userId === res.targetUserId
            ? { ...item, cheeredByMe: res.cheeredByMe, cheersCount: res.cheersCount }
            : item;
        return {
          ...old,
          entries: old.entries.map(syncEntry),
          currentUserRank: old.currentUserRank ? syncEntry(old.currentUserRank) : null,
        };
      });
      if (res.cheeredByMe) {
        toast.info(`已为 ${entry.displayName} 送出一份加油`);
      }
    } catch {
      if (previous) {
        queryClient.setQueryData(queryKey, previous);
      }
      toast.error('加油操作失败，请稍后重试');
    } finally {
      setCheeringUserId(null);
    }
  };

  const entries: LeaderboardEntry[] = data?.entries ?? [];
  const top3 = entries.slice(0, 3);
  const currentTab = PERIOD_TABS.find((t) => t.key === period)!;

  // Natural DOM order [1st, 2nd, 3rd] for mobile stacking; sm:order-* arranges desktop podium as [2nd, 1st, 3rd]
  const podiumOrder: LeaderboardEntry[] = top3;

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 pt-6 sm:pt-9 space-y-6">
      {/* Header */}
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="font-mono-num text-[11px] uppercase tracking-[0.14em] text-[var(--accent)]">
            FELLOW LEARNERS · 好友共学
          </p>
          <h1 className="mt-1 font-serif-editorial text-2xl sm:text-3xl font-medium tracking-[-0.02em]">
            好友排行榜
          </h1>
          <p className="text-xs text-[var(--ink-secondary)] mt-1">{currentTab.desc}</p>
        </div>

        {/* Period Segmented Tabs */}
        <div className="inline-flex p-1 rounded-xl bg-[var(--bg-sidebar)] border border-[var(--border-hairline)] overflow-x-auto max-w-full">
          {PERIOD_TABS.map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setPeriod(tab.key)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-all ${
                period === tab.key
                  ? 'bg-[var(--bg-surface)] text-[var(--ink-primary)] shadow-xs'
                  : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </header>

      {/* Current User Rank Banner */}
      {data?.currentUserRank && (
        <div className="rounded-2xl bg-[var(--bg-sidebar)] border border-[var(--border-hairline)] px-5 py-4 flex items-center justify-between gap-4 flex-wrap">
          <div className="flex items-center gap-3">
            <div
              className="w-10 h-10 rounded-full flex items-center justify-center text-white text-sm font-medium shrink-0"
              style={{ backgroundColor: data.currentUserRank.avatarColor || '#D97757' }}
            >
              {data.currentUserRank.displayName.slice(0, 1).toUpperCase()}
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-sm font-medium text-[var(--ink-primary)]">
                  {data.currentUserRank.displayName}
                </span>
                <span className="px-2 py-0.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] font-mono-num text-[11px] font-medium">
                  当前第 {data.currentUserRank.rank} 名
                </span>
                {data.currentUserRank.cheersCount > 0 && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-[var(--accent)] font-mono-num text-[11px]">
                    <Heart className="w-3 h-3 fill-current" />
                    收到 {data.currentUserRank.cheersCount} 次加油
                  </span>
                )}
              </div>
              <p className="text-xs text-[var(--ink-muted)] mt-0.5">
                连续打卡 {data.currentUserRank.streakDays} 天 · 累计掌握{' '}
                {data.currentUserRank.totalMastered} 词
              </p>
            </div>
          </div>

          <div className="text-right font-mono-num">
            <span className="text-2xl font-medium text-[var(--ink-primary)]">
              {data.currentUserRank.score}
            </span>
            <span className="text-xs text-[var(--ink-secondary)] ml-1">
              {data.currentUserRank.unit}
            </span>
          </div>
        </div>
      )}

      {/* Loading */}
      {isLoading && (
        <div className="space-y-4 animate-pulse">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {[1, 2, 3].map((n) => (
              <div key={n} className="paper-card rounded-2xl p-6 h-44" />
            ))}
          </div>
          <div className="paper-card rounded-2xl p-6 h-60" />
        </div>
      )}

      {/* Error */}
      {isError && (
        <div className="paper-card rounded-2xl p-8 text-center space-y-3">
          <p className="text-sm text-[var(--ink-secondary)]">排行榜加载失败</p>
          <button
            type="button"
            onClick={() => void refetch()}
            className="px-4 py-2 rounded-xl bg-[var(--accent)] text-white text-sm"
          >
            重试
          </button>
        </div>
      )}

      {/* Empty */}
      {!isLoading && !isError && entries.length === 0 && (
        <div className="paper-card rounded-2xl p-10 text-center space-y-2">
          <Users className="w-6 h-6 mx-auto text-[var(--ink-muted)]" />
          <p className="font-serif-editorial text-xl">榜单虚位以待</p>
          <p className="text-xs text-[var(--ink-secondary)]">
            完成今日第一组背词，即可登上共学榜单
          </p>
        </div>
      )}

      {/* Editorial Top 3 Podium Cards */}
      {!isLoading && top3.length > 0 && (
        <section className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-end">
          {podiumOrder.map((entry) => {
            const rankKey = (entry.rank === 1 || entry.rank === 2 || entry.rank === 3
              ? entry.rank
              : 3) as 1 | 2 | 3;
            const meta = PODIUM_META[rankKey];
            const isFirst = entry.rank === 1;
            const responsiveOrderClass =
              top3.length === 3
                ? entry.rank === 1
                  ? 'sm:order-2 sm:-translate-y-2 sm:py-7'
                  : entry.rank === 2
                    ? 'sm:order-1'
                    : 'sm:order-3'
                : isFirst
                  ? 'sm:-translate-y-2 sm:py-7'
                  : '';

            return (
              <div
                key={entry.userId}
                className={`paper-card rounded-2xl p-5 sm:p-6 text-center transition-transform ${
                  meta.border
                } ${responsiveOrderClass} ${
                  entry.isCurrentUser ? 'ring-1 ring-[var(--accent)]/40' : ''
                }`}
              >
                <div className="flex items-center justify-center mb-3">
                  <span
                    className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full font-mono-num text-[11px] font-medium ${meta.softBg} ${meta.accent}`}
                  >
                    {isFirst ? <Crown className="w-3 h-3" /> : <Award className="w-3 h-3" />}
                    {meta.badge}
                  </span>
                </div>

                <div
                  className="w-13 h-13 mx-auto rounded-full flex items-center justify-center text-white font-serif-editorial text-xl font-medium shadow-xs"
                  style={{ backgroundColor: entry.avatarColor || '#D97757' }}
                >
                  {entry.displayName.slice(0, 1).toUpperCase()}
                </div>

                <div className="mt-3 flex items-center justify-center gap-1.5">
                  <h2 className="text-[15px] font-medium text-[var(--ink-primary)] truncate max-w-[140px]">
                    {entry.displayName}
                  </h2>
                  {entry.isCurrentUser && (
                    <span className="px-1.5 py-0.5 rounded bg-[var(--accent-soft)] text-[var(--accent)] text-[10px] font-medium">
                      我
                    </span>
                  )}
                </div>

                <p className="mt-1 text-xs text-[var(--ink-muted)] truncate min-h-[16px]">
                  {entry.bio || `@${entry.username}`}
                </p>

                <div className="mt-4 pt-3.5 border-t border-[var(--border-hairline)]">
                  <div className="font-mono-num text-2xl font-medium text-[var(--ink-primary)]">
                    {entry.score}
                    <span className="text-xs text-[var(--ink-secondary)] ml-1 font-normal">
                      {entry.unit}
                    </span>
                  </div>
                  <div className="mt-1.5 flex items-center justify-center gap-3 text-[11px] font-mono-num text-[var(--ink-muted)]">
                    <span className="inline-flex items-center gap-0.5">
                      <Flame className="w-3 h-3 text-[var(--accent)]" /> {entry.streakDays}天
                    </span>
                    <span className="inline-flex items-center gap-0.5">
                      <BookCheck className="w-3 h-3 text-[var(--sage)]" /> {entry.totalMastered}
                    </span>
                  </div>

                  {/* Restrained Friend Cheer Action */}
                  <div className="mt-3 flex justify-center">
                    {entry.isCurrentUser ? (
                      entry.cheersCount > 0 ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[var(--bg-subtle)] text-[11px] font-mono-num text-[var(--accent)]">
                          <Heart className="w-3 h-3 fill-current" />
                          {entry.cheersCount} 次加油
                        </span>
                      ) : (
                        <span className="h-[26px]" />
                      )
                    ) : (
                      <button
                        type="button"
                        disabled={cheeringUserId === entry.userId}
                        onClick={() => void handleToggleCheer(entry)}
                        title={entry.cheeredByMe ? '已送出加油，点击取消' : '给同路人加油'}
                        className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11.5px] border transition-all active:scale-95 ${
                          entry.cheeredByMe
                            ? 'bg-[var(--accent-soft)] border-[var(--accent)]/40 text-[var(--accent)] font-medium'
                            : 'bg-[var(--bg-canvas)] border-[var(--border-hairline)] text-[var(--ink-secondary)] hover:text-[var(--accent)] hover:border-[var(--accent)]/35 hover:bg-[var(--accent-soft)]/40'
                        }`}
                      >
                        <Heart
                          className={`w-3.5 h-3.5 transition-transform ${
                            entry.cheeredByMe ? 'fill-current scale-105' : ''
                          }`}
                        />
                        <span>{entry.cheeredByMe ? '已加油' : '加油'}</span>
                        {entry.cheersCount > 0 && (
                          <span className="font-mono-num">{entry.cheersCount}</span>
                        )}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </section>
      )}

      {/* Full Ranked List */}
      {!isLoading && entries.length > 0 && (
        <section className="paper-card rounded-2xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[var(--border-hairline)] flex items-center justify-between text-xs text-[var(--ink-muted)]">
            <span>完整榜单 · 共 {entries.length} 位同路人</span>
            {data?.updatedAt && (
              <span className="font-mono-num">
                更新于{' '}
                {new Date(data.updatedAt).toLocaleTimeString('zh-CN', {
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </span>
            )}
          </div>

          <div className="divide-y divide-[var(--border-hairline)]">
            {entries.map((entry) => (
              <div
                key={entry.userId}
                className={`px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 sm:gap-4 transition-colors ${
                  entry.isCurrentUser
                    ? 'bg-[var(--accent-soft)]/55'
                    : 'hover:bg-[var(--bg-subtle)]/60'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span
                    className={`w-6 sm:w-7 text-center font-mono-num text-sm shrink-0 ${
                      entry.rank <= 3
                        ? 'text-[var(--accent)] font-medium'
                        : 'text-[var(--ink-muted)]'
                    }`}
                  >
                    {entry.rank}
                  </span>

                  <div
                    className="w-9 h-9 rounded-full flex items-center justify-center text-white text-xs font-medium shrink-0"
                    style={{ backgroundColor: entry.avatarColor || '#D97757' }}
                  >
                    {entry.displayName.slice(0, 1).toUpperCase()}
                  </div>

                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium text-[var(--ink-primary)] truncate">
                        {entry.displayName}
                      </span>
                      {entry.isCurrentUser && (
                        <span className="px-1.5 py-0.5 rounded bg-[var(--accent)] text-white text-[10px] shrink-0">
                          我
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-[var(--ink-muted)] truncate">
                      {entry.bio || `@${entry.username}`}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2.5 sm:gap-4 shrink-0">
                  <div className="hidden md:flex items-center gap-3 text-xs font-mono-num text-[var(--ink-muted)]">
                    <span className="inline-flex items-center gap-1" title="连续打卡">
                      <Flame className="w-3.5 h-3.5 text-[var(--accent)]" />
                      {entry.streakDays}天
                    </span>
                    <span className="inline-flex items-center gap-1" title="累计掌握">
                      <BookCheck className="w-3.5 h-3.5 text-[var(--sage)]" />
                      {entry.totalMastered}
                    </span>
                  </div>

                  {/* Cheer Button (or received cheers on self) */}
                  {entry.isCurrentUser ? (
                    entry.cheersCount > 0 ? (
                      <span
                        title="收到的好友加油"
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-[11px] font-mono-num text-[var(--accent)]"
                      >
                        <Heart className="w-3 h-3 fill-current" />
                        {entry.cheersCount}
                      </span>
                    ) : null
                  ) : (
                    <button
                      type="button"
                      disabled={cheeringUserId === entry.userId}
                      onClick={() => void handleToggleCheer(entry)}
                      title={entry.cheeredByMe ? '已加油，点击取消' : '给 TA 加油'}
                      aria-label={`给 ${entry.displayName} 加油`}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs border transition-all active:scale-95 ${
                        entry.cheeredByMe
                          ? 'bg-[var(--accent-soft)] border-[var(--accent)]/40 text-[var(--accent)] font-medium'
                          : 'bg-[var(--bg-canvas)] border-[var(--border-hairline)] text-[var(--ink-secondary)] hover:text-[var(--accent)] hover:border-[var(--accent)]/35 hover:bg-[var(--accent-soft)]/40'
                      }`}
                    >
                      <Heart
                        className={`w-3.5 h-3.5 ${entry.cheeredByMe ? 'fill-current' : ''}`}
                      />
                      <span className="hidden sm:inline">
                        {entry.cheeredByMe ? '已加油' : '加油'}
                      </span>
                      {entry.cheersCount > 0 && (
                        <span className="font-mono-num text-[11px]">{entry.cheersCount}</span>
                      )}
                    </button>
                  )}

                  <div className="text-right font-mono-num min-w-[60px] sm:min-w-[70px]">
                    <span className="text-base font-medium text-[var(--ink-primary)]">
                      {entry.score}
                    </span>
                    <span className="text-xs text-[var(--ink-muted)] ml-1">{entry.unit}</span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};
