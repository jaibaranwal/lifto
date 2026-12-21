const DATE_ONLY_REGEX = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Validates both YYYY-MM-DD syntax and real Gregorian calendar validity
 * (rejecting dates such as 2026-02-30 or 2026-04-31).
 */
export function isValidCalendarDate(value: string): boolean {
  if (!DATE_ONLY_REGEX.test(value)) return false;
  const [yStr, mStr, dStr] = value.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  const d = Number(dStr);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

/**
 * Returns today's YYYY-MM-DD calendar string in the specified IANA timezone.
 */
export function getTodayInTimezone(timeZone = 'Asia/Kolkata'): string {
  try {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    const formatted = formatter.format(new Date());
    if (isValidCalendarDate(formatted)) return formatted;
  } catch {
    // Fallback if an unknown timezone string is passed
  }
  return new Date().toISOString().slice(0, 10);
}

export function getBrowserTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata';
  } catch {
    return 'Asia/Kolkata';
  }
}

export function parseCalendarDateUtc(dateStr: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function toCalendarDateStringUtc(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDays(dateStr: string, days: number): string {
  if (!isValidCalendarDate(dateStr)) return dateStr;
  const dt = parseCalendarDateUtc(dateStr);
  dt.setUTCDate(dt.getUTCDate() + days);
  return toCalendarDateStringUtc(dt);
}

export function addMonths(dateStr: string, months: number): string {
  if (!isValidCalendarDate(dateStr)) return dateStr;
  const [y, m, d] = dateStr.split('-').map(Number);
  const targetMonthIndex = m - 1 + months;
  const targetYear = y + Math.floor(targetMonthIndex / 12);
  const normalizedMonth = ((targetMonthIndex % 12) + 12) % 12;
  const lastDayOfTargetMonth = new Date(
    Date.UTC(targetYear, normalizedMonth + 1, 0)
  ).getUTCDate();
  const clampedDay = Math.min(d, lastDayOfTargetMonth);
  return toCalendarDateStringUtc(new Date(Date.UTC(targetYear, normalizedMonth, clampedDay)));
}

/**
 * Signed day difference: positive if `toStr` is in the future relative to `fromStr`.
 */
export function diffDays(fromStr: string, toStr: string): number {
  const a = parseCalendarDateUtc(fromStr).getTime();
  const b = parseCalendarDateUtc(toStr).getTime();
  return Math.round((b - a) / 86_400_000);
}

/**
 * Formats a YYYY-MM-DD calendar string using UTC so local browser timezone
 * never shifts the displayed day backwards or forwards.
 */
export function formatCalendarDate(
  dateStr: string | null | undefined,
  locale = 'en-IN',
  style: 'medium' | 'short' = 'medium'
): string {
  if (!dateStr || !isValidCalendarDate(dateStr)) return '—';
  const dt = parseCalendarDateUtc(dateStr);
  return new Intl.DateTimeFormat(locale, {
    timeZone: 'UTC',
    year: 'numeric',
    month: style === 'short' ? 'short' : 'short',
    day: '2-digit',
  }).format(dt);
}
