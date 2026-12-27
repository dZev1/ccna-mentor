import type { Difficulty } from '../content/schema.ts'

export type { Difficulty }

export type SubnetExerciseType =
  | 'network-address'
  | 'broadcast-address'
  | 'first-usable'
  | 'last-usable'
  | 'host-count'
  | 'prefix-from-mask'
  | 'mask-from-prefix'
  | 'wildcard-from-prefix'
  | 'split-equal'
  | 'vlsm'
  | 'summarize'
  | 'ipv6-split-64'
  | 'ipv6-eui64'
  | 'ipv6-link-local'

export const SUBNET_EXERCISE_TYPES: readonly SubnetExerciseType[] = [
  'network-address',
  'broadcast-address',
  'first-usable',
  'last-usable',
  'host-count',
  'prefix-from-mask',
  'mask-from-prefix',
  'wildcard-from-prefix',
  'split-equal',
  'vlsm',
  'summarize',
  'ipv6-split-64',
  'ipv6-eui64',
  'ipv6-link-local',
]

export interface VlsmRequirement {
  readonly label: string
  readonly hosts: number
}

export interface CidrInput {
  readonly kind: 'cidr'
  readonly cidr: string
}

export interface MaskInput {
  readonly kind: 'mask'
  readonly mask: string
}

export interface PrefixInput {
  readonly kind: 'prefix'
  readonly prefix: number
}

export interface SplitInput {
  readonly kind: 'split'
  readonly parent: string
  readonly count: number
  readonly index: number
}

export interface VlsmInput {
  readonly kind: 'vlsm'
  readonly block: string
  readonly requirements: readonly VlsmRequirement[]
  readonly target: number
}

export interface RoutesInput {
  readonly kind: 'routes'
  readonly routes: readonly string[]
}

export interface Ipv6SplitInput {
  readonly kind: 'ipv6-split'
  readonly cidr: string
  readonly index: number
}

export interface Ipv6Eui64Input {
  readonly kind: 'ipv6-eui64'
  readonly mac: string
  readonly prefix: string
}

export interface Ipv6LinkLocalInput {
  readonly kind: 'ipv6-link-local'
  readonly mac: string
}

export type SubnetInput =
  | CidrInput
  | MaskInput
  | PrefixInput
  | SplitInput
  | VlsmInput
  | RoutesInput
  | Ipv6SplitInput
  | Ipv6Eui64Input
  | Ipv6LinkLocalInput

export interface SubnetExercise {
  readonly type: SubnetExerciseType
  readonly difficulty: Difficulty
  readonly seed: string
  readonly input: SubnetInput
  readonly prompt: string
}

export type SubnetAnswer = string | number

export interface SolveResult {
  readonly answer: SubnetAnswer
  readonly explanation: string
}

export interface GenerationOptions {
  readonly type: SubnetExerciseType
  readonly difficulty: Difficulty
  readonly seed: string
}

export interface ValidateResult {
  readonly correct: boolean
  readonly expected: SubnetAnswer
  readonly explanation: string
}
