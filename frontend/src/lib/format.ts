import type { Currency, MoneyDto } from '@finansii/shared';

/**
 * Display-only formatting. Amounts arrive as decimal strings and are handed to Intl as strings,
 * so no JS number (float) is ever created from a monetary value.
 */
export function formatMoney(money: MoneyDto, locale = 'en-GB'): string {
  return formatAmount(money.amount, money.currency, locale);
}

export function formatAmount(amount: string, currency: Currency, locale = 'en-GB'): string {
  return new Intl.NumberFormat(locale, { style: 'currency', currency }).format(
    amount as unknown as number,
  );
}

export function formatDate(iso: string, locale = 'en-GB'): string {
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(new Date(iso));
}
