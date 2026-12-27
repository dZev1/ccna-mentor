import { allocateDomainMinutes, type DomainAllocation } from './allocation.ts'
import type { Block, DomainInput, Plan, PlanConfig, PlanDay } from './types.ts'

const DAY_MS = 86_400_000

export interface DayTemplate {
  reviewMinutes: number
  subnetMinutes: number
  readMinutes: number
  cardsMinutes: number
}

function parseDate(date: string): Date {
  return new Date(`${date}T00:00:00.000Z`)
}

function formatDate(date: Date): string {
  const year = date.getUTCFullYear()
  const month = String(date.getUTCMonth() + 1).padStart(2, '0')
  const day = String(date.getUTCDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function totalDays(config: PlanConfig): number {
  const diff = Math.round(
    (parseDate(config.examDate).getTime() - parseDate(config.now).getTime()) / DAY_MS,
  )
  return Math.max(0, diff + 1)
}

export function dayTemplate(minutesPerDay: number, config: PlanConfig): DayTemplate {
  const newCardsPerDay = Math.max(1, config.newCardsPerDay ?? 20)

  const caps = tileCaps(minutesPerDay)

  let review = Math.min(Math.round(minutesPerDay * 0.2), caps.review)
  let subnet = Math.min(Math.round(minutesPerDay * 0.12), caps.subnet)
  let read = Math.min(Math.round(minutesPerDay * 0.15), caps.read)
  let cards = Math.min(
    Math.max(0, Math.round(minutesPerDay * 0.12)),
    newCardsPerDay,
    caps.cards,
  )

  const fixed = review + subnet + read + cards
  if (fixed > minutesPerDay) {
    const factor = minutesPerDay / fixed
    review = Math.floor(review * factor)
    subnet = Math.floor(subnet * factor)
    read = Math.floor(read * factor)
    cards = Math.floor(cards * factor)
  }
  return {
    reviewMinutes: review,
    subnetMinutes: subnet,
    readMinutes: read,
    cardsMinutes: cards,
  }
}

function tileCaps(minutesPerDay: number): {
  review: number
  subnet: number
  read: number
  cards: number
} {
  return {
    review: Math.min(30, Math.round(minutesPerDay * 0.22)),
    subnet: Math.min(15, Math.round(minutesPerDay * 0.14)),
    read: Math.min(12, Math.round(minutesPerDay * 0.16)),
    cards: Math.max(1, Math.round(minutesPerDay * 0.14)),
  }
}

function quizMinutes(minutesPerDay: number, template: DayTemplate): number {
  return (
    minutesPerDay -
    (template.reviewMinutes +
      template.subnetMinutes +
      template.readMinutes +
      template.cardsMinutes)
  )
}

export function computePlan(config: PlanConfig, domains: readonly DomainInput[]): Plan {
  const daysTotal = totalDays(config)
  if (daysTotal === 0) {
    return {
      days: [],
      allocation: [],
      learningMinutes: 0,
      studyDays: 0,
      examDays: 0,
      dailyMinutes: 0,
    }
  }

  const minutesPerDay = config.minutesPerDay
  const examEvery = Math.max(2, config.examEveryDays ?? 7)
  const finalWeek = Math.min(daysTotal, Math.max(1, config.finalWeekDays ?? 7))

  const isExam = daysTotal > 0 ? new Array<boolean>(daysTotal).fill(false) : []
  for (let i = 0; i < daysTotal; i += 1) {
    const inFinalWeek = i >= daysTotal - finalWeek
    if (inFinalWeek || (i + 1) % examEvery === 0) isExam[i] = true
  }

  const studyCount = isExam.filter((exam) => !exam).length
  const examCount = isExam.filter((exam) => exam).length
  const learningMinutes = studyCount * minutesPerDay

  const allocation: DomainAllocation[] = allocateDomainMinutes(domains, learningMinutes)
  const byDomain = new Map(allocation.map((a) => [a.domainId, a.minutes]))

  const template = dayTemplate(minutesPerDay, config)
  const quiz = quizMinutes(minutesPerDay, template)
  const days: PlanDay[] = []

  for (let i = 0; i < daysTotal; i += 1) {
    const date = formatDate(new Date(parseDate(config.now).getTime() + i * DAY_MS))
    const inFinalWeek = i >= daysTotal - finalWeek

    if (isExam[i]) {
      const isFinal = inFinalWeek
      const blocks: Block[] = isFinal
        ? [
            {
              kind: 'exam',
              minutes: Math.round(minutesPerDay * 0.65),
              label: 'Simulacro completo',
              domainId: null,
            },
            {
              kind: 'review-errors',
              minutes: minutesPerDay - Math.round(minutesPerDay * 0.65),
              label: 'Repaso de errores',
              domainId: null,
            },
          ]
        : [
            {
              kind: 'exam',
              minutes: minutesPerDay,
              label: 'Simulacro completo',
              domainId: null,
            },
          ]

      days.push({
        date,
        minutes: minutesPerDay,
        kind: 'exam',
        label: isFinal ? 'Simulacro + errores' : 'Simulacro',
        focus: null,
        isFinalWeek: isFinal,
        blocks,
      })
      continue
    }

    const focus = pickFocus(byDomain)
    consume(byDomain, focus, quiz + template.cardsMinutes + template.readMinutes)

    const isLabDay = i % 3 === 1 && quiz >= 20
    const labMinutes = isLabDay ? Math.min(20, Math.round(quiz * 0.45)) : 0
    const effectiveQuiz = quiz - labMinutes

    const blocks: Block[] = [
      {
        kind: 'review',
        minutes: template.reviewMinutes,
        label: 'Cola de repaso',
        domainId: null,
      },
      {
        kind: 'cards',
        minutes: template.cardsMinutes,
        label: 'Tarjetas nuevas',
        domainId: focus,
      },
      { kind: 'quiz', minutes: effectiveQuiz, label: 'Quiz', domainId: focus },
      ...(labMinutes > 0
        ? [
            {
              kind: 'lab' as const,
              minutes: labMinutes,
              label: 'Lab de troubleshooting',
              domainId: focus,
            },
          ]
        : []),
      {
        kind: 'subnet',
        minutes: template.subnetMinutes,
        label: 'Drill de subnetting',
        domainId: null,
      },
      { kind: 'read', minutes: template.readMinutes, label: 'Lectura', domainId: focus },
    ]

    days.push({
      date,
      minutes: minutesPerDay,
      kind: 'study',
      label: 'Estudio',
      focus,
      isFinalWeek: false,
      blocks,
    })
  }

  return {
    days,
    allocation,
    learningMinutes,
    studyDays: studyCount,
    examDays: examCount,
    dailyMinutes: minutesPerDay,
  }
}

function pickFocus(byDomain: Map<string, number>): string | null {
  if (byDomain.size === 0) return null
  let best: string | null = null
  let bestValue = -Infinity
  for (const [id, minutes] of byDomain) {
    if (minutes > bestValue) {
      bestValue = minutes
      best = id
    }
  }
  return best
}

function consume(
  byDomain: Map<string, number>,
  focus: string | null,
  minutes: number,
): void {
  if (focus === null) return
  const current = byDomain.get(focus) ?? 0
  byDomain.set(focus, Math.max(0, current - minutes))
}
