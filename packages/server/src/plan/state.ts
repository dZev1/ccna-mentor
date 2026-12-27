import { desc, isNotNull } from 'drizzle-orm'
import type { Database_ } from '../db/client.ts'
import {
  attempts,
  attemptItems,
  cards,
  domains,
  labSessions,
  reviewLog,
  showSessions,
  srsCards,
  subnetSessions,
  topics,
} from '../db/schema.ts'
import { computeReadiness, findLab, retentionStats, type Readiness } from '@ccna/shared'
import { reviewEntries } from '../review-entries.ts'

export interface DomainStudyState {
  readonly domainId: string
  readonly weight: number
  readonly accuracy: number
  readonly breakdownSamples: number
}

export interface StudySnapshot {
  readonly states: readonly DomainStudyState[]
  readonly coverage: number
  readonly daysSinceStudy: number
  readonly retention: number
  readonly dueCards: number
  readonly learnedCards: number
  readonly streakDays: number
  readonly recentMockScores: readonly number[]
  readonly readiness: Readiness
}

function parseBreakdown(raw: unknown): { domainId: string; accuracy: number }[] {
  if (!Array.isArray(raw)) return []
  const slices: { domainId: string; accuracy: number }[] = []
  for (const item of raw) {
    if (typeof item !== 'object' || item === null) continue
    const row = item as Record<string, unknown>
    if (typeof row.domainId !== 'string' || typeof row.accuracy !== 'number') continue
    slices.push({ domainId: row.domainId, accuracy: row.accuracy })
  }
  return slices
}

function maxTimestamp(current: number, iso: string | undefined): number {
  if (iso === undefined) return current
  const parsed = Date.parse(iso)
  return Number.isFinite(parsed) ? Math.max(current, parsed) : current
}

function daysSinceStudy(db: Database_): number {
  const latestReview = db.select().from(reviewLog).orderBy(desc(reviewLog.ts)).get()
  const latestAttempt = db.select().from(attempts).orderBy(desc(attempts.startedAt)).get()
  const latestLab = db
    .select()
    .from(labSessions)
    .orderBy(desc(labSessions.updatedAt))
    .get()
  const latestSubnet = db
    .select()
    .from(subnetSessions)
    .orderBy(desc(subnetSessions.ts))
    .get()
  const latestShow = db.select().from(showSessions).orderBy(desc(showSessions.ts)).get()

  let latest = 0
  latest = maxTimestamp(latest, latestReview?.ts)
  latest = maxTimestamp(latest, latestAttempt?.startedAt)
  latest = maxTimestamp(latest, latestLab?.updatedAt)
  latest = maxTimestamp(latest, latestSubnet?.ts)
  latest = maxTimestamp(latest, latestShow?.ts)

  if (latest <= 0) return 0
  return Math.max(0, Math.round((Date.now() - latest) / 86_400_000))
}

/**
 * Builds the "estado actual" the plan needs: per-domain accuracy from finished
 * attempts, coverage of topics seen, study recency and SRS retention.
 */
export function buildStudySnapshot(db: Database_): StudySnapshot {
  const domainRows = db.select().from(domains).all()
  const topicRows = db.select().from(topics).all()
  const totalTopics = topicRows.length

  const accuracyAcc = new Map<string, { sum: number; count: number }>()
  const seenTopics = new Set<string>()

  const finishedAttempts = db
    .select()
    .from(attempts)
    .where(isNotNull(attempts.finishedAt))
    .orderBy(desc(attempts.finishedAt))
    .all()

  for (const attempt of finishedAttempts) {
    if (attempt.breakdown === null) continue
    for (const slice of parseBreakdown(attempt.breakdown)) {
      const acc = accuracyAcc.get(slice.domainId)
      if (acc === undefined)
        accuracyAcc.set(slice.domainId, { sum: slice.accuracy, count: 1 })
      else {
        acc.sum += slice.accuracy
        acc.count += 1
      }
    }
  }

  for (const row of db
    .select({ topicId: attemptItems.topicId })
    .from(attemptItems)
    .all()) {
    seenTopics.add(row.topicId)
  }

  const cardTopic = new Map(
    db
      .select()
      .from(cards)
      .all()
      .map((c) => [c.id, c.topicId]),
  )
  for (const row of db.select({ cardId: srsCards.cardId }).from(srsCards).all()) {
    const topicId = cardTopic.get(row.cardId)
    if (topicId !== undefined) seenTopics.add(topicId)
  }

  for (const row of db.select().from(labSessions).all()) {
    const lab = findLab(row.labId)
    if (lab === undefined || lab.kind === 'sandbox') continue
    if (row.status === 'solved' || row.status === 'gave-up') {
      for (const topicId of lab.topics) seenTopics.add(topicId)
      const labScore = row.status === 'solved' ? 1 : 0
      for (const domainId of lab.domains) {
        const acc = accuracyAcc.get(domainId)
        if (acc === undefined) accuracyAcc.set(domainId, { sum: labScore, count: 1 })
        else {
          acc.sum += labScore
          acc.count += 1
        }
      }
    }
  }

  const coverage = totalTopics === 0 ? 0 : seenTopics.size / totalTopics

  const states: DomainStudyState[] = domainRows.map((d) => {
    const acc = accuracyAcc.get(d.id)
    return {
      domainId: d.id,
      weight: d.weight,
      accuracy: acc === undefined ? 0.5 : acc.sum / acc.count,
      breakdownSamples: acc?.count ?? 0,
    }
  })

  const recentMockScores = finishedAttempts
    .filter((a) => a.kind === 'exam' && a.scaledScore !== null)
    .slice(0, 5)
    .map((a) => a.scaledScore as number)

  const recencyDays = daysSinceStudy(db)

  const readiness = computeReadiness({
    domains: states.map((s) => ({
      id: s.domainId,
      weight: s.weight,
      accuracy: s.accuracy,
    })),
    coverage,
    daysSinceStudy: recencyDays,
    recentMockScores,
  })

  const srsRows = db.select().from(srsCards).all()
  const now = Date.now()
  const dueCards = srsRows.filter((r) => Date.parse(r.due) <= now).length
  const learnedCards = srsRows.filter((r) => r.reps > 0).length
  const srsStats = retentionStats(reviewEntries(db))

  return {
    states,
    coverage,
    daysSinceStudy: recencyDays,
    retention: srsStats.retention,
    dueCards,
    learnedCards,
    streakDays: srsStats.streakDays,
    recentMockScores,
    readiness,
  }
}
