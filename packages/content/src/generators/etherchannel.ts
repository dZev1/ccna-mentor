import { createStaticCaseGenerator } from './static-case.ts'

export const etherchannelProtocolGenerator = createStaticCaseGenerator({
  id: 'gen-etherchannel-protocol',
  minDifficulty: 2,
  maxDifficulty: 3,
  tags: ['etherchannel', 'lacp', 'pagp', 'd2'],
  cases: (ctx) => {
    const ports = ctx.rng.pick([2, 4, 8])
    return [
      {
        stem: 'Two switches are bundled with the Cisco protocol PAgP. Which channel-group mode do the physical ports use?',
        correct: 'channel-group 1 mode desirable',
        wrong: [
          'channel-group 1 mode active',
          'channel-group 1 mode passive',
          'channel-group 1 mode on',
        ],
        explanation:
          'PAgP is the Cisco protocol, and the modes that speak it are desirable and auto. Active and passive belong to LACP, while mode on does not negotiate.',
      },
      {
        stem: 'Two switches are bundled with IEEE 802.3ad. Which channel-group mode do the physical ports use?',
        correct: 'channel-group 1 mode active',
        wrong: [
          'channel-group 1 mode desirable',
          'channel-group 1 mode auto',
          'channel-group 1 mode on',
        ],
        explanation:
          'LACP is the IEEE standard (802.3ad) and uses active and passive modes. Desirable and auto belong to Cisco PAgP.',
      },
      {
        stem: 'One switch is configured with channel-group mode on, while the far switch has no EtherChannel configured at all. What is the result?',
        correct:
          'The ports stay up and a Layer 2 loop forms, because nothing negotiated the bundle',
        wrong: [
          'EtherChannel forms anyway with a single physical link',
          'The ports stay down until the far switch is configured',
          'LACP detects the mismatch and shuts both ends',
        ],
        explanation:
          'Mode on does not negotiate: if the far side is not part of the same bundle, traffic is forwarded in parallel over all ports, which is exactly the Layer 2 loop STP would have blocked.',
      },
      {
        stem: 'An EtherChannel is built with LACP. What is the maximum number of physical ports that can be configured in the bundle (active plus standby)?',
        correct: '16 ports (up to 8 active and 8 standby)',
        wrong: ['8 ports total', '32 ports', '4 ports'],
        explanation:
          'LACP allows up to 16 ports per bundle (maximum 8 active at once, with up to 8 in standby); PAgP allows up to 8 active ports.',
      },
      {
        stem: 'A switch has four physical links between the same two switches and they are combined with PAgP. What is the maximum number of links PAgP supports in one bundle?',
        correct: '8 ports',
        wrong: ['16 ports', '4 ports', '32 ports'],
        explanation:
          'PAgP (Cisco) caps a bundle at 8 ports, while LACP (IEEE 802.3ad) goes up to 16.',
      },
      {
        stem: `${ports} physical interfaces are already configured in bundle 1. Which command is applied to each physical interface to make them join that bundle?`,
        correct: 'channel-group 1 mode active, followed by no shutdown',
        wrong: [
          'interface port-channel 1, followed by no shutdown',
          'switchport mode trunk on each physical interface only',
          'channel-protocol lacp on the physical interface',
        ],
        explanation:
          'The bundle is configured on the physical ports, which then inherit the port-channel configuration. The logical Port-channel interface comes into up once at least one member is up.',
      },
      {
        stem: 'A switch runs RSTP with an EtherChannel of four links between two switches. What does the spanning tree algorithm see on that segment?',
        correct: 'A single logical port, so the bundle is never blocked link by link',
        wrong: [
          'Four separate ports, so three of them are blocked',
          'Two ports, one for each direction of traffic',
          'No port at all, because STP ignores port channels',
        ],
        explanation:
          'STP treats the Port-channel as one logical interface, which is one of the main reasons to bundle links.',
      },
      {
        stem: 'Which statement about LACP is correct?',
        correct:
          'It exchanges LACPDUs periodically so the bundle stays in sync on both ends',
        wrong: [
          'It is a Cisco proprietary protocol and only runs between Cisco gear',
          'It only sends frames during the initial negotiation and never again',
          'It blocks the extra ports itself, the way STP does',
        ],
        explanation:
          'LACP keeps sending its LACPDUs so a link that fails is detected and removed from the bundle without human intervention.',
      },
    ]
  },
})

export const etherchannelHashGenerator = createStaticCaseGenerator({
  id: 'gen-etherchannel-hash',
  minDifficulty: 3,
  maxDifficulty: 4,
  tags: ['etherchannel', 'load-balancing', 'd2'],
  cases: (ctx) => {
    const links = ctx.rng.pick([2, 4, 8])
    const speed = ctx.rng.pick([1, 10, 40])
    return [
      {
        stem: 'How does a classic Cisco Catalyst switch choose which physical member link of an EtherChannel carries a frame by default, and how can an administrator change it?',
        correct:
          'It hashes the source MAC address (src-mac) by default, configurable globally with port-channel load-balance',
        wrong: [
          'It always hashes destination IP first, then L4 ports, using the last 7 bits',
          'It sends frames round-robin across every active member link per packet',
          'It hashes the Ethernet frame length and VLAN ID on every switchport',
        ],
        explanation:
          'Classic Catalyst switches default to src-mac (other platforms default to src-dst-ip or src-dst-mac), configurable globally with port-channel load-balance <method>. The switch computes an XOR hash over the selected address or port bits into a port-channel bucket.',
      },
      {
        stem: 'An EtherChannel has four links, but every flow in the lab shares the same destination IP and the same destination port. Why is only one link being used?',
        correct:
          'The hash inputs are identical for every flow, so they all hash to the same member link',
        wrong: [
          'The bundle is misconfigured and only the first link was enabled',
          'The switch needs load-balance src-dst-ip to consider MAC addresses',
          'Only the first member of a bundle can ever carry traffic',
        ],
        explanation:
          'Load balancing is per flow, not per packet. If the hash inputs never change, every packet lands on the same member, and the fix is to diversify the source IPs and ports.',
      },
      {
        stem: `A switch bundles ${links} GigabitEthernet links with LACP between two switches. What aggregate throughput can the logical link carry?`,
        correct: `${links} Gbps in total, shared across the member links`,
        wrong: [
          `1 Gbps, the same as a single link`,
          `${links * 2} Gbps, double the sum of the members`,
          `${links * 8} Gbps, counting both directions of every link`,
        ],
        explanation:
          'The members act as one logical link, so the aggregate is the sum of the member speeds, not a multiple of it.',
      },
      {
        stem: 'Traffic on an EtherChannel is distributed over the members, but utilization looks uneven between links. Which traffic mix produces the most even distribution?',
        correct: 'Many flows with different destination and source IPs and ports',
        wrong: [
          'One large file transfer between two fixed endpoints',
          'A stream of pings between the same two hosts',
          'Broadcast and multicast traffic only',
        ],
        explanation:
          'Distribution depends on hash variety, so diverse endpoints and ports spread the load, while a single flow always stays on one link.',
      },
      {
        stem: 'Which load balancing method spreads traffic when all flows come from a single source server and only differ in the destination IP address?',
        correct: 'dst-ip',
        wrong: ['src-ip', 'src-mac', 'dst-mac'],
        explanation:
          'When the source is a single host, hashing on src-ip or src-mac puts every flow on the same link; dst-ip spreads traffic across member links by destination IP.',
      },
      {
        stem: `An EtherChannel of ${links} links carries traffic at ${speed} Gbps aggregate. Which statement about a single flow is correct?`,
        correct: `A single flow stays on one link, so it cannot exceed the speed of one member`,
        wrong: [
          'A single flow is split across all the members of the bundle',
          'A single flow can use the full aggregate bandwidth if it is large enough',
          'A single flow always uses the least loaded member',
        ],
        explanation:
          'The hash is computed once per flow, so the bandwidth of one flow is capped by one physical link no matter how wide the bundle is.',
      },
    ]
  },
})

export const macLearningGenerator = createStaticCaseGenerator({
  id: 'gen-switch-mac-learning',
  minDifficulty: 2,
  maxDifficulty: 3,
  tags: ['mac-address-table', 'switching', 'flooding', 'd2'],
  cases: (ctx) => {
    const vlan = ctx.rng.int(10, 99)
    return [
      {
        stem: `A switch receives a frame on GigabitEthernet0/1 from a source MAC that is not in its MAC address table. What does the switch do?`,
        correct:
          'Learns the source MAC on GigabitEthernet0/1 and floods the frame to the other ports of the VLAN',
        wrong: [
          'Drops the frame because the source MAC is unknown',
          'Learns the source MAC and floods the frame out of every port of every VLAN',
          'Learns the source MAC only, and unicasts the frame back out GigabitEthernet0/1',
        ],
        explanation:
          'A source MAC is always learned from the incoming port, and an unknown destination is flooded inside the same VLAN, never back out the ingress port.',
      },
      {
        stem: `A host in VLAN ${vlan} sends a frame to an IP whose MAC address is not in the MAC address table of the switch. Where does that frame go?`,
        correct: `Out every port of VLAN ${vlan} except the port it arrived on`,
        wrong: [
          `Out every port of VLAN ${vlan} including the port it arrived on`,
          'Out the trunk ports only',
          'Only to the default gateway port',
        ],
        explanation:
          'Unknown unicast is flooded within the same VLAN. The ingress port is excluded to avoid a loop, and other VLANs never see the frame.',
      },
      {
        stem: 'A switch has learned MAC 00:11:22:33:44:55 on port GigabitEthernet0/5. The same MAC is then seen on GigabitEthernet0/7. What happens to the table entry?',
        correct: 'It moves to GigabitEthernet0/7, replacing the previous entry',
        wrong: [
          'The switch keeps both entries so traffic can be sent on either port',
          'The switch drops the entry and floods until the MAC reappears',
          'The switch ignores the new frame and marks the entry as stale',
        ],
        explanation:
          'A MAC address lives in one place, so a switch relearns it on the new port, which is exactly what happens when a device moves between ports.',
      },
      {
        stem: 'What is the default aging time for dynamic MAC address table entries on a Cisco switch?',
        correct: '300 seconds',
        wrong: ['30 seconds', '1800 seconds', '3600 seconds'],
        explanation:
          'Dynamic entries are kept for 300 seconds by default (configured with mac address-table aging-time) and refreshed every time the switch sees the source MAC.',
      },
      {
        stem: 'Which frames does a switch always flood, regardless of what is in the MAC address table?',
        correct: 'Broadcast, multicast and unknown unicast frames, within the VLAN',
        wrong: [
          'Only broadcast frames, since multicast is always tracked per port',
          'Only unknown unicast frames, since broadcast is tracked per VLAN',
          'Nothing, because flood entries are created in the MAC table',
        ],
        explanation:
          'There is no table entry for those destinations, so they are flooded inside the VLAN. Known unicast goes to exactly one port.',
      },
      {
        stem: 'A switch has a static MAC entry for a server pointing to GigabitEthernet0/2. What does that entry guarantee?',
        correct: 'Frames for that MAC are never learned or moved to another port',
        wrong: [
          'The switch still relearns the MAC on whichever port it appears',
          'The switch floods every frame for that MAC inside the VLAN',
          'The entry expires after 300 seconds like a dynamic one',
        ],
        explanation:
          'Static entries do not age out and are not relearned, which is why they are used for servers whose port must stay known.',
      },
    ]
  },
})
