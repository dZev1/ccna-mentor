import { parseIpv6 } from '../ipv6/index.ts'
import { solve } from './solve.ts'
import type {
  SubnetExerciseType,
  SubnetInput,
  SubnetAnswer,
  ValidateResult,
} from './types.ts'

function stripSlash(text: string): string {
  return text.startsWith('/') ? text.slice(1) : text
}

function stripPrefix(text: string): string {
  const slash = text.indexOf('/')
  return slash === -1 ? text : text.slice(0, slash)
}

function ipv6Equal(left: string, right: string): boolean {
  try {
    return parseIpv6(stripPrefix(left)) === parseIpv6(stripPrefix(right))
  } catch {
    return false
  }
}

function ipv4AddressEqual(left: string, right: string): boolean {
  return stripPrefix(left) === stripPrefix(right)
}

function answersMatch(
  type: SubnetExerciseType,
  given: SubnetAnswer,
  expected: SubnetAnswer,
): boolean {
  const givenText = String(given).trim()
  const expectedText = String(expected).trim()

  switch (type) {
    case 'ipv6-split-64':
    case 'ipv6-eui64':
    case 'ipv6-link-local':
      return ipv6Equal(givenText, expectedText)
    case 'prefix-from-mask':
    case 'mask-from-prefix':
      return stripSlash(givenText) === stripSlash(expectedText)
    case 'network-address':
    case 'broadcast-address':
    case 'first-usable':
    case 'last-usable':
      return ipv4AddressEqual(givenText, expectedText)
    default:
      return givenText === expectedText
  }
}

export function validateAnswer(
  type: SubnetExerciseType,
  input: SubnetInput,
  given: SubnetAnswer,
): ValidateResult {
  const solved = solve(type, input)
  const correct = answersMatch(type, given, solved.answer)

  return {
    correct,
    expected: solved.answer,
    explanation: solved.explanation,
  }
}
