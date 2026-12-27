import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import { EN_MESSAGES } from './en.ts'
import { ES_MESSAGES, type MessageKey } from './es.ts'
import { isLocale, LOCALES, type Locale } from './types.ts'

export { isLocale, LOCALES, type Locale, type MessageKey }

export const STORAGE_KEY = 'ccna-mentor:locale'

export type TranslationParams = Readonly<Record<string, string | number>>

const DICTIONARIES: Readonly<Record<Locale, Readonly<Record<MessageKey, string>>>> = {
  es: ES_MESSAGES,
  en: EN_MESSAGES,
}

export function interpolate(template: string, params?: TranslationParams): string {
  if (params === undefined) return template
  return template.replace(/\{(\w+)\}/g, (match, key: string) =>
    Object.prototype.hasOwnProperty.call(params, key) ? String(params[key]) : match,
  )
}

export function translate(
  locale: Locale,
  key: MessageKey,
  params?: TranslationParams,
): string {
  return interpolate(DICTIONARIES[locale][key], params)
}

export function resolveInitialLocale(): Locale {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY)
    if (isLocale(stored)) return stored
  } catch {
    // Storage may be unavailable in restricted contexts.
  }

  try {
    const browserLang = window.navigator.language.toLowerCase()
    if (browserLang.startsWith('en')) return 'en'
  } catch {
    // Fallback below.
  }

  return 'es'
}

export function persistLocale(locale: Locale): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, locale)
  } catch {
    // Storage may be unavailable in restricted contexts.
  }
}

export interface I18nContextValue {
  readonly locale: Locale
  readonly setLocale: (locale: Locale) => void
  readonly t: (key: MessageKey, params?: TranslationParams) => string
}

const I18nContext = createContext<I18nContextValue | null>(null)

export function I18nProvider({ children }: { readonly children: ReactNode }) {
  const [locale, setLocale] = useState<Locale>(resolveInitialLocale)

  useEffect(() => {
    document.documentElement.lang = locale
    persistLocale(locale)
  }, [locale])

  const t = useCallback(
    (key: MessageKey, params?: TranslationParams) => translate(locale, key, params),
    [locale],
  )

  const value = useMemo<I18nContextValue>(() => ({ locale, setLocale, t }), [locale, t])

  return createElement(I18nContext.Provider, { value }, children)
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext)
  if (ctx === null) {
    throw new Error('useI18n must be used within an I18nProvider')
  }
  return ctx
}
