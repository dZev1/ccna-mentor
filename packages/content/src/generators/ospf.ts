import type { GenerateContext, QuestionGenerator } from '@ccna/shared'
import { buildOptions } from '@ccna/shared'

const LINKS = [
  { bandwidth: '64 kbps', kbps: 64, refMbps: 100, cost: '1562' },
  { bandwidth: '1.544 Mbps (T1)', kbps: 1_544, refMbps: 100, cost: '64' },
  { bandwidth: '10 Mbps', kbps: 10_000, refMbps: 100, cost: '10' },
  { bandwidth: '100 Mbps', kbps: 100_000, refMbps: 100, cost: '1' },
  { bandwidth: '1 Gbps', kbps: 1_000_000, refMbps: 100, cost: '1' },
  { bandwidth: '100 Mbps', kbps: 100_000, refMbps: 1_000, cost: '10' },
  { bandwidth: '1 Gbps', kbps: 1_000_000, refMbps: 10_000, cost: '10' },
  { bandwidth: '10 Gbps', kbps: 10_000_000, refMbps: 10_000, cost: '1' },
]

export const ospfCostGenerator: QuestionGenerator = {
  id: 'gen-ospf-cost',
  type: 'single',
  minDifficulty: 2,
  maxDifficulty: 3,
  generate(ctx: GenerateContext) {
    const link = ctx.rng.pick(LINKS)
    const wrong = ['1', '10', '64', '100', '1000', '1562'].filter((c) => c !== link.cost)
    const built = buildOptions({
      rng: ctx.rng,
      correct: [link.cost],
      wrong: ctx.rng.sample(wrong, 3),
      optionCount: 4,
    })
    const refKbps = link.refMbps * 1_000
    return {
      generatorId: 'gen-ospf-cost',
      topicId: ctx.topicId,
      type: 'single',
      stem: `A router runs OSPF (reference-bandwidth ${link.refMbps} Mbps) on a ${link.bandwidth} link. What is its OSPF interface cost?`,
      options: built.options,
      correct: built.correct,
      explanation: `OSPF cost = floor(${refKbps.toLocaleString('en-US')} kbps / ${link.kbps.toLocaleString('en-US')} kbps) with a minimum of 1 = ${link.cost}.`,
      difficulty: ctx.difficulty,
      tags: ['ospf', 'cost', 'routing', 'd3'],
    }
  },
}
