import type { Locale } from '../i18n/types.ts'

export const DOMAIN_NAMES: Readonly<Record<string, string>> = {
  '1.0': '1.0 Network Fundamentals',
  '2.0': '2.0 Network Access',
  '3.0': '3.0 IP Connectivity',
  '4.0': '4.0 IP Services',
  '5.0': '5.0 Security Fundamentals',
  '6.0': '6.0 Automation and Programmability',
}

export function formatDomainName(domainId: string): string {
  return DOMAIN_NAMES[domainId] ?? domainId.replace(/-/g, ' ')
}

export function formatPercent(value: number): string {
  return `${Math.round(value * 100)}%`
}

export function formatDate(iso: string, locale: Locale = 'es'): string {
  const dateLocale = locale === 'en' ? 'en-US' : 'es-ES'
  return new Date(`${iso}T00:00:00`).toLocaleDateString(dateLocale, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
}
