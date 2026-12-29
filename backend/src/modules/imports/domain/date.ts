import type { DateFormat } from '@finansii/shared';

export type DateParseResult = { ok: true; value: string } | { ok: false };

function build(year: number, month: number, day: number): DateParseResult {
  if (year < 1900 || year > 2200 || month < 1 || month > 12 || day < 1 || day > 31) {
    return { ok: false };
  }
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== day
  ) {
    return { ok: false };
  }
  const pad = (value: number, width = 2) => value.toString().padStart(width, '0');
  return { ok: true, value: `${pad(year, 4)}-${pad(month)}-${pad(day)}` };
}

const PATTERNS: Record<
  Exclude<DateFormat, 'auto'>,
  { regex: RegExp; order: 'ymd' | 'dmy' | 'mdy' }
> = {
  'yyyy-MM-dd': { regex: /^(\d{4})-(\d{1,2})-(\d{1,2})$/, order: 'ymd' },
  'dd.MM.yyyy': { regex: /^(\d{1,2})\.(\d{1,2})\.(\d{4})\.?$/, order: 'dmy' },
  'dd/MM/yyyy': { regex: /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/, order: 'dmy' },
  'dd-MM-yyyy': { regex: /^(\d{1,2})-(\d{1,2})-(\d{4})$/, order: 'dmy' },
  'MM/dd/yyyy': { regex: /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/, order: 'mdy' },
};

function parseWith(text: string, format: Exclude<DateFormat, 'auto'>): DateParseResult {
  const { regex, order } = PATTERNS[format];
  const match = regex.exec(text);
  if (!match) return { ok: false };
  const [a, b, c] = [Number(match[1]), Number(match[2]), Number(match[3])];
  if (order === 'ymd') return build(a, b, c);
  if (order === 'dmy') return build(c, b, a);
  return build(c, a, b);
}

/**
 * Parses a calendar date to ISO `YYYY-MM-DD`. Times are ignored. In `auto` mode slash dates are read as
 * day/month/year (the North Macedonian convention); choose `MM/dd/yyyy` explicitly for US-style files.
 */
export function parseDateText(raw: string, format: DateFormat = 'auto'): DateParseResult {
  let text = raw.trim();
  if (!text) return { ok: false };
  text = text.replace(
    /[T\s]+\d{1,2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:\s*(?:Z|[+-]\d{2}:?\d{2}))?$/i,
    '',
  );
  if (format !== 'auto') return parseWith(text, format);
  for (const candidate of ['yyyy-MM-dd', 'dd.MM.yyyy', 'dd/MM/yyyy', 'dd-MM-yyyy'] as const) {
    const result = parseWith(text, candidate);
    if (result.ok) return result;
  }
  return { ok: false };
}

/** Whole days between two ISO dates (b - a). */
export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}
