/**
 * Period presets for reports. Pure: "today" is passed in, so results are deterministic and testable.
 * Dates are calendar days (`YYYY-MM-DD`) and never go through a timezone conversion.
 */

export const PERIOD_PRESETS = [
  'thisMonth',
  'lastMonth',
  'last3Months',
  'last6Months',
  'thisYear',
  'custom',
] as const;
export type PeriodPreset = (typeof PERIOD_PRESETS)[number];

export interface DateRange {
  from: string;
  to: string;
}

const pad = (value: number) => String(value).padStart(2, '0');
const iso = (year: number, month: number, day: number) => `${year}-${pad(month)}-${pad(day)}`;
const lastDayOf = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();

/** First day of the month `offset` months from (year, month), and that month's last day. */
function monthSpan(year: number, month: number, offset: number): DateRange {
  const index = year * 12 + (month - 1) + offset;
  const y = Math.floor(index / 12);
  const m = (index % 12) + 1;
  return { from: iso(y, m, 1), to: iso(y, m, lastDayOf(y, m)) };
}

export function todayIso(now: Date = new Date()): string {
  return iso(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

export function rangeFor(
  preset: Exclude<PeriodPreset, 'custom'>,
  today: string = todayIso(),
): DateRange {
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7));
  switch (preset) {
    case 'thisMonth':
      return monthSpan(year, month, 0);
    case 'lastMonth':
      return monthSpan(year, month, -1);
    case 'last3Months':
      return { from: monthSpan(year, month, -2).from, to: monthSpan(year, month, 0).to };
    case 'last6Months':
      return { from: monthSpan(year, month, -5).from, to: monthSpan(year, month, 0).to };
    case 'thisYear':
      return { from: iso(year, 1, 1), to: iso(year, 12, 31) };
  }
}

/** The calendar month that contains `date`, as a range. */
export function monthOf(date: string): DateRange {
  return monthSpan(Number(date.slice(0, 4)), Number(date.slice(5, 7)), 0);
}

/**
 * Chart libraries need JS numbers. This is for DRAWING ONLY: the exact decimal strings from the API are
 * what is displayed in labels, tables and tooltips, and no calculation is ever done with this value.
 */
export function chartValue(decimal: string): number {
  return Number(decimal);
}
