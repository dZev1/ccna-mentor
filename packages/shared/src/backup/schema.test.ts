import { describe, expect, it } from 'vitest'
import { createScheduler, persistableCard } from '../srs/index.ts'
import { backupSchema, cardInputSchema, questionInputSchema } from './schema.ts'

const validBackup = {
  kind: 'ccna-mentor-backup',
  version: 1,
  exportedAt: '2026-01-01T00:00:00.000Z',
  contentHash: 'a'.repeat(64),
  settings: { exam_date: '2026-03-01' },
  imports: [],
  cards: [
    {
      id: 'mi-deck-0',
      topicId: 'd1-osi-tcpip',
      front: 'F',
      back: 'B',
      hint: null,
      source: 'imported',
    },
  ],
  questions: [],
  srsCards: [],
  reviewLog: [],
  attempts: [],
  attemptItems: [],
}

describe('backupSchema', () => {
  it('accepts a minimal backup', () => {
    expect(backupSchema.safeParse(validBackup).success).toBe(true)
  })

  it('rejects another kind or version', () => {
    expect(backupSchema.safeParse({ ...validBackup, kind: 'other' }).success).toBe(false)
    expect(backupSchema.safeParse({ ...validBackup, version: 2 }).success).toBe(false)
  })

  it('rejects shipped content in the cards list', () => {
    const shipped = {
      ...validBackup,
      cards: [{ ...validBackup.cards[0]!, source: 'original' }],
    }
    const result = backupSchema.safeParse(shipped)
    expect(result.success).toBe(false)
  })

  it('rejects a card without front or back', () => {
    expect(
      backupSchema.safeParse({
        ...validBackup,
        cards: [{ ...validBackup.cards[0]!, front: '' }],
      }).success,
    ).toBe(false)
  })

  it('defaults showSessions to [] for existing v1 backups and accepts valid showSessions', () => {
    const withoutShow = backupSchema.parse(validBackup)
    expect(withoutShow.showSessions).toEqual([])

    const withShow = backupSchema.safeParse({
      ...validBackup,
      showSessions: [
        {
          id: 'show-1',
          ts: '2026-01-01T00:00:00.000Z',
          type: 'ip-route',
          difficulty: 2,
          seed: 'seed-1',
          score: 1,
          durationMs: 2500,
        },
      ],
    })
    expect(withShow.success).toBe(true)
  })

  it('validates srsCards.fsrsState JSON shape and rejects corrupt payloads like {}', () => {
    const validCard = createScheduler().emptyCard(new Date('2026-01-01T00:00:00.000Z'))
    const baseSrs = {
      cardId: 'mi-deck-0',
      due: '2026-01-01T00:00:00.000Z',
      stability: 1,
      difficulty: 5,
      reps: 0,
      lapses: 0,
      source: 'fsrs-6',
    }

    expect(
      backupSchema.safeParse({
        ...validBackup,
        srsCards: [{ ...baseSrs, fsrsState: persistableCard(validCard) }],
      }).success,
    ).toBe(true)

    for (const badState of ['{}', 'not-json', '{"due":123}']) {
      expect(
        backupSchema.safeParse({
          ...validBackup,
          srsCards: [{ ...baseSrs, fsrsState: badState }],
        }).success,
      ).toBe(false)
    }
  })
})

describe('cardInputSchema', () => {
  it('trims and normalises a valid card', () => {
    const parsed = cardInputSchema.parse({
      topicId: 'd1-osi-tcpip',
      front: '  ¿Qué es OSI? ',
      back: ' Modelo de 7 capas ',
      hint: ' 7 capas ',
    })
    expect(parsed).toEqual({
      topicId: 'd1-osi-tcpip',
      front: '¿Qué es OSI?',
      back: 'Modelo de 7 capas',
      hint: '7 capas',
    })
  })

  it('requires front and back', () => {
    expect(
      cardInputSchema.safeParse({ topicId: 'd1-osi-tcpip', front: ' ', back: 'B' })
        .success,
    ).toBe(false)
  })

  it('rejects a topic id that is not a slug', () => {
    expect(
      cardInputSchema.safeParse({ topicId: 'OSI/TCP', front: 'F', back: 'B' }).success,
    ).toBe(false)
  })
})

describe('questionInputSchema', () => {
  const base = {
    topicId: 'd1-osi-tcpip',
    type: 'single',
    stem: '¿Qué es OSI?',
    options: [
      { id: 'a', text: 'Un modelo' },
      { id: 'b', text: 'Un protocolo' },
    ],
    correct: ['a'],
  }

  it('applies the defaults', () => {
    const parsed = questionInputSchema.parse(base)
    expect(parsed.difficulty).toBe(2)
    expect(parsed.tags).toEqual([])
    expect(parsed.explanation).toBe('')
  })

  it('accepts one correct option for single choice', () => {
    expect(questionInputSchema.safeParse(base).success).toBe(true)
  })

  it('rejects two correct options on a single-choice question', () => {
    const result = questionInputSchema.safeParse({ ...base, correct: ['a', 'b'] })
    expect(result.success).toBe(false)
    expect(result.error?.issues[0]?.message).toMatch(/exactly one correct option/)
  })

  it('requires two correct options on a multi-choice question', () => {
    expect(questionInputSchema.safeParse({ ...base, type: 'multi' }).success).toBe(false)
    expect(
      questionInputSchema.safeParse({ ...base, type: 'multi', correct: ['a', 'b'] })
        .success,
    ).toBe(true)
  })

  it('requires every option in order for an ordered question', () => {
    expect(
      questionInputSchema.safeParse({ ...base, type: 'ordered', correct: ['a', 'b'] })
        .success,
    ).toBe(true)
    expect(questionInputSchema.safeParse({ ...base, type: 'ordered' }).success).toBe(
      false,
    )
  })

  it('rejects a correct id that is not an option', () => {
    const result = questionInputSchema.safeParse({ ...base, correct: ['c'] })
    expect(result.success).toBe(false)
    expect(result.error?.issues[0]?.message).toMatch(/missing option/)
  })

  it('rejects duplicated option ids', () => {
    const result = questionInputSchema.safeParse({
      ...base,
      options: [
        { id: 'a', text: 'Un modelo' },
        { id: 'a', text: 'Otro' },
      ],
    })
    expect(result.success).toBe(false)
  })

  it('needs at least two options', () => {
    expect(
      questionInputSchema.safeParse({
        ...base,
        options: [{ id: 'a', text: 'Solo' }],
        correct: ['a'],
      }).success,
    ).toBe(false)
  })
})
