import type { Currency, MoneyDto } from '@finansii/shared';
import { localeOf } from '@/i18n/core';

/**
 * Display-only formatting. Amounts arrive as decimal strings and are handed to Intl as strings,
 * so no JS number (float) is ever created from a monetary value.
 */
export function formatMoney(money: MoneyDto, locale = localeOf()): string {
  return formatAmount(money.amount, money.currency, locale);
}

export function formatAmount(amount: string, currency: Currency, locale = localeOf()): string {
  return new Intl.NumberFormat(locale, { style: 'currency', currency }).format(
    amount as unknown as number,
  );
}

export function formatDate(iso: string, locale = localeOf()): string {
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(new Date(iso));
}

/**
 * Calendar dates (`YYYY-MM-DD`) are shown as dd.MM.yyyy, the North Macedonian convention. Formatted from
 * the string itself, so no timezone conversion can shift the day.
 */
export function formatIsoDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const [year, month, day] = iso.slice(0, 10).split('-');
  return year && month && day ? `${day}.${month}.${year}` : iso;
}
