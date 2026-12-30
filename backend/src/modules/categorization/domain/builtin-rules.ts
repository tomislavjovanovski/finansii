import type { RuleDirection } from './engine';
import { normalizeText } from '../../../shared/text';

/**
 * Built-in categorization knowledge for everyday spending in North Macedonia, so a fresh import is mostly
 * categorized without the user writing a single rule. It is plain, auditable data: keyword groups matched
 * as WHOLE WORDS on the normalized text (Latin and Cyrillic spellings fold to the same letters), each mapped
 * to one of the default categories.
 *
 * Precedence (see `categorize`): a manual choice, then the household's own rules, then a merchant's default
 * category, then this pack, then the bank's own category. Generic words carry a lower confidence so they
 * land in the review queue instead of being silently trusted. Brand names are common public brands; the
 * list is a starting point and is meant to grow from real usage, never to be treated as complete.
 *
 * Order matters: the first entry with a matching term wins, so more specific groups come first.
 */
export interface BuiltinRule {
  key: string;
  /** Shown in the explanation of the result. */
  label: string;
  /** Name of a default category (English, as seeded). */
  categoryName: string;
  terms: readonly string[];
  direction: RuleDirection;
  confidence: number;
}

const rule = (
  key: string,
  label: string,
  categoryName: string,
  terms: string[],
  options: { direction?: RuleDirection; confidence?: number } = {},
): BuiltinRule => ({
  key,
  label,
  categoryName,
  terms: terms.map((term) => normalizeText(term)).filter(Boolean),
  direction: options.direction ?? 'ANY',
  confidence: options.confidence ?? 80,
});

export const BUILTIN_RULES: readonly BuiltinRule[] = [
  rule(
    'bank-fees',
    'Bank fees and interest',
    'Bank Fees',
    ['provizija', 'nadomest', 'kamata', 'bank fee'],
    {
      direction: 'OUTFLOW',
      confidence: 85,
    },
  ),
  // Cash taken out at a bank terminal. Money leaves the account but is not spending on a category yet.
  rule(
    'atm',
    'ATM and cash withdrawal',
    'Cash Withdrawal',
    [
      'atm',
      'bankomat',
      'nlb banka ad',
      'stopanska banka ad',
      'komercijalna banka ad',
      'halk banka ad',
      'ohridska banka ad',
      'sparkasse banka ad',
      'tti banka ad',
    ],
    { direction: 'OUTFLOW', confidence: 85 },
  ),
  rule('salary', 'Salary', 'Salary', ['plata', 'salary'], { direction: 'INFLOW' }),
  rule(
    'fuel',
    'Fuel stations',
    'Fuel',
    [
      'okta',
      'makpetrol',
      'lukoil',
      'shell',
      'eko',
      'bp',
      'omv',
      'petrol',
      'benzinska',
      'gorivo',
      'fuel',
    ],
    { confidence: 85 },
  ),
  rule('tolls', 'Road tolls', 'Tolls', ['jpdp', 'patarina', 'autoput', 'naplata na patarina'], {
    direction: 'OUTFLOW',
    confidence: 85,
  }),
  rule('parking', 'Parking', 'Parking', ['parkomat', 'parking', 'parkiraliste'], {
    confidence: 85,
  }),
  rule('taxi', 'Taxi and public transport', 'Public Transport', [
    'taxi',
    'taksi',
    'uber',
    'bolt',
    'jsp',
    'autobuska',
  ]),
  rule('car-service', 'Car service', 'Car Maintenance', [
    'vulkanizer',
    'autoservis',
    'auto servis',
    'car wash',
    'avtomivnica',
    'avto delovi',
  ]),
  rule('delivery', 'Food delivery', 'Delivery', ['wolt', 'glovo'], { confidence: 85 }),
  rule('coffee', 'Coffee shops', 'Coffee', ['coffee', 'kafe', 'cafe', 'caffe', 'espresso'], {
    confidence: 75,
  }),
  rule(
    'restaurants',
    'Restaurants and fast food',
    'Restaurants',
    [
      'restaurant',
      'restoran',
      'pizza',
      'pizzeria',
      'burger',
      'mcdonalds',
      'kfc',
      'grill',
      'kafana',
      'bistro',
      'sushi',
      'fast food',
    ],
    { confidence: 75 },
  ),
  rule(
    'groceries',
    'Supermarkets and groceries',
    'Groceries',
    [
      'vero',
      'ramstore',
      'tinex',
      'kam',
      'stokomak',
      'lidl',
      'spar',
      'superkit',
      'super market',
      'supermarket',
      'mini market',
      'minimarket',
      'pekara',
      'mesara',
    ],
    { confidence: 85 },
  ),
  rule('market-generic', 'Market (generic word)', 'Groceries', ['market'], { confidence: 65 }),
  rule('health', 'Pharmacy and health', 'Healthcare', [
    'apteka',
    'pharmacy',
    'zegin',
    'sopharmacy',
    'benu',
    'dr max',
    'klinika',
    'bolnica',
    'hospital',
    'ambulanta',
    'stomatolog',
    'dental',
    'laboratorija',
  ]),
  rule('clothing', 'Clothing and footwear', 'Clothing', [
    'waikiki',
    'zara',
    'defacto',
    'reserved',
    'new yorker',
    'sport vision',
    'sportvision',
    'deichmann',
    'pepco',
    'terranova',
    'tezenis',
    'calzedonia',
    'fashion',
    'moda',
    'obuvki',
    'odezda',
    'buzz',
  ]),
  rule(
    'education',
    'Education',
    'Education',
    ['skola', 'school', 'univerzitet', 'university', 'gradinka', 'kindergarten'],
    {
      confidence: 70,
    },
  ),
  rule(
    'entertainment',
    'Cinema and entertainment',
    'Entertainment',
    ['cineplexx', 'kino', 'cinema', 'teatar', 'theatre', 'bowling', 'karting'],
    {
      confidence: 85,
    },
  ),
  rule(
    'subscriptions',
    'Streaming and subscriptions',
    'Subscriptions',
    [
      'netflix',
      'spotify',
      'disney',
      'hbo',
      'icloud',
      'youtube',
      'chatgpt',
      'openai',
      'anthropic',
      'claude',
      'apple com bill',
    ],
    { confidence: 85 },
  ),
  rule('online-shopping', 'Electronics and online shopping', 'Shopping', [
    'setec',
    'neptun',
    'gigatron',
    'technomarket',
    'ikea',
    'jysk',
    'amazon',
    'aliexpress',
    'temu',
    'shein',
    'ebay',
  ]),
  rule('gaming', 'Gaming and digital stores', 'Entertainment', [
    'playstation',
    'steam',
    'xbox',
    'nintendo',
  ]),
  rule('travel', 'Travel and accommodation', 'Travel', [
    'wizz',
    'ryanair',
    'booking',
    'airbnb',
    'hotel',
    'hostel',
    'airline',
    'airlines',
  ]),
  rule('telecom', 'Telecom and internet', 'Internet', ['telekom', 'a1'], { confidence: 75 }),
  rule(
    'electricity',
    'Electricity',
    'Electricity',
    ['evn', 'elem', 'elektrodistribucija', 'struja'],
    { confidence: 85 },
  ),
  rule('water', 'Water utility', 'Water', ['vodovod'], { confidence: 85 }),
  rule('heating', 'Heating', 'Heating', ['toplifikacija', 'balkan energy'], { confidence: 85 }),
  rule('loans', 'Loan payments', 'Loan Payments', ['kredit', 'otplata na', 'loan'], {
    direction: 'OUTFLOW',
    confidence: 75,
  }),
  rule('rent', 'Rent', 'Rent', ['kirija'], { direction: 'OUTFLOW' }),
  // Paying off a credit card from the account: debt service, not spending on goods.
  rule(
    'card-repayment',
    'Credit card repayment',
    'Loan Payments',
    ['mastercard', 'visa classic', 'visa revolving'],
    {
      direction: 'OUTFLOW',
      confidence: 75,
    },
  ),
  // Generic fallbacks last, at a confidence below the review threshold so a person confirms them.
  rule('paypal-generic', 'PayPal purchase (generic)', 'Shopping', ['paypal'], { confidence: 60 }),
  rule('deposit-generic', 'Incoming payment (generic)', 'Other Income', ['uplata'], {
    direction: 'INFLOW',
    confidence: 60,
  }),
];

export interface BuiltinMatch {
  rule: BuiltinRule;
  term: string;
}

/** First built-in group with a term that appears as whole words in the counterparty or description. */
export function matchBuiltinRule(
  input: { description: string; counterpartyName: string | null; outflow: boolean },
  rules: readonly BuiltinRule[] = BUILTIN_RULES,
): BuiltinMatch | null {
  const haystacks = [normalizeText(input.counterpartyName ?? ''), normalizeText(input.description)]
    .filter(Boolean)
    .map((text) => ` ${text} `);
  if (haystacks.length === 0) return null;
  for (const candidate of rules) {
    if (candidate.direction === 'INFLOW' && input.outflow) continue;
    if (candidate.direction === 'OUTFLOW' && !input.outflow) continue;
    for (const term of candidate.terms) {
      if (haystacks.some((haystack) => haystack.includes(` ${term} `))) {
        return { rule: candidate, term };
      }
    }
  }
  return null;
}
