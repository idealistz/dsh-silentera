export type Locale = 'zh' | 'en'

export function resolveLocale(appLocale: string, saved: string | null | undefined): Locale {
  if (saved === 'zh' || saved === 'en') return saved
  return appLocale.toLowerCase().startsWith('zh') ? 'zh' : 'en'
}

export function tr(locale: Locale, zh: string, en: string): string {
  return locale === 'en' ? en : zh
}