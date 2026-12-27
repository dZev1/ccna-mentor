import type { DeviceState } from '../types.ts'

export const WELL_KNOWN_PORTS: Record<string, number> = {
  ftp: 21,
  ssh: 22,
  telnet: 23,
  smtp: 25,
  domain: 53,
  dns: 53,
  www: 80,
  http: 80,
  pop3: 110,
  ntp: 123,
  snmp: 161,
  https: 443,
}

export function getPrompt(device: DeviceState): string {
  if (device.role === 'pc') return `${device.hostname}> `
  switch (device.cliMode) {
    case 'user-exec':
      return `${device.hostname}>`
    case 'priv-exec':
      return `${device.hostname}#`
    case 'global-config':
      return `${device.hostname}(config)#`
    case 'if-config':
      return `${device.hostname}(config-if)#`
    case 'subif-config':
      return `${device.hostname}(config-subif)#`
    case 'router-ospf':
      return `${device.hostname}(config-router)#`
    case 'router-ospfv3':
      return `${device.hostname}(config-rtr)#`
    case 'vlan-config':
      return `${device.hostname}(config-vlan)#`
    case 'line-config':
      return `${device.hostname}(config-line)#`
    case 'std-nacl':
      return `${device.hostname}(config-std-nacl)#`
    case 'ext-nacl':
      return `${device.hostname}(config-ext-nacl)#`
    case 'dhcp-config':
      return `${device.hostname}(dhcp-config)#`
  }
}

export function matchKeyword(
  token: string,
  candidates: readonly string[],
):
  | { kind: 'ok'; value: string }
  | { kind: 'ambiguous'; matches: string[] }
  | { kind: 'none' } {
  const low = token.toLowerCase()
  const exact = candidates.find((c) => c.toLowerCase() === low)
  if (exact !== undefined) return { kind: 'ok', value: exact }
  const matches = candidates.filter((c) => c.toLowerCase().startsWith(low))
  if (matches.length === 1) return { kind: 'ok', value: matches[0]! }
  if (matches.length > 1) return { kind: 'ambiguous', matches }
  return { kind: 'none' }
}

export function invalidAt(raw: string, tokenIndex: number): string[] {
  const parts = raw.trim().split(/\s+/)
  let offset = 0
  for (let i = 0; i < Math.min(tokenIndex, parts.length); i += 1) {
    offset += parts[i]!.length + 1
  }
  return [`${' '.repeat(offset)}^`, "% Invalid input detected at '^' marker."]
}

export function splitPipe(raw: string): {
  cmd: string
  pipe: { op: string; arg: string } | null
} {
  const idx = raw.indexOf('|')
  if (idx === -1) return { cmd: raw.trim(), pipe: null }
  const cmd = raw.slice(0, idx).trim()
  const rest = raw
    .slice(idx + 1)
    .trim()
    .split(/\s+/)
  const opToken = rest[0] ?? ''
  const arg = rest.slice(1).join(' ')
  return { cmd, pipe: { op: opToken, arg } }
}

export function applyPipe(
  lines: string[],
  pipe: { op: string; arg: string } | null,
): string[] {
  if (!pipe || !pipe.op) return lines
  const m = matchKeyword(pipe.op, ['include', 'exclude', 'begin', 'section'])
  if (m.kind !== 'ok')
    return ['% Invalid output modifier (use include, exclude, begin, section)']
  const needle = pipe.arg.toLowerCase()
  if (!needle) return ['% Incomplete command.']

  if (m.value === 'include') {
    return lines.filter((l) => l.toLowerCase().includes(needle))
  }
  if (m.value === 'exclude') {
    return lines.filter((l) => !l.toLowerCase().includes(needle))
  }
  if (m.value === 'begin') {
    const start = lines.findIndex((l) => l.toLowerCase().includes(needle))
    return start === -1 ? [] : lines.slice(start)
  }
  // section
  const out: string[] = []
  let inSection = false
  for (const line of lines) {
    const isTopLevel = line.length > 0 && !line.startsWith(' ') && line !== '!'
    if (isTopLevel) {
      inSection = line.toLowerCase().includes(needle)
    }
    if (inSection) out.push(line)
  }
  return out
}
