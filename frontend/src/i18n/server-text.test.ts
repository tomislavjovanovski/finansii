import { describe, expect, it } from 'vitest';
import { translateServerText } from './core';
import { serverPatterns, serverText } from './messages/server';

// One realistic sentence per pattern, in the same order as `serverPatterns`.
const PATTERN_SAMPLES: string[] = [
  'Built-in rule “Fuel stations” (matched “okta”)',
  'Rule “Fuel stations”',
  'Default category of merchant “Lidl”',
  'Category “Groceries” supplied by the bank',
  'This statement is for a USD account, but the selected account is in MKD.',
  'The totals line in the file (debits 925376.00, credits 941380.00) differs from the rows read (debits 924935.00, credits 940939.00). Check that the file is complete.',
  'Password must be at least 12 characters',
  'Password must be at most 128 characters',
  'MKD allows at most 2 decimal places',
  '"abc" is not a decimal amount',
  'Invalid input: expected int, received number',
  'Invalid input: expected string, received undefined',
  'Invalid input: expected "a"',
  'Too small: expected string to have >=3 characters',
  'Too big: expected array to have <=20 items',
  'Too small: expected string to have exactly 4 characters',
  'Too small: expected number to be >=1',
  'Too small: expected number to be >0',
  'Too big: expected number to be <=100',
  'Too big: expected number to be <10',
  'Invalid option: expected one of "ADMIN"|"MEMBER"',
  'Unrecognized key: "extra"',
  'Unrecognized keys: "a", "b"',
  'Invalid string: must match pattern /^[a-z]+$/',
  'A income cannot have a negative amount.',
  'This category is used by 3 transaction(s), 2 rule(s) and 1 merchant(s). Choose another category to move them to.',
  'The file has only 4 columns.',
  '"MERGE" is not available for this kind of match.',
  '5 row(s) still need a decision (import, skip or update).',
  'Parser "nlb" has not been validated against a real sample file',
  '"31x12" is not a recognised date. Choose the date format of the file.',
  '"soon" is not a recognised booking date.',
  'Currency "XYZ" is not supported.',
  'The row is in EUR but the account is in MKD. Currencies are never converted automatically.',
  '"1,234" could mean two different amounts. Choose the file\'s decimal separator.',
  '"abc" is not a valid amount.',
  '"abc" is not a valid balance.',
  'The CSV could not be read (problem near line 7). Check for unbalanced quotes.',
  'The file has 6000 rows; the limit is 5000. Split it into smaller date ranges.',
  'The file is larger than the 5 MB limit.',
  'The file has no row 12.',
  'The workbook has no sheet named "Sheet9".',
  'Column 3',
];

const CYRILLIC = /[\u0400-\u04FF]/;

describe('translateServerText', () => {
  it('translates a known message to Macedonian and leaves English unchanged', () => {
    const text = 'Invalid email or password.';
    expect(translateServerText(text, 'mk')).toBe('Неважечка е-пошта или лозинка.');
    expect(translateServerText(text, 'en')).toBe(text);
  });

  it('translates dynamic messages and keeps their values', () => {
    expect(translateServerText('The file has only 4 columns.', 'mk')).toBe(
      'Датотеката има само 4 колони.',
    );
    expect(translateServerText('A expense cannot have a positive amount.', 'mk')).toBe(
      'Износот на расходот не може да биде позитивен.',
    );
    expect(
      translateServerText('The CSV could not be read. Check for unbalanced quotes.', 'mk'),
    ).not.toContain('undefined');
  });

  it('returns unknown text unchanged', () => {
    const text = 'Something the server has never said before.';
    expect(translateServerText(text, 'mk')).toBe(text);
  });

  it('has a sample sentence for every pattern, producing clean Macedonian', () => {
    expect(PATTERN_SAMPLES).toHaveLength(serverPatterns.length);
    serverPatterns.forEach(([pattern, build], index) => {
      const sample = PATTERN_SAMPLES[index] ?? '';
      const match = pattern.exec(sample);
      expect(match, `pattern #${index} should match "${sample}"`).not.toBeNull();
      const result = build(match as RegExpExecArray);
      expect(result).not.toContain('undefined');
      expect(result).toMatch(CYRILLIC);
      expect(translateServerText(sample, 'mk')).toBe(result);
    });
  });

  it('has no empty translation and none that equals its English key', () => {
    for (const [english, macedonian] of Object.entries(serverText)) {
      expect(macedonian.trim(), english).not.toBe('');
      expect(macedonian, english).not.toBe(english);
    }
  });
});
