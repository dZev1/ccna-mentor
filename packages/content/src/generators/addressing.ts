import { ipv4 } from '@ccna/shared'
import type { GenerateContext, QuestionGenerator } from '@ccna/shared'
import { buildOptions } from '@ccna/shared'

function octetBits(value: number): string {
  return value.toString(2).padStart(8, '0')
}

export const binaryDecimalGenerator: QuestionGenerator = {
  id: 'gen-binary-decimal',
  type: 'single',
  minDifficulty: 1,
  maxDifficulty: 2,
  generate(ctx: GenerateContext) {
    const value = ctx.rng.int(0, 256)
    const wrong = [value - 1, value + 1, value - 2, value + 2, value - 3, value + 3]
      .filter((n) => n >= 0 && n <= 255)
      .map(String)
    const built = buildOptions({
      rng: ctx.rng,
      correct: [String(value)],
      wrong,
      optionCount: 4,
    })
    return {
      generatorId: 'gen-binary-decimal',
      topicId: ctx.topicId,
      type: 'single',
      stem: `What is the decimal value of the binary octet ${octetBits(value)}?`,
      options: built.options,
      correct: built.correct,
      explanation: `${octetBits(value)} in binary is ${value} in decimal: the enabled bits add up to ${value}.`,
      difficulty: ctx.difficulty,
      tags: ['addressing', 'binary', 'conversion'],
    }
  },
}

export const osiLayerGenerator: QuestionGenerator = {
  id: 'gen-osi-layer',
  type: 'single',
  minDifficulty: 1,
  maxDifficulty: 2,
  generate(ctx: GenerateContext) {
    const facts = [
      {
        layer: 'Layer 1 (Physical)',
        item: 'electrical signals, cabling and bits on the wire',
        pdu: 'bits',
      },
      {
        layer: 'Layer 2 (Data Link)',
        item: 'MAC addressing, 802.1Q VLAN tagging and switches',
        pdu: 'frame',
      },
      {
        layer: 'Layer 3 (Network)',
        item: 'logical IP addressing, OSPF and packet routing',
        pdu: 'packet',
      },
      {
        layer: 'Layer 4 (Transport)',
        item: 'TCP/UDP port numbers, windowing and segmentation',
        pdu: 'segment / datagram',
      },
      {
        layer: 'Layer 5 (Session)',
        item: 'establishing, managing and terminating dialogues between hosts',
        pdu: 'data',
      },
      {
        layer: 'Layer 6 (Presentation)',
        item: 'data formatting, character encoding and TLS encryption',
        pdu: 'data',
      },
      {
        layer: 'Layer 7 (Application)',
        item: 'HTTP, DNS and SSH interfaces directly serving user applications',
        pdu: 'data',
      },
    ]
    const fact = ctx.rng.pick(facts)
    const others = facts.filter((f) => f.layer !== fact.layer)
    const wrong = ctx.rng.sample(others, 3).map((f) => f.layer)
    const built = buildOptions({
      rng: ctx.rng,
      correct: [fact.layer],
      wrong,
      optionCount: 4,
    })
    return {
      generatorId: 'gen-osi-layer',
      topicId: ctx.topicId,
      type: 'single',
      stem: `Which OSI layer is responsible for ${fact.item} (PDU: ${fact.pdu})?`,
      options: built.options,
      correct: built.correct,
      explanation: `The function "${fact.item}" belongs to ${fact.layer}, where the unit of exchange is ${fact.pdu}.`,
      difficulty: ctx.difficulty,
      tags: ['osi', 'model', 'pdu'],
    }
  },
}

export function randomPrivateCidr(
  ctx: GenerateContext,
  prefix: number,
): { cidr: string; network: number } {
  return ipv4.randomPrivateCidr(ctx.rng, prefix)
}
