import type { HealthBody, Meta, Readiness } from '@ccna/shared'
import { request } from './client.ts'

interface DomainStat {
  domainId: string
  weight: number
  accuracy: number
  breakdownSamples: number
}

export interface OverviewStats {
  readiness: number
  readinessDetails: Readiness
  coverage: number
  daysSinceStudy: number
  retention: number
  dueCards: number
  learnedCards: number
  streakDays: number
  recentMockScores: number[]
}

export interface TopicDetail {
  id: string
  domainId: string
  name: string
  objectives: string[]
  note: string
  generatorIds: string[]
  questions: unknown[]
  cards: unknown[]
}

function isHealthBody(value: unknown): value is HealthBody {
  if (value === null || typeof value !== 'object') return false
  if (!('status' in value) || !('version' in value) || !('content' in value)) {
    return false
  }
  const { status, version, content } = value as {
    status: unknown
    version: unknown
    content: unknown
  }
  return (
    (status === 'ok' || status === 'degraded') &&
    typeof version === 'string' &&
    content !== null &&
    typeof content === 'object' &&
    'questions' in content &&
    typeof (content as { questions: unknown }).questions === 'number'
  )
}

export async function fetchHealth(): Promise<HealthBody> {
  const response = await fetch('/api/health', {
    headers: { accept: 'application/json' },
  })
  const body: unknown = await response.json().catch(() => null)
  if ((response.ok || response.status === 503) && isHealthBody(body)) {
    return body
  }
  const message =
    body !== null && typeof body === 'object' && 'error' in body
      ? String((body as { error: unknown }).error)
      : `${response.status} ${response.statusText}`
  throw new Error(message)
}

export function fetchMeta(): Promise<Meta> {
  return request<Meta>('/api/meta')
}

export function fetchTopic(id: string): Promise<TopicDetail> {
  return request<TopicDetail>(`/api/meta/topics/${encodeURIComponent(id)}`)
}

export function fetchOverview(): Promise<OverviewStats> {
  return request<OverviewStats>('/api/stats/overview')
}

export function fetchDomainStats(): Promise<{ domains: DomainStat[] }> {
  return request<{ domains: DomainStat[] }>('/api/stats/domains')
}
