import type { Difficulty } from '../content/schema.ts'
import { createRng, type Rng } from '../rng/index.ts'
import { generateAccessListsScenario } from './generators/access-lists.ts'
import { generateInterfacesTrunkScenario } from './generators/interfaces-trunk.ts'
import { generateIpRouteScenario } from './generators/ip-route.ts'
import { generateMacAddressTableScenario } from './generators/mac-address-table.ts'
import { generateOspfNeighborScenario } from './generators/ospf-neighbor.ts'
import { generateSpanningTreeScenario } from './generators/spanning-tree.ts'
import {
  SHOW_OPTION_IDS,
  SHOW_SCENARIO_TYPES,
  type RawShowScenario,
  type ShowExercise,
  type ShowExerciseType,
  type ShowGenerationOptions,
  type ShowOption,
  type ShowOptionId,
  type ShowScenarioType,
  type ShowValidationInput,
  type ShowValidationResult,
  type SolvedShowExercise,
} from './types.ts'

export type ShowScenarioGenerator = (rng: Rng, difficulty: Difficulty) => RawShowScenario

export const SCENARIO_GENERATORS: Record<ShowScenarioType, ShowScenarioGenerator> = {
  'ip-route': generateIpRouteScenario,
  'spanning-tree': generateSpanningTreeScenario,
  'interfaces-trunk': generateInterfacesTrunkScenario,
  'ospf-neighbor': generateOspfNeighborScenario,
  'access-lists': generateAccessListsScenario,
  'mac-address-table': generateMacAddressTableScenario,
}

function resolveScenarioType(type: ShowExerciseType, rng: Rng): ShowScenarioType {
  if (type === 'mixed') {
    return rng.pick(SHOW_SCENARIO_TYPES)
  }
  return type
}

export function buildSolvedExercise(
  options: ShowGenerationOptions,
  resolvedType: ShowScenarioType,
  raw: RawShowScenario,
  rng: Rng,
): SolvedShowExercise {
  if (raw.output.length === 0) {
    throw new Error(`show generator "${resolvedType}" produced empty output`)
  }

  for (const line of raw.highlightLines) {
    if (!Number.isInteger(line) || line < 1 || line > raw.output.length) {
      throw new Error(
        `show generator "${resolvedType}" produced out-of-bounds highlightLine ${line} (output has ${raw.output.length} lines)`,
      )
    }
  }

  const tagged = [
    { text: raw.correctAnswer, isCorrect: true },
    { text: raw.distractors[0], isCorrect: false },
    { text: raw.distractors[1], isCorrect: false },
    { text: raw.distractors[2], isCorrect: false },
  ] as const

  const uniqueTexts = new Set(tagged.map((item) => item.text.trim()))
  if (uniqueTexts.size !== 4 || uniqueTexts.has('')) {
    throw new Error(
      `show generator "${resolvedType}" must produce 4 non-empty unique options`,
    )
  }

  const shuffled = rng.shuffle(tagged)
  const [s0, s1, s2, s3] = shuffled
  if (s0 === undefined || s1 === undefined || s2 === undefined || s3 === undefined) {
    throw new Error('shuffled options must contain exactly 4 entries')
  }

  const optionTuple: readonly [ShowOption, ShowOption, ShowOption, ShowOption] = [
    { id: SHOW_OPTION_IDS[0], text: s0.text },
    { id: SHOW_OPTION_IDS[1], text: s1.text },
    { id: SHOW_OPTION_IDS[2], text: s2.text },
    { id: SHOW_OPTION_IDS[3], text: s3.text },
  ]

  let correctOptionId: ShowOptionId | null = null
  const ordered = [s0, s1, s2, s3] as const
  for (let i = 0; i < SHOW_OPTION_IDS.length; i += 1) {
    const id = SHOW_OPTION_IDS[i]
    const entry = ordered[i]
    if (id !== undefined && entry?.isCorrect) {
      correctOptionId = id
      break
    }
  }

  if (correctOptionId === null) {
    throw new Error('could not locate correct option after shuffle')
  }

  const exercise: ShowExercise = {
    type: options.type,
    resolvedType,
    difficulty: options.difficulty,
    seed: options.seed,
    domainId: raw.domainId,
    devicePrompt: raw.devicePrompt,
    command: raw.command,
    output: raw.output,
    context: raw.context,
    question: raw.question,
    options: optionTuple,
  }

  return {
    exercise,
    correctOptionId,
    explanation: raw.explanation,
    highlightLines: raw.highlightLines,
  }
}

export function solveShowExercise(options: ShowGenerationOptions): SolvedShowExercise {
  const rng = createRng(`show:${options.type}:${options.difficulty}:${options.seed}`)
  const resolvedType = resolveScenarioType(options.type, rng)
  const raw = SCENARIO_GENERATORS[resolvedType](rng, options.difficulty)
  return buildSolvedExercise(options, resolvedType, raw, rng)
}

export function generateShowExercise(options: ShowGenerationOptions): ShowExercise {
  return solveShowExercise(options).exercise
}

export function validateShowAnswer(input: ShowValidationInput): ShowValidationResult {
  const solved = solveShowExercise({
    type: input.type,
    difficulty: input.difficulty,
    seed: input.seed,
  })

  return {
    correct: input.chosen === solved.correctOptionId,
    correctOptionId: solved.correctOptionId,
    resolvedType: solved.exercise.resolvedType,
    explanation: solved.explanation,
    highlightLines: solved.highlightLines,
  }
}
