import { describe, expect, it } from 'vitest';
import { normalizeText } from '../../../shared/text';
import { BUILTIN_RULES, matchBuiltinRule } from './builtin-rules';
import { DEFAULT_CATEGORIES, categorize, type CategorizationContext } from './engine';

const input = (description: string, outflow = true, counterpartyName: string | null = null) => ({
  description,
  counterpartyName,
  outflow,
});
const key = (description: string, outflow = true) =>
  matchBuiltinRule(input(description, outflow))?.rule.key ?? null;

describe('built-in rule pack: data integrity', () => {
  it('only targets categories that exist in the default set', () => {
    const names = new Set(
      DEFAULT_CATEGORIES.flatMap((group) => [group.name, ...group.children.map((c) => c.name)]),
    );
    for (const entry of BUILTIN_RULES) {
      expect(names.has(entry.categoryName), `${entry.key} -> ${entry.categoryName}`).toBe(true);
    }
  });

  it('never lists the same keyword in two groups, so precedence cannot hide a typo', () => {
    const seen = new Map<string, string>();
    for (const entry of BUILTIN_RULES) {
      for (const term of entry.terms) {
        expect(seen.get(term), `"${term}" in ${entry.key} and ${seen.get(term)}`).toBeUndefined();
        seen.set(term, entry.key);
      }
    }
  });

  it('has unique keys and sensible confidences', () => {
    expect(new Set(BUILTIN_RULES.map((r) => r.key)).size).toBe(BUILTIN_RULES.length);
    for (const entry of BUILTIN_RULES) {
      expect(entry.confidence).toBeGreaterThanOrEqual(50);
      expect(entry.confidence).toBeLessThanOrEqual(95);
    }
  });
});

describe('built-in rule pack: matching', () => {
  it('recognises card-POS style text with a padded city prefix', () => {
    expect(key('KUMANOVO         BP KUMANOVO 3')).toBe('fuel');
    expect(key('SKOPJE           SCM PARKOMAT 5')).toBe('parking');
    expect(key('SKOPJE           CINEPLEXX-CITY MALL')).toBe('entertainment');
    expect(key('SKOPJE           TELEKOM APP')).toBe('telecom');
  });

  it('matches Latin and Cyrillic spellings alike', () => {
    expect(key('ТЕЛЕКОМ АПП')).toBe('telecom');
    expect(key('Провизија · TEST')).toBe('bank-fees');
    expect(key('РЕДОВНА КАМАТА')).toBe('bank-fees');
    expect(key('ЗЕГИН ЦЕНТАР')).toBe('health');
  });

  it('uses whole words only, never fragments', () => {
    expect(key('Solidly built shelf')).toBeNull();
    expect(key('KEKO PRODUCTS')).toBeNull();
    expect(key('SPARKLE CLEANING')).toBeNull();
    expect(key('ABPC SERVICES')).toBeNull();
    expect(key('Pharmacyville')).toBeNull();
  });

  it('respects the transaction direction', () => {
    expect(key('Провизија за услуга', true)).toBe('bank-fees');
    expect(key('Провизија за услуга', false)).toBeNull();
    expect(key('PLATA 12/2026', false)).toBe('salary');
    expect(key('PLATA 12/2026', true)).toBeNull();
  });

  it('prefers a specific brand over the generic word "market"', () => {
    const specific = matchBuiltinRule(input('VERO MARKET SKOPJE'));
    expect(specific?.rule.key).toBe('groceries');
    expect(specific?.rule.confidence).toBeGreaterThanOrEqual(70);
    const generic = matchBuiltinRule(input('KUMANOVO TUS MARKET'));
    expect(generic?.rule.key).toBe('market-generic');
    expect(generic?.rule.confidence).toBeLessThan(70);
  });

  it('is deterministic and silent when nothing matches', () => {
    expect(matchBuiltinRule(input('XQZ 12345'))).toBeNull();
    expect(matchBuiltinRule(input('OKTA 1'))).toEqual(matchBuiltinRule(input('OKTA 1')));
  });
});

describe('built-in pack inside categorize()', () => {
  const ids = Object.fromEntries(
    ['Fuel', 'Groceries', 'Restaurants'].map((name) => [normalizeText(name), `id-${name}`]),
  );
  const context = (overrides: Partial<CategorizationContext> = {}): CategorizationContext => ({
    rules: [],
    merchants: [],
    categoryIdByNormalizedName: new Map(Object.entries(ids)),
    ...overrides,
  });
  const run = (description: string, ctx = context()) =>
    categorize(
      {
        description,
        counterpartyName: null,
        bankReference: null,
        externalReference: null,
        bankCategory: null,
        outflow: true,
      },
      ctx,
    );

  it('categorizes with an explanation naming the group and the matched word', () => {
    const result = run('OKTA PETROL SKOPJE');
    expect(result).toMatchObject({
      categoryId: 'id-Fuel',
      source: 'RULE',
      ruleId: null,
      confidence: 85,
    });
    expect(result.explanation).toContain('Fuel stations');
    expect(result.explanation).toContain('okta');
  });

  it('lets a household rule win over the built-in pack', () => {
    const result = run(
      'OKTA PETROL',
      context({
        rules: [
          {
            id: 'r1',
            name: 'Mine',
            priority: 100,
            matchField: 'DESCRIPTION',
            matchType: 'CONTAINS',
            normalizedPattern: 'okta',
            direction: 'ANY',
            categoryId: 'id-Restaurants',
            merchantId: null,
            confidence: 90,
          },
        ],
      }),
    );
    expect(result.categoryId).toBe('id-Restaurants');
    expect(result.ruleId).toBe('r1');
  });

  it('skips a group whose category the household deleted and keeps looking', () => {
    const noFuel = new Map(Object.entries(ids).filter(([name]) => name !== 'fuel'));
    expect(run('BP PETROL', context({ categoryIdByNormalizedName: noFuel })).categoryId).toBeNull();
  });

  it('beats the bank-supplied category', () => {
    const result = categorize(
      {
        description: 'LIDL SKOPJE',
        counterpartyName: null,
        bankReference: null,
        externalReference: null,
        bankCategory: 'Restaurants',
        outflow: true,
      },
      context(),
    );
    expect(result.categoryId).toBe('id-Groceries');
    expect(result.source).toBe('RULE');
  });
});
