import { optionIdAt, type GenerateContext, type QuestionGenerator } from '@ccna/shared'

interface ServiceEntry {
  readonly service: string
  readonly port: number
  readonly transport: 'TCP' | 'UDP'
  readonly note: string
}

const SERVICES: readonly ServiceEntry[] = [
  {
    service: 'SSH',
    port: 22,
    transport: 'TCP',
    note: 'remote CLI over an encrypted channel',
  },
  { service: 'Telnet', port: 23, transport: 'TCP', note: 'remote CLI in clear text' },
  { service: 'SMTP', port: 25, transport: 'TCP', note: 'mail transfer between servers' },
  { service: 'HTTP', port: 80, transport: 'TCP', note: 'unencrypted web traffic' },
  { service: 'HTTPS', port: 443, transport: 'TCP', note: 'encrypted web traffic' },
  { service: 'DNS', port: 53, transport: 'UDP', note: 'name resolution, usually' },
  {
    service: 'DHCP server',
    port: 67,
    transport: 'UDP',
    note: 'the server port that sends DHCP Offer and ACK messages',
  },
  {
    service: 'DHCP client',
    port: 68,
    transport: 'UDP',
    note: 'the client port that sends DHCP Discover and Request messages',
  },
  {
    service: 'TFTP',
    port: 69,
    transport: 'UDP',
    note: 'lockstep transfers such as IOS images',
  },
  { service: 'NTP', port: 123, transport: 'UDP', note: 'time synchronisation' },
  { service: 'SNMP', port: 161, transport: 'UDP', note: 'management polling' },
  {
    service: 'SNMP trap',
    port: 162,
    transport: 'UDP',
    note: 'asynchronous notifications',
  },
  {
    service: 'SMB',
    port: 445,
    transport: 'TCP',
    note: 'Windows file and printer sharing',
  },
  { service: 'POP3', port: 110, transport: 'TCP', note: 'mail retrieval' },
  { service: 'NFS', port: 2049, transport: 'TCP', note: 'Unix file sharing' },
  { service: 'RDP', port: 3389, transport: 'TCP', note: 'Windows remote desktop' },
]

interface ServiceGroup {
  readonly label: string
  readonly transport: 'TCP' | 'UDP'
  readonly services: readonly string[]
}

const SERVICE_GROUPS: readonly ServiceGroup[] = [
  {
    label: 'web and mail',
    transport: 'TCP',
    services: ['HTTP', 'HTTPS', 'SMTP', 'POP3'],
  },
  { label: 'remote command line', transport: 'TCP', services: ['SSH', 'Telnet'] },
  { label: 'file sharing', transport: 'TCP', services: ['SMB', 'NFS'] },
  {
    label: 'name resolution, time and management',
    transport: 'UDP',
    services: ['DNS', 'NTP', 'SNMP', 'SNMP trap'],
  },
  {
    label: 'address assignment and image transfer',
    transport: 'UDP',
    services: ['DHCP server', 'DHCP client', 'TFTP'],
  },
]

export const protocolPortGenerator: QuestionGenerator = {
  id: 'gen-protocol-port',
  type: 'single',
  minDifficulty: 1,
  maxDifficulty: 3,
  generate(ctx: GenerateContext) {
    const entry = ctx.rng.pick(SERVICES)
    const distractors = ctx.rng.sample(
      SERVICES.filter((s) => s.service !== entry.service),
      3,
    )
    const options = ctx.rng.shuffle([entry, ...distractors])
    const correctIndex = options.findIndex((s) => s.service === entry.service)

    return {
      generatorId: 'gen-protocol-port',
      topicId: ctx.topicId,
      type: 'single',
      stem: `Which transport protocol and port number belong to ${entry.service}?`,
      options: options.map((s, index) => ({
        id: optionIdAt(index),
        text: `${s.transport} port ${s.port}`,
      })),
      correct: [optionIdAt(correctIndex)],
      explanation: `${entry.service} uses ${entry.transport} port ${entry.port}, which is ${entry.note}.`,
      difficulty: ctx.difficulty,
      tags: ['protocols', 'ports'],
    }
  },
}

export const protocolTransportGenerator: QuestionGenerator = {
  id: 'gen-protocol-transport',
  type: 'multi',
  minDifficulty: 2,
  maxDifficulty: 4,
  generate(ctx: GenerateContext) {
    const group = ctx.rng.pick(SERVICE_GROUPS)
    const inside = SERVICES.filter((s) => group.services.includes(s.service))
    const outside = SERVICES.filter(
      (s) => !group.services.includes(s.service) && s.transport !== group.transport,
    )

    if (inside.length < 2 || outside.length < 3) {
      throw new Error(`service group ${group.label} cannot build a question`)
    }

    const chosenCorrect = ctx.rng.sample(inside, 2)
    const chosenWrong = ctx.rng.sample(outside, 3)
    const options = ctx.rng.shuffle([...chosenCorrect, ...chosenWrong])
    const correctIds = chosenCorrect.map((s) => options.indexOf(s)).map(optionIdAt)

    return {
      generatorId: 'gen-protocol-transport',
      topicId: ctx.topicId,
      type: 'multi',
      stem: `Which of the following ${group.label} services run over ${group.transport}? Select all that apply.`,
      options: options.map((s, index) => ({ id: optionIdAt(index), text: s.service })),
      correct: correctIds,
      explanation: `The ${group.label} services ${chosenCorrect
        .map((s) => `${s.service} (port ${s.port})`)
        .join(' and ')} run over ${group.transport}. ${
        group.transport === 'TCP'
          ? 'TCP is connection oriented, so these all establish a session before exchanging data.'
          : 'UDP is connectionless, so these do not perform a handshake.'
      }`,
      difficulty: ctx.difficulty,
      tags: ['protocols', 'tcp', 'udp'],
    }
  },
}
