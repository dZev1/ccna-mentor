import { describe, expect, it } from 'vitest'
import { AllocationError, Ipv4Error } from '../ipv4/index.ts'
import { parseCidr, prefixForHosts, splitIntoEqual } from '../ipv4/index.ts'
import { generateExercise } from './generate.ts'
import { subnetAtIndex } from '../ipv6/address.ts'
import { parseIpv6, splitInto64s } from '../ipv6/index.ts'
import { solve } from './solve.ts'
import { validateAnswer } from './validate.ts'
import type {
  SubnetExercise,
  SubnetInput,
  SubnetExerciseType,
  Difficulty,
} from './types.ts'
import { SUBNET_EXERCISE_TYPES } from './types.ts'

function stripSlash(text: string): string {
  return text.startsWith('/') ? text.slice(1) : text
}

describe('subnet / edge cases documentados del gate', () => {
  it('/31 da 2 hosts utilisables (RFC 3021)', () => {
    const result = validateAnswer(
      'host-count',
      { kind: 'cidr', cidr: '192.0.2.1/31' },
      '2',
    )
    expect(result.correct).toBe(true)
    expect(solve('first-usable', { kind: 'cidr', cidr: '192.0.2.1/31' }).answer).toBe(
      '192.0.2.0',
    )
    expect(solve('last-usable', { kind: 'cidr', cidr: '192.0.2.1/31' }).answer).toBe(
      '192.0.2.1',
    )
  })

  it('/32 es una dirección única', () => {
    expect(solve('host-count', { kind: 'cidr', cidr: '203.0.113.7/32' }).answer).toBe('1')
    expect(solve('first-usable', { kind: 'cidr', cidr: '203.0.113.7/32' }).answer).toBe(
      '203.0.113.7',
    )
    expect(solve('last-usable', { kind: 'cidr', cidr: '203.0.113.7/32' }).answer).toBe(
      '203.0.113.7',
    )
    expect(
      solve('network-address', { kind: 'cidr', cidr: '203.0.113.7/32' }).answer,
    ).toBe('203.0.113.7')
    expect(
      solve('broadcast-address', { kind: 'cidr', cidr: '203.0.113.7/32' }).answer,
    ).toBe('203.0.113.7')
  })

  it('/0 cubre 0.0.0.0/0', () => {
    const network = solve('network-address', {
      kind: 'cidr',
      cidr: '100.64.0.7/0',
    }).answer
    expect(network).toBe('0.0.0.0')
    expect(solve('host-count', { kind: 'cidr', cidr: '0.0.0.0/0' }).answer).toBe(
      String(2 ** 32 - 2),
    )
  })

  it('la red es 0.0.0.0 para cualquier /0', () => {
    expect(
      validateAnswer('network-address', { kind: 'cidr', cidr: '192.0.2.5/0' }, '0.0.0.0')
        .correct,
    ).toBe(true)
  })

  it('saltos de máscara: pasar de 14 a 16 hosts salta de /28 a /27', () => {
    expect(prefixForHosts(14)).toBe(28)
    expect(prefixForHosts(15)).toBe(27)
    expect(prefixForHosts(16)).toBe(27)
    expect(prefixForHosts(254)).toBe(24)
    expect(prefixForHosts(255)).toBe(23)
    expect(prefixForHosts(256)).toBe(23)
  })

  it('hosts imposible: 2^32 − 1 no cabe en 0.0.0.0/0', () => {
    expect(() => prefixForHosts(2 ** 32 - 1)).toThrow(AllocationError)
  })

  it('VLSM que no entra en el padre lanza AllocationError', () => {
    expect(() =>
      validateAnswer(
        'vlsm',
        {
          kind: 'vlsm',
          block: '10.0.0.0/24',
          requirements: [
            { label: 'LAN A', hosts: 120 },
            { label: 'LAN B', hosts: 120 },
            { label: 'LAN C', hosts: 16 },
          ],
          target: 0,
        },
        '10.0.0.0/25',
      ),
    ).toThrow(AllocationError)
  })

  it('sumarización de rutas no adyacentes queda separada', () => {
    expect(() =>
      validateAnswer(
        'summarize',
        {
          kind: 'routes',
          routes: ['10.1.0.0/24', '10.2.0.0/24', '10.3.0.0/24', '10.4.0.0/24'],
        },
        '10.0.0.0/22',
      ),
    ).toThrow(/no se puede resumir/i)
  })

  it('splitIntoEqual: /30 en 8 subredes es imposible, en 4 es válido', () => {
    expect(() => splitIntoEqual(parseCidr('192.0.2.0/30'), 8)).toThrow(Ipv4Error)
    expect(splitIntoEqual(parseCidr('192.0.2.0/30'), 4)).toHaveLength(4)
  })
})

describe('subnet / answers conocidas por construcción', () => {
  const cases: readonly {
    type: SubnetExerciseType
    input: SubnetInput
    expected: string
  }[] = [
    {
      type: 'network-address',
      input: { kind: 'cidr', cidr: '10.0.0.0/24' },
      expected: '10.0.0.0',
    },
    {
      type: 'network-address',
      input: { kind: 'cidr', cidr: '192.168.5.130/26' },
      expected: '192.168.5.128',
    },
    {
      type: 'broadcast-address',
      input: { kind: 'cidr', cidr: '192.168.5.130/26' },
      expected: '192.168.5.191',
    },
    {
      type: 'first-usable',
      input: { kind: 'cidr', cidr: '192.168.5.130/26' },
      expected: '192.168.5.129',
    },
    {
      type: 'last-usable',
      input: { kind: 'cidr', cidr: '192.168.5.130/26' },
      expected: '192.168.5.190',
    },
    {
      type: 'host-count',
      input: { kind: 'cidr', cidr: '192.168.5.130/26' },
      expected: '62',
    },
    {
      type: 'mask-from-prefix',
      input: { kind: 'prefix', prefix: 26 },
      expected: '255.255.255.192',
    },
    {
      type: 'wildcard-from-prefix',
      input: { kind: 'prefix', prefix: 21 },
      expected: '0.0.7.255',
    },
    {
      type: 'prefix-from-mask',
      input: { kind: 'mask', mask: '255.255.255.252' },
      expected: '/30',
    },
    {
      type: 'split-equal',
      input: { kind: 'split', parent: '10.0.0.0/24', count: 4, index: 2 },
      expected: '10.0.0.128/26',
    },
    {
      type: 'vlsm',
      input: {
        kind: 'vlsm',
        block: '10.0.0.0/24',
        requirements: [
          { label: 'LAN A', hosts: 30 },
          { label: 'LAN B', hosts: 60 },
          { label: 'LAN C', hosts: 10 },
        ],
        target: 0,
      },
      expected: '10.0.0.64/27',
    },
    {
      type: 'summarize',
      input: { kind: 'routes', routes: ['10.1.0.0/24', '10.1.1.0/24'] },
      expected: '10.1.0.0/23',
    },
    {
      type: 'ipv6-split-64',
      input: { kind: 'ipv6-split', cidr: '2001:db8::/48', index: 2 },
      expected: '2001:db8:0:2::/64',
    },
    {
      type: 'ipv6-eui64',
      input: {
        kind: 'ipv6-eui64',
        mac: '00:11:22:33:44:55',
        prefix: '2001:db8:abcd:1::/64',
      },
      expected: '2001:db8:abcd:1:211:22ff:fe33:4455',
    },
    {
      type: 'ipv6-link-local',
      input: { kind: 'ipv6-link-local', mac: '00:11:22:33:44:55' },
      expected: 'fe80::211:22ff:fe33:4455',
    },
  ]

  for (const testCase of cases) {
    it(`${testCase.type} → ${testCase.expected}`, () => {
      const solved = solve(testCase.type, testCase.input)
      expect(solved.answer).toBe(testCase.expected)
      expect(solved.explanation.length).toBeGreaterThan(0)

      const validated = validateAnswer(testCase.type, testCase.input, testCase.expected)
      expect(validated.correct).toBe(true)
    })
  }
})

describe('subnet / validate tolera formatos alternativos', () => {
  it('distingue mayúsculas en IPv6 y acepta /prefijo de más', () => {
    const exercise = solve('ipv6-link-local', {
      kind: 'ipv6-link-local',
      mac: '0a:00:00:00:00:01',
    })
    const answer = String(exercise.answer)
    expect(
      validateAnswer(
        'ipv6-link-local',
        { kind: 'ipv6-link-local', mac: '0a:00:00:00:00:01' },
        answer.toUpperCase(),
      ),
    ).toEqual({
      correct: true,
      expected: exercise.answer,
      explanation: exercise.explanation,
    })
  })

  it('accepta "30" o "/30" para un prefijo', () => {
    const input: SubnetInput = { kind: 'mask', mask: '255.255.255.252' }
    for (const given of ['30', '/30']) {
      expect(validateAnswer('prefix-from-mask', input, given).correct).toBe(true)
    }
  })

  it('rechaza una respuesta incorrecta y devuelve la esperada', () => {
    const result = validateAnswer(
      'network-address',
      { kind: 'cidr', cidr: '10.0.0.0/24' },
      '10.0.0.1',
    )
    expect(result.correct).toBe(false)
    expect(result.expected).toBe('10.0.0.0')
  })
})

describe('subnet / reproducibilidad por semilla', () => {
  for (const type of SUBNET_EXERCISE_TYPES) {
    it(`${type}: misma semilla produce idéntico ejercicio`, () => {
      const first = generateExercise({ type, difficulty: 3, seed: 'test-seed' })
      const second = generateExercise({ type, difficulty: 3, seed: 'test-seed' })
      expect(second).toEqual(first)
    })
  }

  it('semillas distintas generan ejercicios distintos', () => {
    const inputs = new Set<string>()
    for (let i = 0; i < 8; i += 1) {
      const exercise = generateExercise({
        type: 'ipv6-eui64',
        difficulty: 3,
        seed: `seed-${i}`,
      })
      inputs.add(JSON.stringify(exercise.input))
    }
    expect(inputs.size).toBe(8)
  })

  it('el input de un ejercicio generado valida contra su propia respuesta', () => {
    for (const type of SUBNET_EXERCISE_TYPES) {
      for (let i = 0; i < 4; i += 1) {
        const exercise = generateExercise({
          type,
          difficulty: ((i % 5) + 1) as Difficulty,
          seed: `seed-${i}`,
        })
        const solved = solve(type, exercise.input)
        const result = validateAnswer(type, exercise.input, solved.answer)
        expect(
          result.correct,
          `${type} (d=${exercise.difficulty}, seed ${i}): ${exercise.prompt}`,
        ).toBe(true)
      }
    }
  })

  it('el generador nunca produce VLSM que no cabe en el padre', () => {
    for (let i = 0; i < 25; i += 1) {
      const exercise: SubnetExercise = generateExercise({
        type: 'vlsm',
        difficulty: ((i % 5) + 1) as Difficulty,
        seed: `vlsm-${i}`,
      })
      expect(() => solve('vlsm', exercise.input)).not.toThrow(AllocationError)
    }
  })

  it('solve(vlsm) busca la asignación por requisito destino sin asumir orden sin ordenar', () => {
    const generated = generateExercise({ type: 'vlsm', difficulty: 2, seed: 's3' })
    const input = generated.input as Extract<SubnetInput, { readonly kind: 'vlsm' }>
    const targetReq = input.requirements[input.target]!
    expect(targetReq.label).toBe('LAN C')
    expect(targetReq.hosts).toBe(62)

    const solved = solve('vlsm', input)
    expect(String(solved.answer)).toMatch(/\/26$/)
    expect(solved.explanation).toContain('"LAN C"')
  })

  it('subnetAtIndex coincide con splitInto64s', () => {
    const index = 12
    const direct = subnetAtIndex({ address: parseIpv6('2001:db8::'), prefix: 48 }, index)
    const viaSplit = splitInto64s({ address: parseIpv6('2001:db8::'), prefix: 48 })[index]
    expect(direct.address as bigint).toBe(viaSplit?.address)
    expect(
      solve('ipv6-split-64', { kind: 'ipv6-split', cidr: '2001:db8::/48', index: 12 })
        .answer,
    ).toBe('2001:db8:0:c::/64')
  })
})

describe('subnet / generación no trivial por dificultad', () => {
  const addressTypes: readonly SubnetExerciseType[] = [
    'network-address',
    'broadcast-address',
    'first-usable',
    'last-usable',
    'host-count',
  ]

  function givenCidr(
    exercise: SubnetExercise,
  ): Extract<SubnetInput, { readonly kind: 'cidr' }> {
    return exercise.input as Extract<SubnetInput, { readonly kind: 'cidr' }>
  }

  it('la IP del enunciado es un host, nunca la red ni el broadcast', () => {
    for (const type of addressTypes) {
      for (let i = 0; i < 40; i += 1) {
        const exercise = generateExercise({
          type,
          difficulty: ((i % 5) + 1) as Difficulty,
          seed: `host-${i}`,
        })
        const input = givenCidr(exercise)
        const given = input.cidr.split('/')[0] ?? ''
        const network = String(solve('network-address', input).answer)
        const broadcast = String(solve('broadcast-address', input).answer)
        expect(given, `${type}: ${input.cidr}`).not.toBe(network)
        expect(given, `${type}: ${input.cidr}`).not.toBe(broadcast)
      }
    }
  })

  it('básico (/24–/26) y avanzado (≤ /21) no son el mismo ejercicio', () => {
    const basicPrefixes = new Set<number>()
    const advancedPrefixes = new Set<number>()
    const basicAnswers = new Set<string>()
    const advancedAnswers = new Set<string>()

    for (let i = 0; i < 60; i += 1) {
      const basic = generateExercise({
        type: 'network-address',
        difficulty: 2,
        seed: `basic-${i}`,
      })
      const advanced = generateExercise({
        type: 'network-address',
        difficulty: 5,
        seed: `advanced-${i}`,
      })
      const basicInput = givenCidr(basic)
      const advancedInput = givenCidr(advanced)
      basicPrefixes.add(Number(basicInput.cidr.split('/')[1]))
      advancedPrefixes.add(Number(advancedInput.cidr.split('/')[1]))
      basicAnswers.add(String(solve('network-address', basicInput).answer))
      advancedAnswers.add(String(solve('network-address', advancedInput).answer))
    }

    expect([...basicPrefixes].every((p) => p >= 24 && p <= 26)).toBe(true)
    expect([...advancedPrefixes].some((p) => p <= 21)).toBe(true)
    expect(basicAnswers.size).toBeGreaterThan(1)
    expect(advancedAnswers.size).toBeGreaterThan(1)
  })
})

describe('subnet / formatos de respuesta', () => {
  it('answers IPv4 aceptan el prefijo de más', () => {
    const input: SubnetInput = { kind: 'cidr', cidr: '10.0.0.0/24' }
    expect(validateAnswer('network-address', input, '10.0.0.0/24').correct).toBe(true)
  })

  it('stripSlash helper internal', () => {
    expect(stripSlash('/30')).toBe('30')
  })
})
