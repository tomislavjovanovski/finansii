import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { Lang, Params } from './define';
import {
  STORAGE_KEY,
  hasMessage,
  localeOf,
  readStoredLanguage,
  setCurrentLanguage,
  translate,
  translateServerText,
  type MessageKey,
} from './core';

interface I18nContextValue {
  lang: Lang;
  locale: string;
  setLang: (lang: Lang) => void;
  t: (key: MessageKey, params?: Params) => string;
  /** Translates text that came from the API or the shared validation schemas. */
  ts: (text: string) => string;
  /** Display name of a category: default categories are stored in English and translated here. */
  categoryName: (name: string) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => {
    const initial = readStoredLanguage();
    // Set before the first render so non-hook code (formatters, API errors) agrees with the UI.
    setCurrentLanguage(initial);
    return initial;
  });

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const setLang = useCallback((next: Lang) => {
    setCurrentLanguage(next);
    setLangState(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Storage may be unavailable (private mode); the choice still applies for this session.
    }
  }, []);

  const value = useMemo<I18nContextValue>(
    () => ({
      lang,
      locale: localeOf(lang),
      setLang,
      t: (key, params) => translate(key, params, lang),
      ts: (text) => translateServerText(text, lang),
      categoryName: (name) =>
        hasMessage(`catname.${name}`)
          ? translate(`catname.${name}` as MessageKey, undefined, lang)
          : name,
    }),
    [lang, setLang],
  );
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const context = useContext(I18nContext);
  if (!context) throw new Error('useI18n must be used within LanguageProvider');
  return context;
}

export function useT(): I18nContextValue['t'] {
  return useI18n().t;
}
