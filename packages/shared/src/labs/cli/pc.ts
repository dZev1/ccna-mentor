import { recomputeTopology, simulatePacket } from '../engine.ts'
import { isValidIpv4, isValidIpv6, normalizeIpv6 } from '../ios-names.ts'
import type { CliResult, DeviceState, NetworkState } from '../types.ts'
import { getPrompt } from './shared.ts'

export function executePcCommand(
  network: NetworkState,
  device: DeviceState,
  trimmed: string,
): CliResult {
  const tokens = trimmed.split(/\s+/)
  const cmd = tokens[0]!.toLowerCase()

  if (cmd === 'clear' || cmd === 'cls') {
    return { output: [], prompt: getPrompt(device), clear: true }
  }
  if (cmd === 'help' || cmd === '?') {
    return {
      output: [
        'Available PC commands:',
        '  ipconfig            Display IP address, subnet mask, and default gateway',
        '  ipconfig /renew     Request an IP address via DHCP',
        '  ping <ip>           Send ICMP echo requests to a destination',
        '  tracert <ip>        Trace hops to a destination',
        '  arp -a              Display basic ARP table',
        '  clear               Clear the screen',
      ],
      prompt: getPrompt(device),
    }
  }
  if (cmd === 'ipconfig') {
    const derived = recomputeTopology(network)
    const lease = derived.dhcpLeases[device.id]
    if (tokens[1]?.toLowerCase() === '/renew') {
      if (device.pc) device.pc.mode = 'dhcp'
      const refreshed = recomputeTopology(network).dhcpLeases[device.id]
      if (!refreshed?.ok) {
        return {
          output: [
            'DHCP request failed (DORA timeout).',
            `Autoconfiguration IPv4 Address : ${refreshed?.ip ?? '169.254.10.20'}`,
            `Subnet Mask                    : ${refreshed?.mask ?? '255.255.0.0'}`,
            ...(refreshed?.reason
              ? [`Diagnostics                    : ${refreshed.reason}`]
              : []),
          ],
          prompt: getPrompt(device),
        }
      }
      return {
        output: [
          `DHCP lease obtained from pool "${refreshed.poolName ?? 'LAN'}":`,
          `IPv4 Address    : ${refreshed.ip}`,
          `Subnet Mask     : ${refreshed.mask}`,
          `Default Gateway : ${refreshed.gateway ?? '(none)'}`,
          ...(refreshed.dns ? [`DNS Server      : ${refreshed.dns}`] : []),
        ],
        prompt: getPrompt(device),
      }
    }
    return {
      output: [
        `Ethernet adapter ${device.hostname}:`,
        `   Physical Address. . . . : ${device.pc?.mac ?? '00:50:79:66:68:01'}`,
        `   DHCP Enabled. . . . . . : ${device.pc?.mode === 'dhcp' ? 'Yes' : 'No'}`,
        `   IPv4 Address. . . . . . : ${lease?.ip ?? '0.0.0.0'}${lease?.ok ? '' : ' (APIPA / no lease)'}`,
        `   Subnet Mask . . . . . . : ${lease?.mask ?? '0.0.0.0'}`,
        `   Default Gateway . . . . : ${lease?.gateway ?? '(none)'}`,
        ...(device.pc?.ipv6
          ? [
              `   IPv6 Address. . . . . . : ${normalizeIpv6(device.pc.ipv6)}/${device.pc.ipv6Prefix ?? 64}`,
              `   IPv6 Default Gateway. . : ${device.pc.ipv6Gateway ? normalizeIpv6(device.pc.ipv6Gateway) : '(none)'}`,
            ]
          : []),
        ...(lease?.dns ? [`   DNS Servers . . . . . . : ${lease.dns}`] : []),
        ...(lease?.reason && !device.pc?.ipv6 ? [`   [!] ${lease.reason}`] : []),
      ],
      prompt: getPrompt(device),
    }
  }
  if (cmd === 'ping') {
    const target = tokens[1]
    if (!target || (!isValidIpv4(target) && !isValidIpv6(target))) {
      return { output: ['Usage: ping <ip-address>'], prompt: getPrompt(device) }
    }
    const res = simulatePacket(network, device.id, target)
    if (res.reachable) {
      return {
        output: [
          `Pinging ${target} with 32 bytes of data:`,
          `Reply from ${target}: bytes=32 time=2ms TTL=126`,
          `Reply from ${target}: bytes=32 time=1ms TTL=126`,
          `Reply from ${target}: bytes=32 time=1ms TTL=126`,
          `Reply from ${target}: bytes=32 time=1ms TTL=126`,
          '',
          `Ping statistics for ${target}: Sent = 4, Received = 4, Lost = 0 (0% loss)`,
        ],
        prompt: getPrompt(device),
      }
    }
    return {
      output: [
        `Pinging ${target} with 32 bytes of data:`,
        'Request timed out.',
        'Request timed out.',
        'Request timed out.',
        'Request timed out.',
        ...(res.reason ? [`  [Reason: ${res.reason}]`] : []),
        '',
        `Ping statistics for ${target}: Sent = 4, Received = 0, Lost = 4 (100% loss)`,
      ],
      prompt: getPrompt(device),
    }
  }
  if (cmd === 'tracert' || cmd === 'traceroute') {
    const target = tokens[1]
    if (!target || (!isValidIpv4(target) && !isValidIpv6(target))) {
      return { output: ['Usage: tracert <ip-address>'], prompt: getPrompt(device) }
    }
    const res = simulatePacket(network, device.id, target)
    const out = [`Tracing route to ${target} over a maximum of 16 hops:`]
    res.hops.forEach((hop, i) => {
      out.push(`  ${i + 1}    2 ms    1 ms    1 ms  ${hop}`)
    })
    if (!res.reachable) {
      out.push(`  ${res.hops.length + 1}     *        *        *     Request timed out.`)
      if (res.reason) out.push(`  [Reason: ${res.reason}]`)
    } else {
      out.push('Trace complete.')
    }
    return { output: out, prompt: getPrompt(device) }
  }
  if (cmd === 'arp') {
    const derived = recomputeTopology(network)
    const lease = derived.dhcpLeases[device.id]
    return {
      output: [
        'Internet Address      Physical Address      Type',
        ...(lease?.gateway
          ? [`${lease.gateway.padEnd(21)} 000c.2900.0001        dynamic`]
          : ['(no ARP entries)']),
      ],
      prompt: getPrompt(device),
    }
  }
  return {
    output: [`'${tokens[0]}' is not recognized. Type 'help' for commands.`],
    prompt: getPrompt(device),
  }
}
