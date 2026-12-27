import type { QuestionOption } from '../content/schema.ts'
import type { Rng } from '../rng/index.ts'

export interface BuildOptionsInput {
  readonly rng: Rng
  readonly correct: readonly string[]
  readonly wrong: readonly string[]
  readonly optionCount?: number
}

export interface BuiltQuestion {
  readonly options: QuestionOption[]
  readonly correct: string[]
}

const OPTION_IDS = ['a', 'b', 'c', 'd', 'e', 'f'] as const

/** Letter id of the option at `index`; throws past the last supported option. */
export function optionIdAt(index: number): string {
  const id = OPTION_IDS[index]
  if (id === undefined) throw new Error(`no option id for index ${index}`)
  return id
}

export function buildOptions(input: BuildOptionsInput): BuiltQuestion {
  const count = input.optionCount ?? 4
  const correctSet = new Set(input.correct)
  const candidates = [...new Set(input.wrong)].filter(
    (text) => text.length > 0 && !correctSet.has(text),
  )
  const pickCount = Math.max(0, Math.min(count - correctSet.size, candidates.length))
  const chosen = input.rng.sample(candidates, pickCount)
  const values = input.rng.shuffle([...input.correct, ...chosen])

  return {
    options: values.map((text, index) => ({ id: optionIdAt(index), text })),
    correct: values
      .map((text, index) => [optionIdAt(index), text] as const)
      .filter(([, text]) => correctSet.has(text))
      .map(([id]) => id),
  }
}
