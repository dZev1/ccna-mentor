import { Hono } from 'hono'
import { computePlan, type PlanConfig } from '@ccna/shared'
import type { Database_ } from '../db/client.ts'
import { buildStudySnapshot } from '../plan/state.ts'
import { readPlanSettings } from './settings.ts'

export function planRoutes(db: Database_) {
  const app = new Hono()

  function buildConfig(): PlanConfig {
    const settings = readPlanSettings(db)
    const today = new Date().toISOString().slice(0, 10)
    return {
      examDate: settings.examDate ?? defaultExamDate(),
      minutesPerDay: settings.minutesPerDay,
      now: today,
    }
  }

  app.get('/plan/full', (c) => {
    const snapshot = buildStudySnapshot(db)
    const config = buildConfig()
    const plan = computePlan(
      config,
      snapshot.states.map((s) => ({
        id: s.domainId,
        weight: s.weight,
        accuracy: s.accuracy,
      })),
    )
    return c.json({
      examDate: config.examDate,
      dailyMinutes: plan.dailyMinutes,
      studyDays: plan.studyDays,
      examDays: plan.examDays,
      allocation: plan.allocation,
      days: plan.days,
    })
  })

  app.get('/plan/today', (c) => {
    const snapshot = buildStudySnapshot(db)
    const config = buildConfig()
    const plan = computePlan(
      config,
      snapshot.states.map((s) => ({
        id: s.domainId,
        weight: s.weight,
        accuracy: s.accuracy,
      })),
    )
    const day = plan.days.find((d) => d.date === config.now)
    return c.json({
      date: config.now,
      examDate: config.examDate,
      readiness: snapshot.readiness.score,
      day: day ?? null,
    })
  })

  return app
}

function defaultExamDate(): string {
  const date = new Date(Date.now() + 60 * 86_400_000)
  return date.toISOString().slice(0, 10)
}
