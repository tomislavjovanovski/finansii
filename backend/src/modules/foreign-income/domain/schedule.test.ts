import { describe, expect, it } from 'vitest';
import { countedIn, dueDate, monthSchedule, monthsBetween, type SourceDef } from './schedule';

const source = (overrides: Partial<SourceDef> = {}): SourceDef => ({
  amountMinor: 350_000n,
  dayOfMonth: 5,
  startMonth: '2026-01',
  endMonth: null,
  isActive: true,
  ...overrides,
});
const none = new Map<string, bigint>();
const ctx = (today: string, actualMonths: string[] = []) => ({
  today,
  actualMonths: new Set(actualMonths),
});

describe('dueDate', () => {
  it('clamps the day to the last day of short months, including leap years', () => {
    expect(dueDate('2026-02', 31)).toBe('2026-02-28');
    expect(dueDate('2028-02', 30)).toBe('2028-02-29');
    expect(dueDate('2026-04', 31)).toBe('2026-04-30');
    expect(dueDate('2026-03', 5)).toBe('2026-03-05');
  });
});

describe('monthsBetween', () => {
  it('lists months across a year boundary', () => {
    expect(monthsBetween('2025-11', '2026-02')).toEqual([
      '2025-11',
      '2025-12',
      '2026-01',
      '2026-02',
    ]);
    expect(monthsBetween('2026-03', '2026-03')).toEqual(['2026-03']);
    expect(monthsBetween('2026-04', '2026-03')).toEqual([]);
  });
});

describe('monthSchedule', () => {
  const months = monthsBetween('2025-12', '2026-04');

  it('starts at the start month and counts past due dates', () => {
    const result = monthSchedule(source(), none, months, ctx('2026-04-05'));
    expect(result.map((o) => [o.month, o.status])).toEqual([
      ['2026-01', 'counted'],
      ['2026-02', 'counted'],
      ['2026-03', 'counted'],
      ['2026-04', 'counted'],
    ]);
  });

  it('keeps a not-yet-due month as upcoming, never counted', () => {
    const result = monthSchedule(source(), none, months, ctx('2026-04-04'));
    expect(result.at(-1)).toMatchObject({ month: '2026-04', status: 'upcoming' });
    expect(countedIn(result, { from: '2026-01-01', to: '2026-12-31' })).toHaveLength(3);
  });

  it('respects the end month and inactive sources', () => {
    expect(
      monthSchedule(source({ endMonth: '2026-02' }), none, months, ctx('2026-12-31')).map(
        (o) => o.month,
      ),
    ).toEqual(['2026-01', '2026-02']);
    expect(monthSchedule(source({ isActive: false }), none, months, ctx('2026-12-31'))).toEqual([]);
  });

  it('replaces the declared amount when real income was imported for the month, so it is never counted twice', () => {
    const result = monthSchedule(source(), none, months, ctx('2026-12-31', ['2026-02']));
    expect(result.find((o) => o.month === '2026-02')?.status).toBe('replaced');
    const counted = countedIn(result, { from: '2026-01-01', to: '2026-04-30' });
    expect(counted.map((o) => o.month)).toEqual(['2026-01', '2026-03', '2026-04']);
  });

  it('applies a corrected month, including zero for "nothing arrived"', () => {
    const adjustments = new Map([
      ['2026-02', 400_000n],
      ['2026-03', 0n],
    ]);
    const result = monthSchedule(source(), adjustments, months, ctx('2026-12-31'));
    expect(result.find((o) => o.month === '2026-02')).toMatchObject({
      amountMinor: 400_000n,
      adjusted: true,
    });
    const counted = countedIn(result, { from: '2026-01-01', to: '2026-04-30' });
    expect(counted.map((o) => o.month)).toEqual(['2026-01', '2026-02', '2026-04']);
  });

  it('only returns occurrences whose due date falls inside the range', () => {
    const result = monthSchedule(source({ dayOfMonth: 20 }), none, months, ctx('2026-12-31'));
    expect(countedIn(result, { from: '2026-02-21', to: '2026-03-19' })).toEqual([]);
    expect(countedIn(result, { from: '2026-02-20', to: '2026-03-20' })).toHaveLength(2);
  });
});
