/**
 * Pure scheduling of declared foreign income. No database, no clock (the caller passes `today`), no floats.
 *
 * A source says "I receive AMOUNT on day D of every month from START to END". For each month it yields one
 * occurrence, unless:
 * - the month is outside START..END (or the source is inactive): no occurrence;
 * - the date is after `today`: `upcoming` (listed, never counted);
 * - real income in that currency was imported for the month: `replaced` (the real transactions are used, so
 *   the declared amount is never counted on top of them);
 * - otherwise `counted`.
 * A corrected month (`adjustments`) overrides the declared amount; 0 means nothing arrived that month.
 */

export interface SourceDef {
  amountMinor: bigint;
  dayOfMonth: number;
  /** `YYYY-MM` */
  startMonth: string;
  endMonth: string | null;
  isActive: boolean;
}

export interface MonthOccurrence {
  month: string;
  /** `YYYY-MM-DD`, the due date (day clamped to the month's last day). */
  date: string;
  amountMinor: bigint;
  adjusted: boolean;
  status: 'counted' | 'replaced' | 'upcoming';
}

const pad = (value: number) => String(value).padStart(2, '0');

export function lastDayOfMonth(month: string): number {
  const year = Number(month.slice(0, 4));
  const number = Number(month.slice(5, 7));
  return new Date(Date.UTC(year, number, 0)).getUTCDate();
}

export function dueDate(month: string, dayOfMonth: number): string {
  return `${month}-${pad(Math.min(dayOfMonth, lastDayOfMonth(month)))}`;
}

/** Every month from `from` to `to` inclusive (both `YYYY-MM`). */
export function monthsBetween(from: string, to: string): string[] {
  const months: string[] = [];
  let year = Number(from.slice(0, 4));
  let month = Number(from.slice(5, 7));
  const lastYear = Number(to.slice(0, 4));
  const lastMonth = Number(to.slice(5, 7));
  while (year < lastYear || (year === lastYear && month <= lastMonth)) {
    months.push(`${year}-${pad(month)}`);
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  return months;
}

export function monthSchedule(
  source: SourceDef,
  adjustments: ReadonlyMap<string, bigint>,
  months: readonly string[],
  context: { today: string; actualMonths: ReadonlySet<string> },
): MonthOccurrence[] {
  if (!source.isActive) return [];
  const occurrences: MonthOccurrence[] = [];
  for (const month of months) {
    if (month < source.startMonth) continue;
    if (source.endMonth !== null && month > source.endMonth) continue;
    const date = dueDate(month, source.dayOfMonth);
    const adjusted = adjustments.has(month);
    occurrences.push({
      month,
      date,
      amountMinor: adjustments.get(month) ?? source.amountMinor,
      adjusted,
      status:
        date > context.today
          ? 'upcoming'
          : context.actualMonths.has(month)
            ? 'replaced'
            : 'counted',
    });
  }
  return occurrences;
}

/** Occurrences that count as income within the date range. */
export function countedIn(
  occurrences: readonly MonthOccurrence[],
  range: { from: string; to: string },
): MonthOccurrence[] {
  return occurrences.filter(
    (entry) =>
      entry.status === 'counted' &&
      entry.amountMinor > 0n &&
      entry.date >= range.from &&
      entry.date <= range.to,
  );
}
