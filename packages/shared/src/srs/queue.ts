export interface ReviewCard {
  readonly cardId: string
  readonly topicId: string
  readonly front: string
  readonly back: string
  readonly hint: string | null
  readonly due: Date
  readonly stability: number
  readonly difficulty: number
  readonly reps: number
  readonly lapses: number
  readonly isNew: boolean
}

export interface QueueOptions {
  readonly limit: number
  readonly now: Date
}

export function reviewQueue(
  cards: readonly ReviewCard[],
  options: QueueOptions,
): ReviewCard[] {
  const { limit, now } = options
  const due = cards.filter((card) => card.due.getTime() <= now.getTime()).sort(byPriority)
  if (due.length >= limit) return due.slice(0, limit)

  const remaining = limit - due.length
  const upcoming = cards
    .filter((card) => card.due.getTime() > now.getTime())
    .sort(byPriority)
  const overthrust = upcoming.slice(0, remaining)
  return [...due, ...overthrust]
}

function byPriority(a: ReviewCard, b: ReviewCard): number {
  const dueDiff = a.due.getTime() - b.due.getTime()
  if (dueDiff !== 0) return dueDiff
  if (a.lapses !== b.lapses) return b.lapses - a.lapses
  return a.cardId.localeCompare(b.cardId)
}
