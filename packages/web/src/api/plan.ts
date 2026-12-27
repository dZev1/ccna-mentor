import type { Block, PlanDay } from '@ccna/shared'
import { jsonInit, request } from './client.ts'

export interface Settings {
  plan: {
    examDate: string | null
    minutesPerDay: number
    targetRetention: number
    passThreshold: number
  }
}

interface PlanToday {
  date: string
  examDate: string
  readiness: number
  day: {
    date: string
    minutes: number
    kind: 'study' | 'exam'
    label: string
    focus: string | null
    isFinalWeek: boolean
    blocks: Block[]
  } | null
}

export interface PlanFull {
  examDate: string
  dailyMinutes: number
  studyDays: number
  examDays: number
  allocation: { domainId: string; minutes: number }[]
  days: PlanDay[]
}

export function fetchSettings(): Promise<Settings> {
  return request<Settings>('/api/settings')
}

export function saveSettings(plan: {
  examDate?: string
  minutesPerDay?: number
  targetRetention?: number
  passThreshold?: number
}): Promise<Settings> {
  return request<Settings>('/api/settings', jsonInit('PUT', { plan }))
}

export function fetchPlanToday(): Promise<PlanToday> {
  return request<PlanToday>('/api/plan/today')
}

export function fetchPlanFull(): Promise<PlanFull> {
  return request<PlanFull>('/api/plan/full')
}
