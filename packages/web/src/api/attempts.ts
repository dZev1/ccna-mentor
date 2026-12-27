import { jsonInit, request } from './client.ts'

export interface ErrorGroup {
  topicId: string
  topicName: string
  count: number
  stem: string
  options: { id: string; text: string }[]
  yourAnswer: string[]
  correct: string[]
  explanation: string
}

export interface CreatedItem {
  index: number
  question: {
    id: string
    type: 'single' | 'multi' | 'ordered'
    stem: string
    options: { id: string; text: string }[]
    difficulty: number
    topicId: string
    domainId: string
  }
}

export interface CreatedAttempt {
  id: string
  kind: 'practice' | 'exam'
  count: number
  startedAt: string
  items: CreatedItem[]
}

export interface FinishedAttempt {
  count: number
  correct: number
  answered: number
  scaledScore: number
  rawScore: number
  passed: boolean
  cutoff: number
  breakdown: { domainId: string; total: number; correct: number; accuracy: number }[]
  items: {
    index: number
    chosen: string[] | null
    correct: boolean | null
    explanation: string
  }[]
}

export function fetchErrors(): Promise<{ errors: ErrorGroup[] }> {
  return request<{ errors: ErrorGroup[] }>('/api/stats/errors')
}

export function createAttempt(body: {
  kind: 'practice' | 'exam'
  count: number
  domainIds?: string[]
  topicIds?: string[]
  difficulty?: number
}): Promise<CreatedAttempt> {
  return request<CreatedAttempt>('/api/attempts', jsonInit('POST', body))
}

export function answerAttemptItem(
  attemptId: string,
  index: number,
  chosen: string[],
  timeMs: number,
  flagged = false,
): Promise<{
  itemIndex: number
  correct: boolean
  correctAnswer?: string[]
  explanation?: string
}> {
  return request<{
    itemIndex: number
    correct: boolean
    correctAnswer?: string[]
    explanation?: string
  }>(
    `/api/attempts/${encodeURIComponent(attemptId)}/answer`,
    jsonInit('POST', { index, chosen, timeMs, flagged }),
  )
}

export function finishAttempt(attemptId: string): Promise<FinishedAttempt> {
  return request<FinishedAttempt>(
    `/api/attempts/${encodeURIComponent(attemptId)}/finish`,
    jsonInit('POST', {}),
  )
}
