import { describe, expect, it } from 'vitest';
import { normalizeText } from '../../../shared/text';
import {
  DEFAULT_CATEGORIES,
  categorize,
  detectMerchant,
  isMeaningfulPattern,
  needsReview,
  ruleMatches,
  sortRules,
  type CategorizationContext,
  type CategorizationInput,
  type MerchantDef,
  type RuleDef,
} from './engine';

const rule = (overrides: Partial<RuleDef> & { id: string; pattern?: string }): RuleDef => {
  const { pattern, ...rest } = overrides;
  return {
    name: `Rule ${overrides.id}`,
    priority: 100,
    matchField: 'DESCRIPTION',
    matchType: 'CONTAINS',
    normalizedPattern: normalizeText(pattern ?? 'lidl'),
    direction: 'ANY',
    categoryId: 'cat-groceries',
    merchantId: null,
    confidence: 90,
    ...rest,
  };
};

const merchant = (
  id: string,
  name: string,
  aliases: string[] = [],
  defaultCategoryId: string | null = null,
): MerchantDef => ({
  id,
  name,
  defaultCategoryId,
  normalizedNames: [name, ...aliases].map(normalizeText),
});

const input = (overrides: Partial<CategorizationInput> = {}): CategorizationInput => ({
  description: 'LIDL SKOPJE 0042',
  counterpartyName: null,
  bankReference: null,
  externalReference: null,
  bankCategory: null,
  outflow: true,
  ...overrides,
});

const context = (overrides: Partial<CategorizationContext> = {}): CategorizationContext => ({
  rules: [],
  merchants: [],
  categoryIdByNormalizedName: new Map(),
  ...overrides,
});

describe('rule matching', () => {
  it.each([
    ['CONTAINS', 'lidl', 'LIDL SKOPJE', true],
    ['CONTAINS', 'lid', 'LIDL SKOPJE', true],
    ['CONTAINS', 'kam', 'LIDL SKOPJE', false],
    ['EQUALS', 'lidl skopje', 'Lidl  Skopje', true],
    ['EQUALS', 'lidl', 'LIDL SKOPJE', false],
    ['STARTS_WITH', 'lidl', 'LIDL SKOPJE', true],
    ['STARTS_WITH', 'skopje', 'LIDL SKOPJE', false],
  ] as const)('%s "%s" on "%s" -> %s', (matchType, pattern, description, expected) => {
    const r = rule({ id: 'r', matchType, pattern });
    expect(ruleMatches(r, input({ description }), null)).toBe(expected);
  });

  it('is case-, diacritic- and script-insensitive (Cyrillic rule matches Latin text and vice versa)', () => {
    expect(
      ruleMatches(rule({ id: 'r', pattern: 'ЛИДЛ' }), input({ description: 'Lidl Skopje' }), null),
    ).toBe(true);
    expect(
      ruleMatches(rule({ id: 'r', pattern: 'lidl' }), input({ description: 'ЛИДЛ Скопје' }), null),
    ).toBe(true);
    expect(
      ruleMatches(rule({ id: 'r', pattern: 'šuma' }), input({ description: 'SUMA DOO' }), null),
    ).toBe(true);
  });

  it('matches the chosen field only, or any field', () => {
    const tx = input({
      description: 'POS 123',
      counterpartyName: 'LIDL DOOEL',
      bankReference: 'REF-77',
    });
    expect(
      ruleMatches(rule({ id: 'a', matchField: 'DESCRIPTION', pattern: 'lidl' }), tx, null),
    ).toBe(false);
    expect(
      ruleMatches(rule({ id: 'b', matchField: 'COUNTERPARTY', pattern: 'lidl' }), tx, null),
    ).toBe(true);
    expect(
      ruleMatches(rule({ id: 'c', matchField: 'REFERENCE', pattern: 'ref 77' }), tx, null),
    ).toBe(true);
    expect(
      ruleMatches(rule({ id: 'd', matchField: 'MERCHANT', pattern: 'lidl' }), tx, 'Lidl'),
    ).toBe(true);
    expect(ruleMatches(rule({ id: 'e', matchField: 'MERCHANT', pattern: 'lidl' }), tx, null)).toBe(
      false,
    );
    expect(ruleMatches(rule({ id: 'f', matchField: 'ANY', pattern: 'ref 77' }), tx, null)).toBe(
      true,
    );
  });

  it('honours the direction filter', () => {
    const inflowRule = rule({ id: 'r', direction: 'INFLOW', pattern: 'lidl' });
    expect(ruleMatches(inflowRule, input({ outflow: false }), null)).toBe(true);
    expect(ruleMatches(inflowRule, input({ outflow: true }), null)).toBe(false);
    const outflowRule = rule({ id: 'r', direction: 'OUTFLOW', pattern: 'lidl' });
    expect(ruleMatches(outflowRule, input({ outflow: true }), null)).toBe(true);
    expect(ruleMatches(outflowRule, input({ outflow: false }), null)).toBe(false);
  });

  it('never matches an empty pattern or empty text', () => {
    expect(ruleMatches(rule({ id: 'r', pattern: '' }), input(), null)).toBe(false);
    expect(ruleMatches(rule({ id: 'r', pattern: 'x' }), input({ description: '' }), null)).toBe(
      false,
    );
  });

  it('rejects patterns too short to be meaningful', () => {
    expect(isMeaningfulPattern('ab')).toBe(false);
    expect(isMeaningfulPattern('  - ')).toBe(false);
    expect(isMeaningfulPattern('lidl')).toBe(true);
    expect(isMeaningfulPattern('ЕКО')).toBe(true);
  });
});

describe('rule priority and ordering', () => {
  it('uses the lowest priority number first', () => {
    const rules = [
      rule({ id: 'broad', priority: 200, pattern: 'lidl', categoryId: 'cat-shopping' }),
      rule({ id: 'narrow', priority: 10, pattern: 'lidl skopje', categoryId: 'cat-groceries' }),
    ];
    expect(categorize(input(), context({ rules })).categoryId).toBe('cat-groceries');
  });

  it('breaks priority ties by match type, then pattern length, then id — deterministically', () => {
    const rules = [
      rule({
        id: 'c',
        priority: 5,
        matchType: 'CONTAINS',
        pattern: 'lidl',
        categoryId: 'contains',
      }),
      rule({
        id: 'b',
        priority: 5,
        matchType: 'STARTS_WITH',
        pattern: 'lidl',
        categoryId: 'starts',
      }),
      rule({
        id: 'a',
        priority: 5,
        matchType: 'EQUALS',
        pattern: 'lidl skopje 0042',
        categoryId: 'equals',
      }),
    ];
    expect(sortRules(rules).map((r) => r.id)).toEqual(['a', 'b', 'c']);
    expect(categorize(input(), context({ rules })).categoryId).toBe('equals');
    expect(categorize(input(), context({ rules: [...rules].reverse() })).categoryId).toBe('equals');

    const same = [
      rule({ id: 'z', priority: 5, pattern: 'lidl', categoryId: 'z' }),
      rule({ id: 'y', priority: 5, pattern: 'lidl', categoryId: 'y' }),
    ];
    expect(categorize(input(), context({ rules: same })).categoryId).toBe('y');
  });

  it('prefers the longer pattern among equal match types', () => {
    const rules = [
      rule({ id: 'a', priority: 5, pattern: 'lidl', categoryId: 'short' }),
      rule({ id: 'b', priority: 5, pattern: 'lidl skopje', categoryId: 'long' }),
    ];
    expect(categorize(input(), context({ rules })).categoryId).toBe('long');
  });
});

describe('categorize: sources, merchants and confidence', () => {
  it('returns the rule, its source, confidence and an explanation', () => {
    const result = categorize(
      input(),
      context({ rules: [rule({ id: 'r1', name: 'Lidl → Groceries', confidence: 85 })] }),
    );
    expect(result).toEqual({
      categoryId: 'cat-groceries',
      merchantId: null,
      source: 'RULE',
      ruleId: 'r1',
      confidence: 85,
      explanation: 'Rule “Lidl → Groceries”',
    });
  });

  it('detects a merchant by name or alias as whole words, longest first', () => {
    const merchants = [merchant('m1', 'Lidl', ['LIDL DOOEL']), merchant('m2', 'Lid')];
    expect(detectMerchant(input(), merchants)?.id).toBe('m1');
    expect(
      detectMerchant(input({ description: 'ЛИДЛ ДООЕЛ Скопје' }), [
        merchant('m1', 'Lidl', ['lidl dooel']),
      ])?.id,
    ).toBe('m1');
    expect(detectMerchant(input({ description: 'GOLIDLER' }), merchants)).toBeNull();
    expect(
      detectMerchant(input({ description: 'x', counterpartyName: 'Lidl DOOEL' }), merchants)?.id,
    ).toBe('m1');
  });

  it('uses the merchant default category when no rule matches', () => {
    const merchants = [merchant('m1', 'Lidl', [], 'cat-groceries')];
    expect(categorize(input(), context({ merchants }))).toMatchObject({
      categoryId: 'cat-groceries',
      merchantId: 'm1',
      source: 'RULE',
      ruleId: null,
      confidence: 90,
    });
  });

  it('lets a rule beat the merchant default, and a MERCHANT rule use the detected merchant name', () => {
    const merchants = [merchant('m1', 'Lidl', [], 'cat-groceries')];
    const rules = [
      rule({
        id: 'r',
        matchField: 'MERCHANT',
        pattern: 'lidl',
        categoryId: 'cat-bulk',
        priority: 1,
      }),
    ];
    const result = categorize(input(), context({ merchants, rules }));
    expect(result).toMatchObject({ categoryId: 'cat-bulk', merchantId: 'm1', ruleId: 'r' });
  });

  it('lets a rule assign its own merchant', () => {
    const rules = [rule({ id: 'r', merchantId: 'm-rule' })];
    expect(categorize(input(), context({ rules })).merchantId).toBe('m-rule');
  });

  it('honours a bank-supplied category that names one of the household categories, with lower confidence', () => {
    const map = new Map([[normalizeText('Food & Drink'), 'cat-food']]);
    const result = categorize(
      input({ description: 'NO RULE HERE', bankCategory: 'food & drink' }),
      context({ categoryIdByNormalizedName: map }),
    );
    expect(result).toMatchObject({ categoryId: 'cat-food', source: 'BANK', confidence: 60 });
    expect(
      categorize(
        input({ description: 'x', bankCategory: 'Unknown' }),
        context({ categoryIdByNormalizedName: map }),
      ).source,
    ).toBe('UNCATEGORIZED');
  });

  it('prefers a rule over the bank category', () => {
    const map = new Map([[normalizeText('Food'), 'cat-food']]);
    const result = categorize(
      input({ bankCategory: 'Food' }),
      context({ rules: [rule({ id: 'r' })], categoryIdByNormalizedName: map }),
    );
    expect(result.source).toBe('RULE');
  });

  it('leaves unmatched transactions uncategorized, keeping a detected merchant', () => {
    expect(categorize(input({ description: 'MYSTERY' }), context())).toEqual({
      categoryId: null,
      merchantId: null,
      source: 'UNCATEGORIZED',
      ruleId: null,
      confidence: null,
      explanation: null,
    });
    expect(categorize(input(), context({ merchants: [merchant('m1', 'Lidl')] })).merchantId).toBe(
      'm1',
    );
  });

  it('is deterministic', () => {
    const ctx = context({ rules: [rule({ id: 'r' })], merchants: [merchant('m1', 'Lidl')] });
    expect(categorize(input(), ctx)).toEqual(categorize(input(), ctx));
  });
});

describe('needsReview', () => {
  it('flags uncategorized and low-confidence automatic results, never manual ones or transfers', () => {
    expect(
      needsReview({ type: 'EXPENSE', categorySource: 'UNCATEGORIZED', categoryConfidence: null }),
    ).toBe(true);
    expect(needsReview({ type: 'EXPENSE', categorySource: 'RULE', categoryConfidence: 60 })).toBe(
      true,
    );
    expect(needsReview({ type: 'EXPENSE', categorySource: 'BANK', categoryConfidence: 60 })).toBe(
      true,
    );
    expect(needsReview({ type: 'EXPENSE', categorySource: 'RULE', categoryConfidence: 90 })).toBe(
      false,
    );
    expect(
      needsReview({ type: 'EXPENSE', categorySource: 'MANUAL', categoryConfidence: 100 }),
    ).toBe(false);
    expect(
      needsReview({ type: 'TRANSFER', categorySource: 'UNCATEGORIZED', categoryConfidence: null }),
    ).toBe(false);
  });
});

describe('default categories', () => {
  it('cover the brief: 8 groups, parent/child only, unique names within a group', () => {
    expect(DEFAULT_CATEGORIES.map((c) => c.name)).toEqual([
      'Income',
      'Housing',
      'Food',
      'Transportation',
      'Family',
      'Lifestyle',
      'Financial',
      'Other',
    ]);
    for (const parent of DEFAULT_CATEGORIES) {
      const names = parent.children.map((child) => child.name);
      expect(new Set(names).size).toBe(names.length);
    }
    const all = DEFAULT_CATEGORIES.flatMap((parent) => parent.children.map((child) => child.name));
    for (const expected of [
      'Salary',
      'Groceries',
      'Fuel',
      'Healthcare',
      'Subscriptions',
      'Loan Payments',
      'Uncategorized',
    ]) {
      expect(all).toContain(expected);
    }
    expect(
      DEFAULT_CATEGORIES.find((c) => c.name === 'Financial')?.children.find(
        (c) => c.name === 'Savings',
      )?.kind,
    ).toBe('SAVINGS');
    expect(DEFAULT_CATEGORIES[0]?.kind).toBe('INCOME');
  });
});
