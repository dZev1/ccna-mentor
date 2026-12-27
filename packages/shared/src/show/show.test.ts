import { describe, expect, it } from 'vitest'
import { containsAddress, parseCidr, parseIpv4 } from '../ipv4/index.ts'
import {
  SHOW_EXERCISE_TYPES,
  SHOW_OPTION_IDS,
  SHOW_SCENARIO_TYPES,
  ShowGenerateRequestSchema,
  ShowValidateRequestSchema,
  generateShowExercise,
  solveShowExercise,
  validateShowAnswer,
  type Difficulty,
  type ShowOptionId,
  type ShowScenarioType,
} from './index.ts'

const DIFFICULTIES: readonly Difficulty[] = [1, 2, 3, 4, 5]

const EXPECTED_DOMAINS: Record<ShowScenarioType, '2.0' | '3.0' | '5.0'> = {
  'ip-route': '3.0',
  'spanning-tree': '2.0',
  'interfaces-trunk': '2.0',
  'ospf-neighbor': '3.0',
  'access-lists': '5.0',
  'mac-address-table': '2.0',
}

function optionTextById(
  options: readonly { readonly id: ShowOptionId; readonly text: string }[],
  id: ShowOptionId,
): string {
  const found = options.find((opt) => opt.id === id)
  if (found === undefined) {
    throw new Error(`option ${id} not found`)
  }
  return found.text
}

describe('show outputs trainer engine', () => {
  it('is 100% deterministic for any (type, difficulty, seed)', () => {
    for (const type of SHOW_EXERCISE_TYPES) {
      for (const difficulty of DIFFICULTIES) {
        const seed = `det-${type}-${difficulty}`
        const first = solveShowExercise({ type, difficulty, seed })
        const second = solveShowExercise({ type, difficulty, seed })
        expect(second).toEqual(first)
        expect(generateShowExercise({ type, difficulty, seed })).toEqual(first.exercise)
      }
    }
  })

  it('never leaks answer metadata in generateShowExercise()', () => {
    for (const type of SHOW_EXERCISE_TYPES) {
      const exercise = generateShowExercise({ type, difficulty: 3, seed: `leak-${type}` })
      expect('correctOptionId' in exercise).toBe(false)
      expect('explanation' in exercise).toBe(false)
      expect('highlightLines' in exercise).toBe(false)
    }
  })

  it('guarantees 4 unique options, valid highlightLines, and domain mapping across 25 seeds x 5 difficulties', () => {
    for (const type of SHOW_EXERCISE_TYPES) {
      const seenQuestions = new Set<string>()
      const seenResolved = new Set<ShowScenarioType>()

      for (const difficulty of DIFFICULTIES) {
        for (let i = 0; i < 25; i += 1) {
          const seed = `sweep-${type}-d${difficulty}-s${i}`
          const solved = solveShowExercise({ type, difficulty, seed })
          const { exercise } = solved

          expect(exercise.type).toBe(type)
          if (type !== 'mixed') {
            expect(exercise.resolvedType).toBe(type)
          }
          expect(exercise.domainId).toBe(EXPECTED_DOMAINS[exercise.resolvedType])
          expect(exercise.output.length).toBeGreaterThan(2)

          expect(exercise.options.map((o) => o.id)).toEqual([...SHOW_OPTION_IDS])
          const uniqueTexts = new Set(exercise.options.map((o) => o.text.trim()))
          expect(uniqueTexts.size).toBe(4)
          expect(uniqueTexts.has('')).toBe(false)

          expect(solved.highlightLines.length).toBeGreaterThan(0)
          for (const line of solved.highlightLines) {
            expect(Number.isInteger(line)).toBe(true)
            expect(line).toBeGreaterThanOrEqual(1)
            expect(line).toBeLessThanOrEqual(exercise.output.length)
          }

          seenQuestions.add(
            `${exercise.command}|${exercise.question}|${exercise.context ?? ''}`,
          )
          seenResolved.add(exercise.resolvedType)
        }
      }

      expect(seenQuestions.size).toBeGreaterThan(10)
      if (type === 'mixed') {
        expect(seenResolved.size).toBe(SHOW_SCENARIO_TYPES.length)
      }
    }
  })

  it('validates correct and incorrect answers consistently', () => {
    for (const type of SHOW_EXERCISE_TYPES) {
      const difficulty: Difficulty = 4
      const seed = `val-${type}`
      const solved = solveShowExercise({ type, difficulty, seed })

      for (const id of SHOW_OPTION_IDS) {
        const result = validateShowAnswer({ type, difficulty, seed, chosen: id })
        expect(result.correct).toBe(id === solved.correctOptionId)
        expect(result.correctOptionId).toBe(solved.correctOptionId)
        expect(result.resolvedType).toBe(solved.exercise.resolvedType)
        expect(result.explanation).toBe(solved.explanation)
        expect(result.highlightLines).toEqual(solved.highlightLines)
      }
    }
  })

  it('independently solves show ip route via LPM + AD from printed output', () => {
    for (const difficulty of DIFFICULTIES) {
      for (let i = 0; i < 15; i += 1) {
        const solved = solveShowExercise({
          type: 'ip-route',
          difficulty,
          seed: `lpm-d${difficulty}-${i}`,
        })
        const { exercise } = solved
        const destMatch = exercise.context?.match(/(\d+\.\d+\.\d+\.\d+)/)
        expect(destMatch?.[1]).toBeTruthy()
        const destIp = parseIpv4(destMatch?.[1] ?? '0.0.0.0')

        interface ParsedRoute {
          prefix: number
          ad: number
          expectedText: string
          lineNo: number
        }
        const parsed: ParsedRoute[] = []

        exercise.output.forEach((line, idx) => {
          const connected = line.match(
            /^C\s+(\d+\.\d+\.\d+\.\d+\/\d+)\s+is directly connected,\s+(\S+)$/,
          )
          if (connected?.[1] !== undefined && connected[2] !== undefined) {
            const cidr = parseCidr(connected[1])
            if (containsAddress(cidr, destIp)) {
              parsed.push({
                prefix: cidr.prefix,
                ad: 0,
                expectedText: `Entregar directamente por ${connected[2]} (red conectada)`,
                lineNo: idx + 1,
              })
            }
            return
          }

          const dynamic = line.match(
            /^[A-Z]\*?\s+(\d+\.\d+\.\d+\.\d+\/\d+)\s+\[(\d+)\/\d+\]\s+via\s+(\d+\.\d+\.\d+\.\d+),\s+(\S+)$/,
          )
          if (
            dynamic?.[1] !== undefined &&
            dynamic[2] !== undefined &&
            dynamic[3] !== undefined &&
            dynamic[4] !== undefined
          ) {
            const cidr = parseCidr(dynamic[1])
            if (containsAddress(cidr, destIp)) {
              parsed.push({
                prefix: cidr.prefix,
                ad: Number(dynamic[2]),
                expectedText: `Reenviar vía ${dynamic[3]} por ${dynamic[4]}`,
                lineNo: idx + 1,
              })
            }
          }
        })

        parsed.sort((a, b) => b.prefix - a.prefix || a.ad - b.ad)
        const best = parsed[0]
        const actualAnswer = optionTextById(exercise.options, solved.correctOptionId)

        if (best === undefined) {
          expect(actualAnswer).toContain('Descartar')
        } else {
          expect(actualAnswer).toBe(best.expectedText)
          expect(solved.highlightLines).toContain(best.lineNo)
        }
      }
    }
  })

  it('independently evaluates show access-lists top-down with wildcard math and implicit deny', () => {
    let sawImplicitDeny = false
    let sawExplicitMatch = false

    const portFromKeyword = (token: string): number => {
      if (token === 'www') return 80
      if (token === 'telnet') return 23
      if (token === 'domain') return 53
      return Number(token)
    }

    const matchAddrTokens = (
      ip: number,
      tokens: string[],
      pos: number,
    ): [boolean, number] => {
      const tok = tokens[pos]
      if (tok === 'any') return [true, pos + 1]
      if (tok === 'host') {
        const target = parseIpv4(tokens[pos + 1] ?? '0.0.0.0')
        return [ip >>> 0 === target >>> 0, pos + 2]
      }
      const net = parseIpv4(tok ?? '0.0.0.0')
      const wc = parseIpv4(tokens[pos + 1] ?? '0.0.0.0')
      return [((ip ^ net) & (~wc >>> 0)) >>> 0 === 0, pos + 2]
    }

    for (const difficulty of DIFFICULTIES) {
      for (let i = 0; i < 20; i += 1) {
        const solved = solveShowExercise({
          type: 'access-lists',
          difficulty,
          seed: `acl-d${difficulty}-${i}`,
        })
        const { exercise } = solved
        const pkt = exercise.context?.match(
          /(TCP|UDP|ICMP)\s+(\d+\.\d+\.\d+\.\d+)\s+->\s+(\d+\.\d+\.\d+\.\d+)(?::(\d+))?/,
        )
        expect(pkt).not.toBeNull()
        const proto = (pkt?.[1] ?? 'TCP').toLowerCase()
        const srcIp = parseIpv4(pkt?.[2] ?? '0.0.0.0')
        const dstIp = parseIpv4(pkt?.[3] ?? '0.0.0.0')
        const dstPort = pkt?.[4] !== undefined ? Number(pkt[4]) : null

        let expected = 'Denegado por el deny ip any any implícito al final'
        for (const line of exercise.output.slice(1)) {
          const tokens = line.trim().split(/\s+/)
          const seq = Number(tokens[0])
          const action = tokens[1]
          const ruleProto = tokens[2]
          if (ruleProto !== 'ip' && ruleProto !== proto) continue
          const [srcOk, nextPos] = matchAddrTokens(srcIp, tokens, 3)
          if (!srcOk) continue
          const [dstOk, afterDst] = matchAddrTokens(dstIp, tokens, nextPos)
          if (!dstOk) continue
          if (tokens[afterDst] === 'eq') {
            const rulePort = portFromKeyword(tokens[afterDst + 1] ?? '0')
            if (dstPort !== rulePort) continue
          }
          expected =
            action === 'permit'
              ? `Permitido por la secuencia ${seq}`
              : `Denegado por la secuencia ${seq}`
          break
        }

        const actual = optionTextById(exercise.options, solved.correctOptionId)
        expect(actual).toBe(expected)
        if (expected.includes('implícito')) sawImplicitDeny = true
        else sawExplicitMatch = true
      }
    }

    expect(sawImplicitDeny).toBe(true)
    expect(sawExplicitMatch).toBe(true)
  })

  it('independently verifies show mac address-table L2 decisions including VLAN isolation and same-port filter', () => {
    let sawUnicast = false
    let sawFlood = false
    let sawFilter = false
    let sawCrossVlan = false

    for (const difficulty of DIFFICULTIES) {
      for (let i = 0; i < 20; i += 1) {
        const solved = solveShowExercise({
          type: 'mac-address-table',
          difficulty,
          seed: `mac-d${difficulty}-${i}`,
        })
        const { exercise } = solved
        const frameMatch = exercise.context?.match(
          /VLAN\s+(\d+)\s+·\s+Src MAC\s+([0-9a-f.]+)\s+·\s+Dst MAC\s+([0-9a-f.]+)\s+·\s+Puerto\s+(\S+)/,
        )
        expect(frameMatch).not.toBeNull()
        const frameVlan = Number(frameMatch?.[1])
        const dstMac = frameMatch?.[3] ?? ''
        const inPort = frameMatch?.[4] ?? ''

        const table: { vlan: number; mac: string; port: string }[] = []
        for (const line of exercise.output) {
          const row = line.match(/^\s*(\d+)\s+([0-9a-f.]+)\s+(?:DYNAMIC|STATIC)\s+(\S+)$/)
          if (row?.[1] !== undefined && row[2] !== undefined && row[3] !== undefined) {
            table.push({ vlan: Number(row[1]), mac: row[2], port: row[3] })
          }
        }

        const sameVlanMatch = table.find((e) => e.vlan === frameVlan && e.mac === dstMac)
        const otherVlanMatch = table.find((e) => e.vlan !== frameVlan && e.mac === dstMac)
        const actual = optionTextById(exercise.options, solved.correctOptionId)

        if (dstMac === 'ffff.ffff.ffff') {
          expect(actual).toBe(
            `Inundar (flood) por todos los puertos de la VLAN ${frameVlan} excepto ${inPort}`,
          )
          sawFlood = true
        } else if (sameVlanMatch !== undefined && sameVlanMatch.port === inPort) {
          expect(actual).toBe(
            `Filtrar (descartar) la trama: la MAC destino ya está en ${inPort}`,
          )
          sawFilter = true
        } else if (sameVlanMatch !== undefined) {
          expect(actual).toBe(`Reenviar en unicast únicamente por ${sameVlanMatch.port}`)
          sawUnicast = true
        } else {
          expect(actual).toBe(
            `Inundar (flood) por todos los puertos de la VLAN ${frameVlan} excepto ${inPort}`,
          )
          sawFlood = true
          if (otherVlanMatch !== undefined) sawCrossVlan = true
        }
      }
    }

    expect(sawUnicast).toBe(true)
    expect(sawFlood).toBe(true)
    expect(sawFilter).toBe(true)
    expect(sawCrossVlan).toBe(true)
  })

  it('verifies STP priority math, trunk 3-list hierarchy, and OSPF states', () => {
    for (let i = 0; i < 20; i += 1) {
      const difficulty = DIFFICULTIES[i % DIFFICULTIES.length] ?? 1
      const stp = solveShowExercise({
        type: 'spanning-tree',
        difficulty,
        seed: `stp-${i}`,
      })
      const vlanMatch = stp.exercise.command.match(/vlan\s+(\d+)/)
      const vlan = Number(vlanMatch?.[1])
      expect(vlan).toBeGreaterThan(0)
      const bridgeLine = stp.exercise.output.find((l) =>
        l.includes('Bridge ID  Priority'),
      )
      const prioMatch = bridgeLine?.match(
        /Priority\s+(\d+)\s+\(priority\s+(\d+)\s+sys-id-ext\s+(\d+)\)/,
      )
      expect(prioMatch).not.toBeNull()
      expect(Number(prioMatch?.[1])).toBe(Number(prioMatch?.[2]) + Number(prioMatch?.[3]))
      expect(Number(prioMatch?.[2]) % 4096).toBe(0)
      expect(Number(prioMatch?.[3])).toBe(vlan)
    }

    const parseVlanCsv = (raw: string): Set<number> => {
      if (raw === '1-4094') return new Set([-1])
      return new Set(
        raw
          .split(',')
          .map((x) => Number(x))
          .filter((n) => Number.isInteger(n)),
      )
    }

    for (let i = 0; i < 20; i += 1) {
      const difficulty = DIFFICULTIES[i % DIFFICULTIES.length] ?? 1
      const trunk = solveShowExercise({
        type: 'interfaces-trunk',
        difficulty,
        seed: `trunk-${i}`,
      })
      const lines = trunk.exercise.output
      const idxAllowed = lines.indexOf('Port        Vlans allowed on trunk')
      const idxActive = lines.indexOf(
        'Port        Vlans allowed and active in management domain',
      )
      const idxForwarding = lines.indexOf(
        'Port        Vlans in spanning tree forwarding state and not pruned',
      )
      expect(idxAllowed).toBeGreaterThan(0)
      expect(idxActive).toBeGreaterThan(idxAllowed)
      expect(idxForwarding).toBeGreaterThan(idxActive)

      const readSection = (start: number): Map<string, Set<number>> => {
        const map = new Map<string, Set<number>>()
        for (let lineIdx = start + 1; lineIdx < lines.length; lineIdx += 1) {
          const line = lines[lineIdx]
          if (line === undefined || line.trim() === '') break
          const parts = line.trim().split(/\s+/)
          if (parts[0] !== undefined && parts[1] !== undefined) {
            map.set(parts[0], parseVlanCsv(parts[1]))
          }
        }
        return map
      }

      const allowedMap = readSection(idxAllowed)
      const activeMap = readSection(idxActive)
      const fwdMap = readSection(idxForwarding)

      for (const [port, fwdSet] of fwdMap.entries()) {
        const activeSet = activeMap.get(port)
        const allowedSet = allowedMap.get(port)
        expect(activeSet).toBeDefined()
        expect(allowedSet).toBeDefined()
        for (const v of fwdSet) {
          expect(activeSet?.has(v)).toBe(true)
          expect(allowedSet?.has(-1) || allowedSet?.has(v)).toBe(true)
        }
        for (const v of activeSet ?? []) {
          expect(allowedSet?.has(-1) || allowedSet?.has(v)).toBe(true)
        }
      }
    }

    const ospfStatesSeen = new Set<string>()
    for (let i = 0; i < 30; i += 1) {
      const difficulty = DIFFICULTIES[i % DIFFICULTIES.length] ?? 1
      const ospf = solveShowExercise({
        type: 'ospf-neighbor',
        difficulty,
        seed: `ospf-${i}`,
      })
      for (const line of ospf.exercise.output.slice(1)) {
        const m = line.match(
          /(FULL\/DR|FULL\/BDR|FULL\/DROTHER|2WAY\/DROTHER|FULL\/-|EXSTART\/-|INIT\/-)/,
        )
        if (m?.[1] !== undefined) ospfStatesSeen.add(m[1])
      }
    }
    expect(ospfStatesSeen.has('FULL/DR')).toBe(true)
    expect(ospfStatesSeen.has('FULL/BDR')).toBe(true)
    expect(ospfStatesSeen.has('2WAY/DROTHER')).toBe(true)
    expect(ospfStatesSeen.has('FULL/-')).toBe(true)
    expect(ospfStatesSeen.has('EXSTART/-')).toBe(true)
  })

  it('enforces boundary validation through Zod schemas', () => {
    const genOk = ShowGenerateRequestSchema.safeParse({ type: 'mixed', difficulty: 3 })
    expect(genOk.success).toBe(true)
    if (genOk.success) {
      expect(genOk.data.seed).toBe('default')
    }

    expect(
      ShowGenerateRequestSchema.safeParse({ type: 'bogus', difficulty: 2, seed: 'a' })
        .success,
    ).toBe(false)
    expect(
      ShowGenerateRequestSchema.safeParse({ type: 'ip-route', difficulty: 6, seed: 'a' })
        .success,
    ).toBe(false)
    expect(
      ShowGenerateRequestSchema.safeParse({ type: 'ip-route', difficulty: 2, seed: '' })
        .success,
    ).toBe(false)

    const valOk = ShowValidateRequestSchema.safeParse({
      type: 'ospf-neighbor',
      difficulty: 4,
      seed: 's1',
      chosen: 'b',
    })
    expect(valOk.success).toBe(true)
    if (valOk.success) {
      expect(valOk.data.durationMs).toBe(0)
    }

    expect(
      ShowValidateRequestSchema.safeParse({
        type: 'ospf-neighbor',
        difficulty: 4,
        seed: 's1',
        chosen: 'z',
      }).success,
    ).toBe(false)
    expect(
      ShowValidateRequestSchema.safeParse({
        type: 'ospf-neighbor',
        difficulty: 4,
        seed: 's1',
        chosen: 'a',
        durationMs: -10,
      }).success,
    ).toBe(false)
  })
})
