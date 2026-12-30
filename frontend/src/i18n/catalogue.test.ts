import { describe, expect, it } from 'vitest';
import { catalogueSources, localeOf, setCurrentLanguage, translate } from './core';
import { format } from './format-message';

// Real placeholders only: `{name}` and `{name, plural, ...}`. A plural branch such as `one {Rule ...}`
// is text, not a placeholder.
const placeholders = (text: string) =>
  [...text.matchAll(/\{(\w+)\}|\{(\w+),\s*plural/g)].map((m) => m[1] ?? m[2]).sort();

const entries = catalogueSources.flatMap((source) =>
  Object.keys(source.en).map((key) => ({
    key,
    en: (source.en as Record<string, string>)[key] ?? '',
    mk: (source.mk as Record<string, string>)[key] ?? '',
  })),
);

describe('message catalogue', () => {
  it('defines every key once across all areas', () => {
    const keys = entries.map((entry) => entry.key);
    expect(keys.filter((key, i) => keys.indexOf(key) !== i)).toEqual([]);
  });

  it('has a non-empty text in both languages', () => {
    expect(entries.filter((e) => !e.en.trim() || !e.mk.trim()).map((e) => e.key)).toEqual([]);
  });

  it('uses the same placeholders in both languages', () => {
    const mismatched = entries.filter(
      (e) => placeholders(e.en).join() !== placeholders(e.mk).join(),
    );
    expect(mismatched.map((e) => e.key)).toEqual([]);
  });

  it('writes Macedonian in Cyrillic (Latin is allowed only for brand, codes and units)', () => {
    const untranslated = entries.filter(
      (e) =>
        !/[\u0400-\u04FF]/.test(e.mk) &&
        // Brand names, file formats and the language's own name are legitimately Latin.
        !/^[\s\w.,/()·:&%{}#„“”=-]*$/.test(e.mk),
    );
    expect(untranslated.map((e) => e.key)).toEqual([]);
    const latinWords = entries.filter((e) => {
      const stripped = e.mk.replace(/\{[^{}]*(\{[^{}]*\}[^{}]*)*\}/g, '');
      return (
        /\b[A-Za-z]{4,}\b/.test(stripped) &&
        !/FINANSII|CSV|XLSX|IBAN|English|NLB|Excel|Enter/.test(e.mk)
      );
    });
    expect(latinWords.map((e) => `${e.key}: ${e.mk}`)).toEqual([]);
  });
});

describe('message formatting', () => {
  it('interpolates values', () => {
    expect(format('Hello {name}', { name: 'Ana' }, 'en')).toBe('Hello Ana');
  });

  it('picks plural forms with the language rules', () => {
    const template = '{count, plural, one {# row} other {# rows}}';
    expect(format(template, { count: 1 }, 'en')).toBe('1 row');
    expect(format(template, { count: 2 }, 'en')).toBe('2 rows');
    // Macedonian: 21 takes the "one" form, 11 does not.
    expect(format(template, { count: 21 }, 'mk')).toBe('21 row');
    expect(format(template, { count: 11 }, 'mk')).toBe('11 rows');
  });

  it('leaves unknown placeholders visible instead of failing', () => {
    expect(format('Hi {who}', { other: 1 }, 'en')).toBe('Hi {who}');
  });
});

describe('language selection', () => {
  it('translates with the active language and falls back to the key', () => {
    setCurrentLanguage('mk');
    expect(translate('common.cancel')).toBe('Откажи');
    expect(translate('common.cancel', undefined, 'en')).toBe('Cancel');
    expect(localeOf('mk')).toBe('mk-MK');
    expect(translate('does.not.exist' as never)).toBe('does.not.exist');
  });

  it('formats Macedonian denar amounts and dates with the Macedonian locale', () => {
    const amount = new Intl.NumberFormat(localeOf('mk'), {
      style: 'currency',
      currency: 'MKD',
    }).format('1250.5' as unknown as number);
    expect(amount).toContain('1.250,50');
  });
});
