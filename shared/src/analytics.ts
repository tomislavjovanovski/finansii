import { z } from 'zod';
import { currencySchema, isoDateSchema, uuidSchema, type Currency } from './common';

/**
 * `personal`: the requesting member's own accounts (shared and private).
 * `family`: the household's shared accounts only. Private accounts never appear in family figures.
 */
export const ANALYTICS_SCOPES = ['personal', 'family'] as const;
export type AnalyticsScope = (typeof ANALYTICS_SCOPES)[number];

export const MAX_ANALYTICS_RANGE_DAYS = 366 * 5;

export const analyticsQuerySchema = z
  .strictObject({
    scope: z.enum(ANALYTICS_SCOPES).default('personal'),
    from: isoDateSchema,
    to: isoDateSchema,
    /** Amounts in different currencies are never added together; defaults to the household currency. */
    currency: currencySchema.optional(),
    accountId: uuidSchema.optional(),
  })
  .refine((value) => value.from <= value.to, {
    path: ['to'],
    message: 'The end date must not be before the start date',
  })
  .refine(
    (value) =>
      (Date.parse(`${value.to}T00:00:00Z`) - Date.parse(`${value.from}T00:00:00Z`)) / 86_400_000 <=
      MAX_ANALYTICS_RANGE_DAYS,
    { path: ['to'], message: 'The period can be at most 5 years' },
  );
export type AnalyticsQuery = z.infer<typeof analyticsQuerySchema>;

/** Decimal string in the response currency, e.g. "12345.50". Expenses are positive numbers. */
export type DecimalString = string;

/** Money that moved between two of your accounts in different currencies, e.g. USD -> MKD. */
export interface ConversionTotalDto {
  /** The currency on the other side of the conversion. */
  currency: Currency;
  /** Amount in the currency of this view. */
  amount: DecimalString;
  /** Amount in the other currency. */
  otherAmount: DecimalString;
  /** Units of the receiving currency per 1 unit of the sending currency, from your own transactions. */
  rate: string | null;
  count: number;
}

export interface AnalyticsSummaryDto {
  /** Income, net of reversals/refunds booked against income. */
  income: DecimalString;
  /** The part of `income` that arrived by converting another currency (e.g. USD -> MKD). */
  incomeConverted: DecimalString;
  /** The part of `income` that comes from declared foreign income rather than imported transactions. */
  incomeDeclared: DecimalString;
  /** Spending as a positive number, net of refunds. */
  expenses: DecimalString;
  /** income - expenses. Cash flow of the period: it is NOT a bank balance. */
  net: DecimalString;
  /** Net money moved into savings accounts (inflows minus outflows of transfers on SAVINGS accounts). */
  saved: DecimalString;
  /** saved / income as a percentage with one decimal; null when there is no income. */
  savingsRate: string | null;
  transactionCount: number;
}

export interface AnalyticsCategoryDto {
  /** null = uncategorized spending. */
  categoryId: string | null;
  name: string | null;
  parentName: string | null;
  amount: DecimalString;
  /** Share of total expenses, one decimal. */
  share: string | null;
  transactionCount: number;
}

export interface AnalyticsMerchantDto {
  merchantId: string;
  name: string;
  amount: DecimalString;
  transactionCount: number;
}

export interface AnalyticsTrendPointDto {
  /** `YYYY-MM-DD` for day granularity, `YYYY-MM` for month granularity. */
  period: string;
  income: DecimalString;
  expenses: DecimalString;
  net: DecimalString;
}

export interface AnalyticsOverviewDto {
  scope: AnalyticsScope;
  from: string;
  to: string;
  currency: Currency;
  /** Currencies that have transactions in this scope and period (to offer a switch). */
  currencies: Currency[];
  granularity: 'day' | 'month';
  summary: AnalyticsSummaryDto;
  /** Money received here from converting another currency; already included in `summary.income`. */
  conversionsIn: ConversionTotalDto[];
  /** Money converted away from this currency into another; neither income nor expense. */
  conversionsOut: ConversionTotalDto[];
  /** Own-account transfers left out of income and expenses (gross outflow, positive). */
  transfersExcluded: { count: number; amount: DecimalString };
  /** Spending that still has no category. */
  uncategorized: { count: number; amount: DecimalString };
  categories: AnalyticsCategoryDto[];
  merchants: AnalyticsMerchantDto[];
  trend: AnalyticsTrendPointDto[];
  /** Cancelled and pending items are not counted; pending is reported so nothing is hidden. */
  pendingCount: number;
}

/** How much of income received in a foreign currency was converted, and how much of that has been spent. */
export interface ForeignIncomeDto {
  currency: Currency;
  /** Income received in this currency during the period. */
  received: DecimalString;
  /** Converted into another currency during the period. */
  convertedOut: DecimalString;
  /** convertedOut / received as a percentage; null when nothing was received. */
  convertedShare: string | null;
  /** received - convertedOut: what the period's flow left in this currency (not a balance). */
  remaining: DecimalString;
  conversions: {
    currency: Currency;
    /** What the conversions paid out in this (foreign) currency. */
    foreignAmount: DecimalString;
    /** What arrived in the local currency. */
    localAmount: DecimalString;
    rate: string | null;
    count: number;
  }[];
  /** Spending in the local currency during the period, and what it is worth in the foreign currency. */
  spent: {
    currency: Currency;
    amount: DecimalString;
    foreignEquivalent: DecimalString | null;
  } | null;
}

export interface ForeignIncomeResponseDto {
  scope: AnalyticsScope;
  from: string;
  to: string;
  sources: ForeignIncomeDto[];
}
