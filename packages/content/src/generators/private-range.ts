import { optionIdAt, type GenerateContext, type QuestionGenerator } from '@ccna/shared'

interface Range {
  readonly cidr: string
  readonly label: string
  readonly capacity: number
}

const PRIVATE_RANGES: readonly Range[] = [
  { cidr: '10.0.0.0/8', label: 'class A private', capacity: 16777216 },
  { cidr: '172.16.0.0/12', label: 'class B private', capacity: 1048576 },
  { cidr: '192.168.0.0/16', label: 'class C private', capacity: 65536 },
  { cidr: '127.0.0.0/8', label: 'loopback', capacity: 16777216 },
  { cidr: '169.254.0.0/16', label: 'link local', capacity: 65536 },
  { cidr: '100.64.0.0/10', label: 'carrier grade NAT', capacity: 4194304 },
]

function firstHost(cidr: string): string {
  return cidr.split('/')[0] ?? cidr
}

export const privateRangeGenerator: QuestionGenerator = {
  id: 'gen-private-range',
  type: 'single',
  minDifficulty: 1,
  maxDifficulty: 3,
  generate(ctx: GenerateContext) {
    const range = ctx.rng.pick(PRIVATE_RANGES)
    const others = ctx.rng.sample(
      PRIVATE_RANGES.filter((r) => r.cidr !== range.cidr),
      3,
    )
    const options = ctx.rng.shuffle([range, ...others])
    const correctIndex = options.findIndex((r) => r.cidr === range.cidr)

    return {
      generatorId: 'gen-private-range',
      topicId: ctx.topicId,
      type: 'single',
      stem: `Which prefix summarises the ${range.label} address range?`,
      options: options.map((r, index) => ({ id: optionIdAt(index), text: r.cidr })),
      correct: [optionIdAt(correctIndex)],
      explanation: `The ${range.label} range is ${range.cidr}, covering ${range.capacity.toLocaleString('en-US')} addresses. Hosts configured with an address inside it use ${firstHost(range.cidr)} as the network reference.`,
      difficulty: ctx.difficulty,
      tags: ['addressing', 'private', 'rfc1918'],
    }
  },
}

export const privateRangeCountGenerator: QuestionGenerator = {
  id: 'gen-private-range-size',
  type: 'single',
  minDifficulty: 2,
  maxDifficulty: 4,
  generate(ctx: GenerateContext) {
    const range = ctx.rng.pick(PRIVATE_RANGES)
    const hostBits = Math.log2(range.capacity)
    const correctText = range.capacity.toLocaleString('en-US')
    const wrong = [hostBits - 1, hostBits + 1, hostBits - 2]
      .filter((bits) => bits >= 0 && bits <= 32)
      .map((bits) => (2 ** bits).toLocaleString('en-US'))
    const options = ctx.rng.shuffle([correctText, ...wrong])
    const correctIndex = options.findIndex((text) => text === correctText)

    return {
      generatorId: 'gen-private-range-size',
      topicId: ctx.topicId,
      type: 'single',
      stem: `Approximately how many addresses does ${range.cidr} contain?`,
      options: options.map((text, index) => ({ id: optionIdAt(index), text })),
      correct: [optionIdAt(correctIndex)],
      explanation: `${range.cidr} is the ${range.label} range: a /${32 - hostBits} leaves ${hostBits} host bits, so 2^${hostBits} = ${correctText} addresses. The prefix length determines the size, not the label.`,
      difficulty: ctx.difficulty,
      tags: ['addressing', 'subnetting', 'private'],
    }
  },
}
