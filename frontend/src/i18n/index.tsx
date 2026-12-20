import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { dictionaries, type Dictionary, type Language } from './dictionaries';

type Vars = Record<string, string | number>;

interface I18nValue {
  lang: Language;
  dir: 'ltr' | 'rtl';
  isRtl: boolean;
  t: (path: string, vars?: Vars) => string;
  tp: (path: string, count: number, vars?: Vars) => string;
  setLang: (lang: Language) => void;
  formatDate: (value: string | Date, options?: Intl.DateTimeFormatOptions) => string;
  formatDateTime: (value: string | Date) => string;
  formatNumber: (value: number) => string;
}

const I18nContext = createContext<I18nValue | null>(null);

function readPath(source: unknown, path: string): string | undefined {
  return path.split('.').reduce<unknown>((acc, part) => {
    if (acc && typeof acc === 'object' && part in (acc as Record<string, unknown>)) {
      return (acc as Record<string, unknown>)[part];
    }
    return undefined;
  }, source) as string | undefined;
}

function interpolate(template: string, vars?: Vars): string {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (match, key: string) =>
    key in vars ? String(vars[key]) : match,
  );
}

export function I18nProvider({
  children,
  initialLanguage: start = 'en',
}: {
  children: ReactNode;
  /** The account's language, as the session supplies it. */
  initialLanguage?: Language;
}) {
  const [lang, setLangState] = useState<Language>(() => start);
  const dir = lang === 'ar' ? 'rtl' : 'ltr';

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = dir;
  }, [lang, dir]);

  const setLang = useCallback((next: Language) => setLangState(next), []);

  const t = useCallback(
    (path: string, vars?: Vars) => {
      const dict: Dictionary = dictionaries[lang];
      const value = readPath(dict, path) ?? readPath(dictionaries.en, path) ?? path;
      return interpolate(value, vars);
    },
    [lang],
  );

  // Counted nouns need a plural form per language: English has one/other,
  // Arabic has zero/one/two/few/many/other. Keys live next to the singular as
  // `key_one`, `key_two`, and so on.
  const tp = useCallback(
    (path: string, count: number, vars?: Vars) => {
      const dict: Dictionary = dictionaries[lang];
      const rule = new Intl.PluralRules(lang === 'ar' ? 'ar-EG' : 'en-GB').select(count);
      const withCount = { count, ...vars };
      for (const key of [`${path}_${rule}`, `${path}_other`, path]) {
        const value = readPath(dict, key) ?? readPath(dictionaries.en, key);
        if (value) return interpolate(value, withCount);
      }
      return path;
    },
    [lang],
  );

  const formatDate = useCallback(
    (value: string | Date, options?: Intl.DateTimeFormatOptions) =>
      new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG' : 'en-GB', options ?? { dateStyle: 'medium' }).format(
        typeof value === 'string' ? new Date(value) : value,
      ),
    [lang],
  );

  const formatDateTime = useCallback(
    (value: string | Date) =>
      new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG' : 'en-GB', {
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(typeof value === 'string' ? new Date(value) : value),
    [lang],
  );

  const formatNumber = useCallback(
    (value: number) => new Intl.NumberFormat(lang === 'ar' ? 'ar-EG' : 'en-GB').format(value),
    [lang],
  );

  const value = useMemo<I18nValue>(
    () => ({ lang, dir, isRtl: dir === 'rtl', t, tp, setLang, formatDate, formatDateTime, formatNumber }),
    [lang, dir, t, tp, setLang, formatDate, formatDateTime, formatNumber],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nValue {
  const context = useContext(I18nContext);
  if (!context) throw new Error('useI18n must be used inside I18nProvider');
  return context;
}

export type { Language };
