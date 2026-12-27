import { simulatePacket } from '../engine.ts'
import { isValidIpv4, isValidIpv6 } from '../ios-names.ts'
import { ownGet } from '../own.ts'
import { renderRunningConfig } from '../render.ts'
import type { CliMode, CliResult, DeviceState, NetworkState } from '../types.ts'
import { runNamedAclConfig } from './config-acl.ts'
import {
  runDhcpPoolConfig,
  runGlobalConfig,
  runLineConfig,
  runVlanConfig,
} from './config-global.ts'
import { runInterfaceConfig } from './config-interface.ts'
import { runRouterOspfConfig, runRouterOspfv3Config } from './config-routing.ts'
import { executePcCommand } from './pc.ts'
import { applyPipe, getPrompt, invalidAt, matchKeyword, splitPipe } from './shared.ts'
import { runShowCommand } from './show.ts'
import { autocompleteCommand, renderHelp } from './trees.ts'

export { autocompleteCommand }
export { getPrompt }

export function executeCommand(
  network: NetworkState,
  deviceId: string,
  rawInput: string,
): CliResult {
  const device = ownGet(network.devices, deviceId)
  if (!device) {
    return { output: ['% Device not found'], prompt: '> ' }
  }

  const trimmed = rawInput.trim()
  if (trimmed.length === 0) {
    return { output: [], prompt: getPrompt(device) }
  }

  if (device.role === 'pc') {
    return executePcCommand(network, device, trimmed)
  }

  // Handle Ctrl-Z / end shortcut
  if (trimmed === '\x1a') {
    if (device.cliMode !== 'user-exec') {
      device.cliMode = 'priv-exec'
      device.cliContext = undefined
    }
    return { output: [], prompt: getPrompt(device) }
  }

  // Context-sensitive `?` help (preserve trailing space before `?`!)
  if (trimmed.endsWith('?')) {
    const beforeQuestion = trimmed.slice(0, -1)
    return { output: renderHelp(device, beforeQuestion), prompt: getPrompt(device) }
  }

  const { cmd, pipe } = splitPipe(trimmed)
  if (!cmd) return { output: [], prompt: getPrompt(device) }

  const tokens = cmd.split(/\s+/)
  const output = runIosTokens(network, device, tokens, cmd)
  if (output === '__CLEAR__') {
    return { output: [], prompt: getPrompt(device), clear: true }
  }
  return { output: applyPipe(output, pipe), prompt: getPrompt(device) }
}

function runIosTokens(
  network: NetworkState,
  device: DeviceState,
  tokens: string[],
  raw: string,
): string[] | '__CLEAR__' {
  const first = tokens[0]!

  // `do <exec-cmd>` works from any config mode
  if (device.cliMode !== 'user-exec' && device.cliMode !== 'priv-exec') {
    if (first.toLowerCase() === 'do') {
      if (tokens.length < 2) return ['% Incomplete command.']
      return runExecCommand(network, device, tokens.slice(1), raw.slice(3).trim(), true)
    }
  }

  if (device.cliMode === 'user-exec' || device.cliMode === 'priv-exec') {
    return runExecCommand(network, device, tokens, raw, device.cliMode === 'priv-exec')
  }

  // Common config navigation
  if (first.toLowerCase() === 'end') {
    device.cliMode = 'priv-exec'
    device.cliContext = undefined
    return []
  }
  if (
    first.toLowerCase() === 'exit' ||
    first.toLowerCase() === 'exi' ||
    first.toLowerCase() === 'ex'
  ) {
    if (device.cliMode === 'global-config') {
      device.cliMode = 'priv-exec'
      device.cliContext = undefined
    } else {
      device.cliMode = 'global-config'
      device.cliContext = undefined
    }
    return []
  }

  // Real Cisco IOS allows jumping directly from one config submode to another
  // (e.g. `interface g0/1`, `router ospf 1`, `vlan 20`, `line vty 0 4`) without
  // typing `exit` first.
  if (
    device.cliMode !== 'global-config' &&
    isDirectSubmodeSwitch(device.cliMode, tokens)
  ) {
    device.cliMode = 'global-config'
    device.cliContext = undefined
    return runGlobalConfig(device, tokens, raw)
  }

  switch (device.cliMode) {
    case 'global-config':
      return runGlobalConfig(device, tokens, raw)
    case 'if-config':
    case 'subif-config':
      return runInterfaceConfig(device, tokens, raw)
    case 'router-ospf':
      return runRouterOspfConfig(device, tokens, raw)
    case 'router-ospfv3':
      return runRouterOspfv3Config(device, tokens, raw)
    case 'vlan-config':
      return runVlanConfig(device, tokens, raw)
    case 'line-config':
      return runLineConfig(device, tokens, raw)
    case 'std-nacl':
    case 'ext-nacl':
      return runNamedAclConfig(device, tokens, raw)
    case 'dhcp-config':
      return runDhcpPoolConfig(device, tokens, raw)
  }
}

function isDirectSubmodeSwitch(mode: CliMode, tokens: string[]): boolean {
  const first = tokens[0]?.toLowerCase()
  if (!first || first === 'no') return false
  if ('interface'.startsWith(first) && first.length >= 2) return true
  if ('vlan'.startsWith(first) && first.length >= 2) return true
  if ('line'.startsWith(first) && first.length >= 2) return true
  if ('router'.startsWith(first) && first.length >= 2) {
    if (mode !== 'router-ospf') return true
    const second = tokens[1]?.toLowerCase()
    return second !== undefined && 'ospf'.startsWith(second)
  }
  if (first === 'ip') {
    const second = tokens[1]?.toLowerCase()
    if (second && (second.startsWith('access-l') || second.startsWith('dhcp'))) {
      return true
    }
  }
  if (first === 'ipv6') {
    const second = tokens[1]?.toLowerCase()
    if (second && 'router'.startsWith(second) && second.length >= 2) {
      return true
    }
  }
  return false
}

function runExecCommand(
  network: NetworkState,
  device: DeviceState,
  tokens: string[],
  raw: string,
  isPrivileged: boolean,
): string[] | '__CLEAR__' {
  const candidates = isPrivileged
    ? [
        'enable',
        'configure',
        'show',
        'copy',
        'write',
        'ping',
        'traceroute',
        'disable',
        'exit',
        'clear',
      ]
    : ['enable', 'show', 'ping', 'traceroute', 'exit', 'clear']

  const matched = matchKeyword(tokens[0]!, candidates)
  if (matched.kind === 'ambiguous') {
    return [`% Ambiguous command: "${raw}"`]
  }
  if (matched.kind === 'none') {
    return invalidAt(raw, 0)
  }

  switch (matched.value) {
    case 'clear':
      return '__CLEAR__'
    case 'enable':
      device.cliMode = 'priv-exec'
      return []
    case 'disable':
      device.cliMode = 'user-exec'
      return []
    case 'exit':
      if (device.cliMode === 'priv-exec') device.cliMode = 'user-exec'
      return []
    case 'configure': {
      if (tokens.length < 2) return ['% Incomplete command.']
      const t = matchKeyword(tokens[1]!, ['terminal'])
      if (t.kind !== 'ok') return invalidAt(raw, 1)
      device.cliMode = 'global-config'
      device.cliContext = undefined
      return ['Enter configuration commands, one per line.  End with CNTL/Z.']
    }
    case 'write': {
      const sub = tokens[1]
      if (sub && matchKeyword(sub, ['memory']).kind !== 'ok') {
        return invalidAt(raw, 1)
      }
      device.savedConfig = renderRunningConfig(device).join('\n')
      return ['Building configuration...', '[OK]']
    }
    case 'copy': {
      if (tokens.length < 3) return ['% Incomplete command.']
      const src = matchKeyword(tokens[1]!, ['running-config'])
      const dst = matchKeyword(tokens[2]!, ['startup-config'])
      if (src.kind !== 'ok') return invalidAt(raw, 1)
      if (dst.kind !== 'ok') return invalidAt(raw, 2)
      device.savedConfig = renderRunningConfig(device).join('\n')
      return [
        'Destination filename [startup-config]? ',
        'Building configuration...',
        '[OK]',
      ]
    }
    case 'ping': {
      const target = tokens[1]
      if (!target) return ['% Incomplete command.']
      if (!isValidIpv4(target) && !isValidIpv6(target)) return invalidAt(raw, 1)
      const res = simulatePacket(network, device.id, target)
      return res.reachable
        ? [
            `Type escape sequence to abort.`,
            `Sending 5, 100-byte ICMP Echos to ${target}, timeout is 2 seconds:`,
            '!!!!!',
            'Success rate is 100 percent (5/5), round-trip min/avg/max = 1/2/4 ms',
          ]
        : [
            `Type escape sequence to abort.`,
            `Sending 5, 100-byte ICMP Echos to ${target}, timeout is 2 seconds:`,
            '.....',
            ...(res.reason ? [`! ${res.reason}`] : []),
            'Success rate is 0 percent (0/5)',
          ]
    }
    case 'traceroute': {
      const target = tokens[1]
      if (!target) return ['% Incomplete command.']
      if (!isValidIpv4(target) && !isValidIpv6(target)) return invalidAt(raw, 1)
      const res = simulatePacket(network, device.id, target)
      const out = [`Type escape sequence to abort.`, `Tracing the route to ${target}`]
      res.hops.forEach((hop, idx) => out.push(`  ${idx + 1} ${hop} 2 msec 1 msec 1 msec`))
      if (!res.reachable) {
        out.push(`  ${res.hops.length + 1}  *  *  *`)
        if (res.reason) out.push(`! ${res.reason}`)
      }
      return out
    }
    case 'show':
      return runShowCommand(network, device, tokens.slice(1), raw, isPrivileged)
    default:
      return invalidAt(raw, 0)
  }
}

/**
 * Runs a sequence of CLI commands against a device and resets it back to
 * privileged/user EXEC cleanly. Throws if any command produces a CLI error so
 * lab definitions are self-verifying in tests.
 */
export function applyScript(
  network: NetworkState,
  deviceId: string,
  commands: readonly string[],
  options: { strict?: boolean; resetMode?: CliMode } = {},
): void {
  const strict = options.strict ?? true
  for (const line of commands) {
    const res = executeCommand(network, deviceId, line)
    if (strict && res.output.some((l) => l.startsWith('% '))) {
      throw new Error(
        `CLI script error on ${deviceId} running "${line}": ${res.output.join(' ')}`,
      )
    }
  }
  const dev = ownGet(network.devices, deviceId)
  if (dev && options.resetMode) {
    dev.cliMode = options.resetMode
    dev.cliContext = undefined
  }
}
