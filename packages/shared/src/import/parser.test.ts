import { describe, expect, it } from 'vitest'
import { parseTabular } from './parser.ts'

describe('parseTabular', () => {
  it('parses a csv with quoted fields and hints', () => {
    const result = parseTabular(
      'front,back,hint\n¿Qué es OSI?,"Modelo de 7 capas","7 capas, referencia"\nSimple,Respuesta,',
      'csv',
    )
    expect(result.cards).toHaveLength(2)
    expect(result.cards[0]).toEqual({
      front: '¿Qué es OSI?',
      back: 'Modelo de 7 capas',
      hint: '7 capas, referencia',
      topicId: null,
    })
    expect(result.cards[1]!.hint).toBeNull()
  })

  it('parses a tsv and resolves an optional topic column', () => {
    const result = parseTabular('front\tback\ttopic\na\tb\td1-osi-tcpip', 'tsv')
    expect(result.cards[0]!.topicId).toBe('d1-osi-tcpip')
  })

  it('throws when a required column is missing', () => {
    expect(() => parseTabular('a,b\n1,2', 'csv')).toThrow(
      /missing required column "front"/,
    )
  })

  it('skips rows with empty front or back', () => {
    const result = parseTabular('front,back\nok,respuesta\n,sin-front\n', 'csv')
    expect(result.cards).toHaveLength(1)
    expect(result.skipped).toBe(1)
  })

  it('parses quoted multiline cells across newlines into a single card', () => {
    const result = parseTabular('front,back\n"line1\nline2",answer', 'csv')
    expect(result.skipped).toBe(0)
    expect(result.cards).toEqual([
      {
        front: 'line1\nline2',
        back: 'answer',
        hint: null,
        topicId: null,
      },
    ])
  })
})
