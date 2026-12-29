export type Lang = 'mk' | 'en';
export const LANGUAGES: readonly Lang[] = ['mk', 'en'];
export const DEFAULT_LANGUAGE: Lang = 'mk';

export type Params = Record<string, string | number>;

/**
 * One catalogue per UI area. Both languages must define exactly the same keys; the compiler enforces it,
 * so a screen can never ship with a missing translation. English is the reference text (tests and docs).
 */
export function defineMessages<K extends string>(messages: {
  en: Record<K, string>;
  mk: Record<K, string>;
}): { en: Record<K, string>; mk: Record<K, string> } {
  return messages;
}
