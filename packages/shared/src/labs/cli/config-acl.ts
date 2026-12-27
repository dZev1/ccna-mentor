import { isValidIpv4, isValidWildcard } from '../ios-names.ts'
import { ownGet } from '../own.ts'
import type { AclEntry, DeviceState } from '../types.ts'
import { invalidAt, matchKeyword, WELL_KNOWN_PORTS } from './shared.ts'

export function runNamedAclConfig(
  device: DeviceState,
  tokens: string[],
  raw: string,
): string[] {
  const acl = device.cliContext ? ownGet(device.acls, device.cliContext) : undefined
  if (!acl) {
    device.cliMode = 'global-config'
    return []
  }
  const negated = tokens[0]!.toLowerCase() === 'no'
  const args = negated ? tokens.slice(1) : tokens
  const offset = negated ? 1 : 0
  if (args.length === 0) return ['% Incomplete command.']

  // Allow `no 10` (sequence deletion: 10 = index 0, 20 = index 1...)
  if (negated && /^\d+$/.test(args[0]!)) {
    const seq = Number(args[0])
    const idx = Math.floor(seq / 10) - 1
    if (idx >= 0 && idx < acl.entries.length) {
      acl.entries.splice(idx, 1)
      return []
    }
    return ['% Sequence number not found']
  }

  const entry =
    acl.kind === 'standard' ? parseStandardAclEntry(args) : parseExtendedAclEntry(args)
  if (!entry) return invalidAt(raw, offset)

  if (negated) {
    acl.entries = acl.entries.filter(
      (e) =>
        !(
          e.action === entry.action &&
          e.protocol === entry.protocol &&
          e.src === entry.src &&
          e.srcWildcard === entry.srcWildcard &&
          e.dst === entry.dst &&
          e.dstWildcard === entry.dstWildcard &&
          e.dstPort === entry.dstPort
        ),
    )
    return []
  }
  acl.entries.push(entry)
  return []
}

function parseAclAddress(
  tokens: string[],
  start: number,
): { addr: string; wc: string; next: number } | null {
  const tok = tokens[start]
  if (!tok) return null
  if (tok.toLowerCase() === 'any') {
    return { addr: '0.0.0.0', wc: '255.255.255.255', next: start + 1 }
  }
  if (tok.toLowerCase() === 'host') {
    const ip = tokens[start + 1]
    if (!ip || !isValidIpv4(ip)) return null
    return { addr: ip, wc: '0.0.0.0', next: start + 2 }
  }
  if (isValidIpv4(tok)) {
    const next = tokens[start + 1]
    if (next && isValidWildcard(next)) {
      return { addr: tok, wc: next, next: start + 2 }
    }
    return { addr: tok, wc: '0.0.0.0', next: start + 1 }
  }
  return null
}

export function parseStandardAclEntry(args: string[]): AclEntry | null {
  if (args.length < 2) return null
  const act = matchKeyword(args[0]!, ['permit', 'deny'])
  if (act.kind !== 'ok') return null
  const src = parseAclAddress(args, 1)
  if (!src || src.next !== args.length) return null
  return {
    action: act.value as 'permit' | 'deny',
    protocol: 'ip',
    src: src.addr,
    srcWildcard: src.wc,
    hits: 0,
  }
}

function parseExtendedAclEntry(args: string[]): AclEntry | null {
  if (args.length < 4) return null
  const act = matchKeyword(args[0]!, ['permit', 'deny'])
  if (act.kind !== 'ok') return null
  const proto = matchKeyword(args[1]!, ['ip', 'tcp', 'udp', 'icmp'])
  if (proto.kind !== 'ok') return null
  const src = parseAclAddress(args, 2)
  if (!src) return null
  const dst = parseAclAddress(args, src.next)
  if (!dst) return null

  let dstPort: number | undefined
  if (dst.next !== args.length) {
    if (args[dst.next]?.toLowerCase() !== 'eq' || args.length !== dst.next + 2) {
      return null
    }
    const rawPort = args[dst.next + 1]?.toLowerCase()
    if (!rawPort) return null
    const portNum = ownGet(WELL_KNOWN_PORTS, rawPort) ?? Number(rawPort)
    if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) return null
    dstPort = portNum
  }

  return {
    action: act.value as 'permit' | 'deny',
    protocol: proto.value as 'ip' | 'tcp' | 'udp' | 'icmp',
    src: src.addr,
    srcWildcard: src.wc,
    dst: dst.addr,
    dstWildcard: dst.wc,
    dstPort,
    hits: 0,
  }
}
