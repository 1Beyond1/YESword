import React, { useMemo, useState } from 'react';
import type { HeatmapDay } from '@yesword/shared';

interface HeatmapProps {
  days: HeatmapDay[];
  isDark?: boolean;
}

const LIGHT_CELL_COLORS: Record<0 | 1 | 2 | 3 | 4, string> = {
  0: '#ECE9DF',
  1: '#F1D4C6',
  2: '#E7AE97',
  3: '#DE8F72',
  4: '#D97757',
};

const DARK_CELL_COLORS: Record<0 | 1 | 2 | 3 | 4, string> = {
  0: '#2D2B27',
  1: '#4C352C',
  2: '#7A4A3A',
  3: '#B06148',
  4: '#DE8465',
};

const MONTH_LABELS = [
  '1月',
  '2月',
  '3月',
  '4月',
  '5月',
  '6月',
  '7月',
  '8月',
  '9月',
  '10月',
  '11月',
  '12月',
];

function parseIsoDateLocal(dateStr: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

export const Heatmap: React.FC<HeatmapProps> = ({ days, isDark = false }) => {
  const [hovered, setHovered] = useState<HeatmapDay | null>(null);
  const [selected, setSelected] = useState<HeatmapDay | null>(null);
  const palette = isDark ? DARK_CELL_COLORS : LIGHT_CELL_COLORS;

  const { columns, monthMarkers } = useMemo(() => {
    if (!days.length) {
      return {
        columns: [] as (HeatmapDay | null)[][],
        monthMarkers: [] as { col: number; label: string }[],
      };
    }

    // Take up to last 112 days (16 weeks)
    const slice = days.slice(-112);
    const firstDate = parseIsoDateLocal(slice[0].date);
    // Monday-first weekday index: Mon=0 ... Sun=6
    const startWeekday = (firstDate.getDay() + 6) % 7;

    const padded: (HeatmapDay | null)[] = [
      ...Array.from({ length: startWeekday }, () => null),
      ...slice,
    ];

    const cols: (HeatmapDay | null)[][] = [];
    for (let i = 0; i < padded.length; i += 7) {
      const col = padded.slice(i, i + 7);
      while (col.length < 7) col.push(null);
      cols.push(col);
    }

    const markers: { col: number; label: string }[] = [];
    let lastMonth = -1;
    cols.forEach((col, colIdx) => {
      const firstValid = col.find((c): c is HeatmapDay => c !== null);
      if (!firstValid) return;
      const m = parseIsoDateLocal(firstValid.date).getMonth();
      if (m !== lastMonth) {
        markers.push({ col: colIdx, label: MONTH_LABELS[m] });
        lastMonth = m;
      }
    });

    return { columns: cols, monthMarkers: markers };
  }, [days]);

  const activeDay = hovered ?? selected ?? (days.length > 0 ? days[days.length - 1] : null);

  return (
    <div className="space-y-3">
      {/* Top Info Strip */}
      <div className="flex items-center justify-between gap-2 flex-wrap text-xs">
        <div className="min-h-[18px] text-[var(--ink-secondary)]">
          {activeDay ? (
            <span className="inline-flex items-center gap-2 flex-wrap">
              <span className="font-mono-num text-[var(--ink-primary)] font-medium">
                {activeDay.date}
              </span>
              <span>
                共学{' '}
                <strong className="font-mono-num text-[var(--accent)] font-medium">
                  {activeDay.count}
                </strong>{' '}
                词
              </span>
              <span className="text-[var(--ink-muted)] font-mono-num">
                (新词 {activeDay.newCount} · 复习 {activeDay.reviewCount})
              </span>
            </span>
          ) : (
            <span>近 16 周学习轨迹</span>
          )}
        </div>

        <div className="flex items-center gap-1.5 text-[11px] text-[var(--ink-muted)]">
          <span>少</span>
          {([0, 1, 2, 3, 4] as const).map((lvl) => (
            <span
              key={lvl}
              className="w-3 h-3 rounded-[3px] inline-block"
              style={{ backgroundColor: palette[lvl] }}
            />
          ))}
          <span>多</span>
        </div>
      </div>

      {/* Scrollable Heatmap Grid */}
      <div className="overflow-x-auto pb-1">
        <div className="inline-flex flex-col gap-1.5 min-w-max">
          {/* Month Markers — exact same column width & gap as cells below */}
          <div className="flex gap-1.5 h-4 items-center">
            <div className="w-6 shrink-0" />
            <div className="flex gap-[4px]">
              {columns.map((_, colIdx) => {
                const marker = monthMarkers.find((m) => m.col === colIdx);
                return (
                  <div
                    key={colIdx}
                    className="w-[14px] sm:w-[15px] shrink-0 text-[10px] text-[var(--ink-muted)] overflow-visible"
                  >
                    {marker ? (
                      <span className="block whitespace-nowrap leading-none">{marker.label}</span>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Grid Body */}
          <div className="flex gap-1.5">
            {/* Weekday Axis */}
            <div className="grid grid-rows-7 gap-[4px] pr-1 text-[10px] text-[var(--ink-muted)] leading-[14px] sm:leading-[15px] select-none w-6 shrink-0 text-right">
              <span>一</span>
              <span />
              <span>三</span>
              <span />
              <span>五</span>
              <span />
              <span>日</span>
            </div>

            {/* Columns */}
            <div className="flex gap-[4px]">
              {columns.map((col, colIdx) => (
                <div key={colIdx} className="grid grid-rows-7 gap-[4px]">
                  {col.map((day, rowIdx) => {
                    if (!day) {
                      return (
                        <div
                          key={rowIdx}
                          className="w-[14px] h-[14px] sm:w-[15px] sm:h-[15px]"
                        />
                      );
                    }
                    const isHighlighted =
                      hovered?.date === day.date ||
                      (!hovered && selected?.date === day.date);
                    return (
                      <button
                        key={day.date}
                        type="button"
                        onClick={() =>
                          setSelected((curr) => (curr?.date === day.date ? null : day))
                        }
                        onMouseEnter={() => setHovered(day)}
                        onFocus={() => setHovered(day)}
                        onMouseLeave={() => setHovered(null)}
                        aria-label={`${day.date}: 学习 ${day.count} 词`}
                        className={`w-[14px] h-[14px] sm:w-[15px] sm:h-[15px] rounded-[3.5px] transition-transform duration-100 ${
                          isHighlighted
                            ? 'scale-125 ring-1 ring-[var(--ink-primary)]/45 z-10'
                            : ''
                        }`}
                        style={{ backgroundColor: palette[day.level] }}
                      />
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
