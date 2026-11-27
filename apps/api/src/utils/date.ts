const DEFAULT_TIMEZONE = 'Asia/Shanghai';

const dateKeyFormatters = new Map<string, Intl.DateTimeFormat>();
const hourFormatters = new Map<string, Intl.DateTimeFormat>();
const partsFormatters = new Map<string, Intl.DateTimeFormat>();

function getDateKeyFormatter(timeZone: string): Intl.DateTimeFormat {
  let fmt = dateKeyFormatters.get(timeZone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    dateKeyFormatters.set(timeZone, fmt);
  }
  return fmt;
}

function getHourFormatter(timeZone: string): Intl.DateTimeFormat {
  let fmt = hourFormatters.get(timeZone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hour: '2-digit',
      hourCycle: 'h23',
    });
    hourFormatters.set(timeZone, fmt);
  }
  return fmt;
}

function getPartsFormatter(timeZone: string): Intl.DateTimeFormat {
  let fmt = partsFormatters.get(timeZone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });
    partsFormatters.set(timeZone, fmt);
  }
  return fmt;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function toDateKey(date: Date, timeZone: string = DEFAULT_TIMEZONE): string {
  return getDateKeyFormatter(timeZone).format(date);
}

export function getHourInTimezone(date: Date, timeZone: string = DEFAULT_TIMEZONE): number {
  const raw = Number(getHourFormatter(timeZone).format(date));
  if (!Number.isFinite(raw)) return 0;
  return raw === 24 ? 0 : Math.min(23, Math.max(0, raw));
}

export function parseDateKeyParts(dateKey: string): { year: number; month: number; day: number } {
  const [y, m, d] = dateKey.split('-').map(Number);
  return {
    year: y || 1970,
    month: m || 1,
    day: d || 1,
  };
}

export function addDaysToDateKey(dateKey: string, delta: number): string {
  const { year, month, day } = parseDateKeyParts(dateKey);
  const dt = new Date(Date.UTC(year, month - 1, day + delta));
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
}

export function addDays(date: Date, delta: number): Date {
  return new Date(date.getTime() + delta * 86_400_000);
}

function timezoneOffsetMsAt(utcMs: number, timeZone: string): number {
  const parts = getPartsFormatter(timeZone).formatToParts(new Date(utcMs));
  let year = 1970;
  let month = 1;
  let day = 1;
  let hour = 0;
  let minute = 0;
  let second = 0;

  for (const part of parts) {
    const val = Number(part.value);
    if (part.type === 'year') year = val;
    else if (part.type === 'month') month = val;
    else if (part.type === 'day') day = val;
    else if (part.type === 'hour') hour = val === 24 ? 0 : val;
    else if (part.type === 'minute') minute = val;
    else if (part.type === 'second') second = val;
  }

  const wallAsUtcMs = Date.UTC(year, month - 1, day, hour, minute, second, 0);
  const truncatedUtcMs = Math.floor(utcMs / 1000) * 1000;
  return wallAsUtcMs - truncatedUtcMs;
}

/**
 * Compute exact UTC Date corresponding to `YYYY-MM-DD 23:59:59.999` in `timeZone`.
 */
export function endOfDayKeyInTimezone(dateKey: string, timeZone: string = DEFAULT_TIMEZONE): Date {
  const { year, month, day } = parseDateKeyParts(dateKey);
  const guessUtcMs = Date.UTC(year, month - 1, day, 23, 59, 59, 999);
  const offset1 = timezoneOffsetMsAt(guessUtcMs, timeZone);
  const candidateMs = guessUtcMs - offset1;
  const offset2 = timezoneOffsetMsAt(candidateMs, timeZone);
  return new Date(guessUtcMs - offset2);
}

export function endOfDayInTimezone(date: Date, timeZone: string = DEFAULT_TIMEZONE): Date {
  return endOfDayKeyInTimezone(toDateKey(date, timeZone), timeZone);
}

export function getLastNDaysKeys(
  days: number,
  reference: Date = new Date(),
  timeZone: string = DEFAULT_TIMEZONE
): string[] {
  const todayKey = toDateKey(reference, timeZone);
  const keys: string[] = [];
  for (let i = days - 1; i >= 0; i -= 1) {
    keys.push(addDaysToDateKey(todayKey, -i));
  }
  return keys;
}

export function getDayOfYear(date: Date = new Date(), timeZone: string = DEFAULT_TIMEZONE): number {
  const { year, month, day } = parseDateKeyParts(toDateKey(date, timeZone));
  const current = Date.UTC(year, month - 1, day);
  const start = Date.UTC(year, 0, 0);
  return Math.floor((current - start) / 86_400_000);
}

const WEEKDAY_LABELS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'] as const;

export function getForecastLabel(
  offset: number,
  dateOrKey: Date | string,
  timeZone: string = DEFAULT_TIMEZONE
): string {
  if (offset === 0) return '今天';
  if (offset === 1) return '明天';
  if (offset === 2) return '后天';
  const key = typeof dateOrKey === 'string' ? dateOrKey : toDateKey(dateOrKey, timeZone);
  const { year, month, day } = parseDateKeyParts(key);
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return WEEKDAY_LABELS[weekday];
}

export function diffDaysBetweenKeys(earlierKey: string, laterKey: string): number {
  const a = parseDateKeyParts(earlierKey);
  const b = parseDateKeyParts(laterKey);
  const msA = Date.UTC(a.year, a.month - 1, a.day);
  const msB = Date.UTC(b.year, b.month - 1, b.day);
  return Math.round((msB - msA) / 86_400_000);
}
