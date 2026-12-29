import type { DecimalSeparator } from '@finansii/shared';

export type AmountParseResult =
  { ok: true; value: string } | { ok: false; code: 'INVALID_AMOUNT' | 'AMBIGUOUS_AMOUNT' };

const CURRENCY_PREFIX = /^(?:[A-Za-z]{3}|[€$£]|ден\.?|ДЕН\.?)\s*/u;
const CURRENCY_SUFFIX = /\s*(?:[A-Za-z]{3}|[€$£]|ден\.?|ДЕН\.?)$/u;
const BODY = /^[\d\s.,'’\u00a0]*\d$/u;

function isGrouped(digits: string, separator: string): boolean {
  // "1.234.567": first group 1-3 digits, every following group exactly 3.
  const groups = digits.split(separator);
  const [first, ...rest] = groups;
  return (
    first !== undefined &&
    /^\d{1,3}$/.test(first) &&
    rest.every((group) => /^\d{3}$/.test(group)) &&
    rest.length > 0
  );
}

/**
 * Converts the text of an amount cell into a canonical decimal string ("-1250.50") without ever
 * going through a floating-point number. Ambiguous inputs such as "1,234" (one thousand two hundred
 * thirty-four, or one point two three four?) are rejected rather than guessed, unless the caller
 * supplies the file's decimal separator.
 */
export function parseAmountText(
  raw: string,
  separator: DecimalSeparator = 'auto',
): AmountParseResult {
  let text = raw.trim();
  if (!text) return { ok: false, code: 'INVALID_AMOUNT' };

  text = text.replace(CURRENCY_PREFIX, '').replace(CURRENCY_SUFFIX, '').trim();

  let negative = false;
  if (text.startsWith('(') && text.endsWith(')')) {
    negative = true;
    text = text.slice(1, -1).trim();
  }
  const leading = /^[-+−]/u.exec(text)?.[0];
  if (leading) {
    if (negative) return { ok: false, code: 'INVALID_AMOUNT' };
    negative = leading !== '+';
    text = text.slice(1).trim();
  }
  if (text.endsWith('-')) {
    if (negative) return { ok: false, code: 'INVALID_AMOUNT' };
    negative = true;
    text = text.slice(0, -1).trim();
  }

  if (!BODY.test(text)) return { ok: false, code: 'INVALID_AMOUNT' };
  const compact = text.replace(/[\s'’\u00a0]/gu, '');

  const commas = (compact.match(/,/g) ?? []).length;
  const dots = (compact.match(/\./g) ?? []).length;
  let decimal: ',' | '.' | null;

  if (separator === ',' || separator === '.') {
    decimal = compact.includes(separator) ? separator : null;
    const other = separator === ',' ? '.' : ',';
    const otherCount = other === ',' ? commas : dots;
    const ownCount = separator === ',' ? commas : dots;
    if (ownCount > 1) return { ok: false, code: 'INVALID_AMOUNT' };
    if (otherCount > 0) {
      const intPart = compact.split(separator)[0] ?? '';
      if (!isGrouped(intPart, other)) return { ok: false, code: 'INVALID_AMOUNT' };
    }
  } else if (commas > 0 && dots > 0) {
    decimal = compact.lastIndexOf(',') > compact.lastIndexOf('.') ? ',' : '.';
  } else if (commas === 0 && dots === 0) {
    decimal = null;
  } else {
    const sep = commas > 0 ? ',' : '.';
    const count = commas > 0 ? commas : dots;
    if (count > 1) {
      if (!isGrouped(compact, sep)) return { ok: false, code: 'INVALID_AMOUNT' };
      decimal = null;
    } else {
      const [head = '', tail = ''] = compact.split(sep);
      if (tail.length === 3 && head !== '0' && head !== '' && head.length <= 3) {
        return { ok: false, code: 'AMBIGUOUS_AMOUNT' };
      }
      decimal = sep;
    }
  }

  let integerPart: string;
  let fraction = '';
  if (decimal) {
    const at = compact.lastIndexOf(decimal);
    const head = compact.slice(0, at);
    fraction = compact.slice(at + 1);
    const thousands = decimal === ',' ? '.' : ',';
    if (head.includes(thousands) && !isGrouped(head, thousands)) {
      return { ok: false, code: 'INVALID_AMOUNT' };
    }
    integerPart = head.split(thousands).join('');
    if (fraction.includes(',') || fraction.includes('.'))
      return { ok: false, code: 'INVALID_AMOUNT' };
    if (fraction === '') return { ok: false, code: 'INVALID_AMOUNT' };
  } else {
    integerPart = compact.replace(/[.,]/g, '');
  }

  integerPart = integerPart.replace(/^0+(?=\d)/, '');
  if (integerPart === '' || !/^\d+$/.test(integerPart) || (fraction && !/^\d+$/.test(fraction))) {
    return { ok: false, code: 'INVALID_AMOUNT' };
  }
  const isZero = /^0+$/.test(integerPart + fraction);
  const canonical = `${negative && !isZero ? '-' : ''}${integerPart}${fraction ? `.${fraction}` : ''}`;
  return { ok: true, value: canonical };
}

/**
 * Infers a file's decimal separator from unambiguous values (those containing both separators, or a
 * single separator followed by one or two digits). Returns null when the samples carry no evidence or
 * contradict each other; the caller then falls back to per-value rules and asks the user.
 */
export function detectDecimalSeparator(samples: readonly string[]): ',' | '.' | null {
  let comma = 0;
  let dot = 0;
  for (const sample of samples) {
    const text = sample.replace(/[^\d.,]/g, '');
    const hasComma = text.includes(',');
    const hasDot = text.includes('.');
    if (hasComma && hasDot) {
      if (text.lastIndexOf(',') > text.lastIndexOf('.')) comma += 1;
      else dot += 1;
    } else if (hasComma || hasDot) {
      const sep = hasComma ? ',' : '.';
      const parts = text.split(sep);
      if (parts.length === 2) {
        const tail = parts[1] ?? '';
        if (tail.length === 1 || tail.length === 2) {
          if (sep === ',') comma += 1;
          else dot += 1;
        }
      }
    }
  }
  if (comma > 0 && dot === 0) return ',';
  if (dot > 0 && comma === 0) return '.';
  return null;
}
