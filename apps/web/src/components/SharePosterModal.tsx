import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { X, Download, Copy, Check, Sun, Moon } from 'lucide-react';
import type { StatsOverviewResponse, UserProfile } from '@yesword/shared';
import { toast } from '../store/useToastStore';

interface SharePosterModalProps {
  open: boolean;
  onClose: () => void;
  stats: StatsOverviewResponse | null;
  user: UserProfile | null;
  deckTitle?: string;
}

type PosterTheme = 'light' | 'dark';

const POSTER_W = 1080;
const POSTER_H = 1440;

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const isCJK = /[\u4e00-\u9fa5]/.test(text);
  const tokens = isCJK ? Array.from(text) : text.split(/\s+/);
  const joiner = isCJK ? '' : ' ';

  const lines: string[] = [];
  let current = '';

  for (const token of tokens) {
    const test = current ? `${current}${joiner}${token}` : token;
    if (ctx.measureText(test).width > maxWidth && current) {
      lines.push(current);
      current = token;
    } else {
      current = test;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function drawPoster(
  canvas: HTMLCanvasElement,
  stats: StatsOverviewResponse,
  user: UserProfile | null,
  deckTitle: string,
  theme: PosterTheme
) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  canvas.width = POSTER_W;
  canvas.height = POSTER_H;

  const isDark = theme === 'dark';
  const colors = isDark
    ? {
        bg: '#1A1917',
        card: '#23221E',
        subtle: '#2B2924',
        border: 'rgba(250, 249, 245, 0.11)',
        ink: '#F3F1EA',
        secondary: '#A19C92',
        muted: '#7B766D',
        accent: '#DE8465',
        accentSoft: 'rgba(222, 132, 101, 0.16)',
        heat: ['#2F2D28', '#52382E', '#7E4C3B', '#B06148', '#DE8465'],
      }
    : {
        bg: '#FAF9F5',
        card: '#FFFFFF',
        subtle: '#F0EEE6',
        border: 'rgba(31, 30, 29, 0.10)',
        ink: '#1F1E1D',
        secondary: '#6B6862',
        muted: '#8F8B83',
        accent: '#D97757',
        accentSoft: 'rgba(217, 119, 87, 0.11)',
        heat: ['#ECE9DF', '#F1D4C6', '#E7AE97', '#DE8F72', '#D97757'],
      };

  const serifFont = '"Newsreader", Georgia, "Songti SC", serif';
  const sansFont = '"Inter", -apple-system, "PingFang SC", sans-serif';
  const monoFont = '"JetBrains Mono", ui-monospace, monospace';

  // Background
  ctx.fillStyle = colors.bg;
  ctx.fillRect(0, 0, POSTER_W, POSTER_H);

  // Subtle top warm oat editorial band
  ctx.fillStyle = colors.subtle;
  ctx.fillRect(0, 0, POSTER_W, 176);

  // Outer editorial hairline frame
  ctx.strokeStyle = colors.border;
  ctx.lineWidth = 2;
  drawRoundedRect(ctx, 48, 48, POSTER_W - 96, POSTER_H - 96, 28);
  ctx.stroke();

  // Brand Mark (matching YESword editorial serif Y + terracotta bookmark ribbon)
  const markX = 92;
  const markY = 82;
  ctx.save();
  drawRoundedRect(ctx, markX, markY, 48, 48, 11);
  ctx.fillStyle = isDark ? '#F5F3EE' : '#F5F3EE';
  ctx.fill();
  ctx.strokeStyle = colors.border;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = '#1F1E1C';
  ctx.font = `500 31px ${serifFont}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('Y', markX + 23, markY + 26);

  ctx.fillStyle = '#CE6F4D';
  ctx.beginPath();
  ctx.moveTo(markX + 34, markY + 11);
  ctx.lineTo(markX + 39, markY + 11);
  ctx.lineTo(markX + 39, markY + 19);
  ctx.lineTo(markX + 36.5, markY + 16.5);
  ctx.lineTo(markX + 34, markY + 19);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  ctx.textAlign = 'left';

  // Brand Title
  ctx.fillStyle = colors.ink;
  ctx.font = `500 38px ${serifFont}`;
  ctx.textBaseline = 'middle';
  ctx.fillText('YESword', 156, 107);

  // Date Stamp
  const now = new Date();
  const dateText = `${now.getFullYear()} · ${String(now.getMonth() + 1).padStart(2, '0')} · ${String(now.getDate()).padStart(2, '0')}`;
  ctx.fillStyle = colors.secondary;
  ctx.font = `400 22px ${monoFont}`;
  ctx.textAlign = 'right';
  ctx.fillText(dateText, POSTER_W - 96, 108);
  ctx.textAlign = 'left';

  // Hairline divider under top band
  ctx.strokeStyle = colors.border;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(48, 176);
  ctx.lineTo(POSTER_W - 48, 176);
  ctx.stroke();

  // Editorial Tag
  ctx.fillStyle = colors.accent;
  ctx.font = `500 20px ${monoFont}`;
  ctx.fillText('DAILY LEARNING JOURNAL  ·  今日学习打卡', 96, 248);

  // User Greeting & Active Deck
  const displayName = user?.displayName || user?.username || 'YESword Learner';
  ctx.fillStyle = colors.ink;
  ctx.font = `500 42px ${sansFont}`;
  ctx.fillText(displayName, 96, 308);

  ctx.fillStyle = colors.secondary;
  ctx.font = `400 24px ${sansFont}`;
  ctx.fillText(deckTitle || 'FSRS 深度记忆词书', 96, 356);

  // Giant Editorial Streak Hero Card
  const heroX = 96;
  const heroY = 412;
  const heroW = POSTER_W - 192;
  const heroH = 296;

  drawRoundedRect(ctx, heroX, heroY, heroW, heroH, 24);
  ctx.fillStyle = colors.card;
  ctx.fill();
  ctx.strokeStyle = colors.border;
  ctx.lineWidth = 2;
  ctx.stroke();

  // Accent bar inside hero card
  drawRoundedRect(ctx, heroX + 44, heroY + 46, 60, 5, 3);
  ctx.fillStyle = colors.accent;
  ctx.fill();

  ctx.fillStyle = colors.secondary;
  ctx.font = `500 22px ${sansFont}`;
  ctx.fillText('连续专注打卡', heroX + 44, heroY + 90);

  // Giant serif streak number
  const streakStr = String(stats.streakDays);
  ctx.fillStyle = colors.ink;
  ctx.font = `500 132px ${serifFont}`;
  ctx.fillText(streakStr, heroX + 42, heroY + 204);

  const numWidth = ctx.measureText(streakStr).width;
  ctx.fillStyle = colors.accent;
  ctx.font = `italic 400 36px ${serifFont}`;
  ctx.fillText('days', heroX + 60 + numWidth, heroY + 226);

  // Right side subtle summary inside hero card
  ctx.textAlign = 'right';
  ctx.fillStyle = colors.muted;
  ctx.font = `400 20px ${sansFont}`;
  ctx.fillText('累计打卡天数', heroX + heroW - 44, heroY + 128);
  ctx.fillStyle = colors.ink;
  ctx.font = `500 34px ${monoFont}`;
  ctx.fillText(`${stats.totalCheckInDays} 天`, heroX + heroW - 44, heroY + 168);

  ctx.fillStyle = colors.muted;
  ctx.font = `400 20px ${sansFont}`;
  ctx.fillText('历史最长连续', heroX + heroW - 44, heroY + 216);
  ctx.fillStyle = colors.secondary;
  ctx.font = `500 28px ${monoFont}`;
  ctx.fillText(`${Math.max(stats.longestStreak, stats.streakDays)} 天`, heroX + heroW - 44, heroY + 252);
  ctx.textAlign = 'left';

  // 3-Column Metrics Row
  const metricsY = 744;
  const colGap = 24;
  const colW = (heroW - colGap * 2) / 3;
  const colH = 152;
  const metrics = [
    {
      label: '今日学习',
      value: `${stats.todayReviewed}`,
      unit: '词',
      sub: `新词 ${stats.todayNewLearned}`,
    },
    {
      label: '累计掌握',
      value: `${stats.totalMastered}`,
      unit: '词',
      sub: `已学 ${stats.totalLearned}`,
    },
    {
      label: '记忆保持率',
      value: `${stats.retentionRate}`,
      unit: '%',
      sub: `共 ${stats.totalReviews} 次复习`,
    },
  ];

  metrics.forEach((m, i) => {
    const x = heroX + i * (colW + colGap);
    drawRoundedRect(ctx, x, metricsY, colW, colH, 20);
    ctx.fillStyle = colors.card;
    ctx.fill();
    ctx.strokeStyle = colors.border;
    ctx.lineWidth = 1.8;
    ctx.stroke();

    ctx.fillStyle = colors.muted;
    ctx.font = `400 20px ${sansFont}`;
    ctx.fillText(m.label, x + 28, metricsY + 40);

    ctx.fillStyle = colors.ink;
    ctx.font = `500 44px ${monoFont}`;
    ctx.fillText(m.value, x + 28, metricsY + 90);
    const valW = ctx.measureText(m.value).width;

    ctx.fillStyle = colors.accent;
    ctx.font = `500 22px ${sansFont}`;
    ctx.fillText(m.unit, x + 36 + valW, metricsY + 97);

    ctx.fillStyle = colors.secondary;
    ctx.font = `400 18px ${sansFont}`;
    ctx.fillText(m.sub, x + 28, metricsY + 128);
  });

  // Mini 42-Day Heatmap Strip (6 weeks x 7 days or 21 x 2 rows)
  const heatY = 934;
  ctx.fillStyle = colors.muted;
  ctx.font = `500 18px ${monoFont}`;
  ctx.fillText('RECENT 42 DAYS  ·  近六周记忆节律', heroX, heatY);

  const recentDays = stats.heatmap.slice(-42);
  const cellCols = 21;
  const cellGap = 8;
  const cellSize = Math.floor((heroW - (cellCols - 1) * cellGap) / cellCols);

  recentDays.forEach((day, idx) => {
    const row = Math.floor(idx / cellCols);
    const col = idx % cellCols;
    const cx = heroX + col * (cellSize + cellGap);
    const cy = heatY + 28 + row * (cellSize + cellGap);
    drawRoundedRect(ctx, cx, cy, cellSize, cellSize, 8);
    ctx.fillStyle = colors.heat[day.level] ?? colors.heat[0];
    ctx.fill();
  });

  // Literary Quote Card
  const quoteY = 1072;
  const quoteH = 228;
  drawRoundedRect(ctx, heroX, quoteY, heroW, quoteH, 22);
  ctx.fillStyle = colors.subtle;
  ctx.fill();

  // Left vertical terracotta rule
  drawRoundedRect(ctx, heroX + 32, quoteY + 36, 4, quoteH - 72, 2);
  ctx.fillStyle = colors.accent;
  ctx.fill();

  const quoteEn =
    stats.recentQuote?.en ||
    'The limits of my language mean the limits of my world.';
  const quoteZh = stats.recentQuote?.zh || '语言的边界，就是世界的边界。';
  const quoteAuthor = stats.recentQuote?.author || 'Ludwig Wittgenstein';

  ctx.fillStyle = colors.ink;
  ctx.font = `italic 400 29px ${serifFont}`;
  const enLines = wrapLines(ctx, `“${quoteEn}”`, heroW - 100).slice(0, 2);
  enLines.forEach((line, idx) => {
    ctx.fillText(line, heroX + 58, quoteY + 66 + idx * 40);
  });

  ctx.fillStyle = colors.secondary;
  ctx.font = `400 22px ${sansFont}`;
  const zhLines = wrapLines(ctx, quoteZh, heroW - 100).slice(0, 1);
  zhLines.forEach((line) => {
    ctx.fillText(line, heroX + 58, quoteY + 154);
  });

  ctx.fillStyle = colors.muted;
  ctx.font = `400 19px ${monoFont}`;
  ctx.fillText(`— ${quoteAuthor}`, heroX + 58, quoteY + 194);

  // Footer Colophon
  ctx.fillStyle = colors.muted;
  ctx.font = `400 20px ${sansFont}`;
  ctx.fillText('YESword · 温润克制，日日精进', 96, POSTER_H - 92);

  ctx.textAlign = 'right';
  ctx.font = `400 19px ${monoFont}`;
  ctx.fillText('FSRS-5 MEMORY ENGINE', POSTER_W - 96, POSTER_H - 92);
  ctx.textAlign = 'left';
}

export const SharePosterModal: React.FC<SharePosterModalProps> = ({
  open,
  onClose,
  stats,
  user,
  deckTitle = 'FSRS 深度记忆词书',
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [posterTheme, setPosterTheme] = useState<PosterTheme>('light');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open || !stats) return;
    let cancelled = false;

    const render = async () => {
      try {
        await document.fonts.ready;
      } catch {
        // ignore
      }
      if (cancelled || !canvasRef.current) return;
      drawPoster(canvasRef.current, stats, user, deckTitle, posterTheme);
    };

    void render();
    return () => {
      cancelled = true;
    };
  }, [open, stats, user, deckTitle, posterTheme]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const handleDownload = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const url = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    const today = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = `YESword-checkin-${today}.png`;
    a.click();
    toast.success('高清打卡海报已保存');
  };

  const handleCopyImage = async () => {
    const canvas = canvasRef.current;
    if (!canvas || !navigator.clipboard || typeof ClipboardItem === 'undefined') {
      toast.warning('当前浏览器不支持直接复制图片，请点击下载保存');
      return;
    }
    try {
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/png')
      );
      if (!blob) throw new Error('Blob failed');
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      setCopied(true);
      toast.success('海报已复制到剪贴板');
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.warning('复制失败，请使用下载 PNG 按钮');
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="生成打卡分享海报"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-[#1F1E1D]/45 dark:bg-black/70 backdrop-blur-[2px]"
          />

          <motion.div
            initial={{ opacity: 0, y: 20, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.97 }}
            transition={{ duration: 0.2 }}
            className="relative z-10 w-full max-w-lg max-h-[92dvh] overflow-y-auto paper-card-elevated rounded-2xl p-5 sm:p-6"
          >
            <div className="flex items-center justify-between gap-3 mb-4">
              <div>
                <h2 className="font-serif-editorial text-xl font-medium text-[var(--ink-primary)]">
                  极简打卡海报
                </h2>
                <p className="text-xs text-[var(--ink-muted)] mt-0.5">
                  1080 × 1440 高清导出 · 适合朋友圈与学习群分享
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="p-2 rounded-xl border border-[var(--border-hairline)] text-[var(--ink-muted)] hover:text-[var(--ink-primary)] transition-colors"
                aria-label="关闭"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Theme Switcher */}
            <div className="flex items-center justify-between gap-2 mb-4 p-1 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)]">
              <button
                type="button"
                onClick={() => setPosterTheme('light')}
                className={`flex-1 flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-medium transition-colors ${
                  posterTheme === 'light'
                    ? 'bg-[var(--bg-surface)] text-[var(--ink-primary)] shadow-xs'
                    : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                }`}
              >
                <Sun className="w-3.5 h-3.5 text-[var(--accent)]" />
                温润羊皮纸
              </button>
              <button
                type="button"
                onClick={() => setPosterTheme('dark')}
                className={`flex-1 flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-medium transition-colors ${
                  posterTheme === 'dark'
                    ? 'bg-[var(--bg-surface)] text-[var(--ink-primary)] shadow-xs'
                    : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                }`}
              >
                <Moon className="w-3.5 h-3.5 text-[var(--accent)]" />
                深焙暖炭黑
              </button>
            </div>

            {/* Canvas Preview */}
            <div className="rounded-xl overflow-hidden border border-[var(--border-hairline)] bg-[var(--bg-subtle)] flex items-center justify-center">
              {stats ? (
                <canvas
                  ref={canvasRef}
                  className="w-full max-w-[360px] h-auto aspect-[3/4] block"
                />
              ) : (
                <div className="py-24 text-sm text-[var(--ink-muted)]">正在汇总今日学习数据…</div>
              )}
            </div>

            {/* Actions */}
            <div className="mt-5 flex items-center gap-2.5">
              <button
                type="button"
                disabled={!stats}
                onClick={handleDownload}
                className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-sm font-medium transition-colors disabled:opacity-50"
              >
                <Download className="w-4 h-4" />
                下载高清 PNG
              </button>
              <button
                type="button"
                disabled={!stats}
                onClick={() => void handleCopyImage()}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)] text-sm text-[var(--ink-primary)] transition-colors disabled:opacity-50"
              >
                {copied ? (
                  <>
                    <Check className="w-4 h-4 text-[var(--sage)]" /> 已复制
                  </>
                ) : (
                  <>
                    <Copy className="w-4 h-4 text-[var(--ink-secondary)]" /> 复制图片
                  </>
                )}
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
