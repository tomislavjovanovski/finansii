import { DEFAULT_LANGUAGE, LANGUAGES, type Lang, type Params } from './define';
import { format } from './format-message';
import { accounts } from './messages/accounts';
import { analytics } from './messages/analytics';
import { auth } from './messages/auth';
import { categorization } from './messages/categorization';
import { foreignIncome } from './messages/foreignIncome';
import { common } from './messages/common';
import { dashboard } from './messages/dashboard';
import { imports } from './messages/imports';
import { layout } from './messages/layout';
import { members } from './messages/members';
import { serverPatterns, serverText } from './messages/server';
import { settings } from './messages/settings';
import { transactions } from './messages/transactions';

const sources = [
  common,
  layout,
  auth,
  settings,
  members,
  accounts,
  dashboard,
  transactions,
  imports,
  categorization,
  analytics,
  foreignIncome,
] as const;

type KeysOf<T> = T extends { en: infer E } ? keyof E : never;
export type MessageKey = KeysOf<(typeof sources)[number]>;

const catalogue: Record<Lang, Record<string, string>> = {
  en: Object.assign({}, ...sources.map((source) => source.en)) as Record<string, string>,
  mk: Object.assign({}, ...sources.map((source) => source.mk)) as Record<string, string>,
};

/** Exposed for the catalogue consistency tests. */
export const catalogueSources = sources;

export const STORAGE_KEY = 'finansii-lang';

let current: Lang = DEFAULT_LANGUAGE;

export function currentLanguage(): Lang {
  return current;
}

export function setCurrentLanguage(lang: Lang): void {
  current = lang;
}

export function isLang(value: unknown): value is Lang {
  return typeof value === 'string' && (LANGUAGES as readonly string[]).includes(value);
}

export function readStoredLanguage(): Lang {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    return isLang(stored) ? stored : DEFAULT_LANGUAGE;
  } catch {
    return DEFAULT_LANGUAGE;
  }
}

/** BCP 47 locale used for numbers, currencies and dates. */
export function localeOf(lang: Lang = current): string {
  return lang === 'mk' ? 'mk-MK' : 'en-GB';
}

/** True when the catalogue defines this key (used for optional translations such as default category names). */
export function hasMessage(key: string): boolean {
  return key in catalogue.en;
}

export function translate(key: MessageKey, params?: Params, lang: Lang = current): string {
  const template = catalogue[lang][key] ?? catalogue.en[key] ?? key;
  return format(template, params, lang);
}

/**
 * The API answers in English with a stable `code`. Known messages (validation text from the shared schemas
 * and the server's user-facing errors) are shown in the active language; anything unknown is shown as
 * received, never hidden.
 */
export function translateServerText(text: string, lang: Lang = current): string {
  if (lang === 'en') return text;
  const exact = serverText[text];
  if (exact) return exact;
  for (const [pattern, build] of serverPatterns) {
    const match = pattern.exec(text);
    if (match) return build(match);
  }
  return text;
}
