import type { NetSimLabSpec } from '../types.ts'

export const SANDBOX_LABS: readonly NetSimLabSpec[] = [
  // =========================================================================
  // OPEN SANDBOX (ungraded practice)
  // =========================================================================
  {
    id: 'sandbox-router-switch-pc',
    title: 'Open Sandbox: Router + Switch + PC',
    kind: 'sandbox',
    difficulty: 1,
    domains: ['1.0', '2.0'],
    topics: ['d1-ipv4-addressing', 'd2-vlans'],
    summary:
      'Clean R1 — SW1 — PC1 topology for freeform practice with IOS and show commands.',
    scenario:
      'Ungraded sandbox mode: click R1, SW1, or PC1 to practice any Cisco IOS commands (interfaces, VLANs, DHCP, ACLs, SSH, show running-config, etc.).',
    hints: ['Use ? to list available commands in each mode and Tab to autocomplete.'],
    devices: [
      {
        id: 'r1',
        role: 'router',
        hostname: 'R1',
        x: 200,
        y: 170,
        interfaces: ['Gi0/0', 'Gi0/1', 'Lo0'],
      },
      {
        id: 'sw1',
        role: 'switch',
        hostname: 'SW1',
        x: 490,
        y: 170,
        interfaces: ['Gi0/1', 'Fa0/1', 'Fa0/2'],
      },
      {
        id: 'pc1',
        role: 'pc',
        hostname: 'PC1',
        x: 780,
        y: 170,
        interfaces: ['eth0'],
        pc: {
          mode: 'static',
          ip: '192.168.10.10',
          mask: '255.255.255.0',
          gateway: '192.168.10.1',
        },
      },
    ],
    links: [
      {
        id: 'l1',
        a: { device: 'r1', iface: 'Gi0/0' },
        b: { device: 'sw1', iface: 'Gi0/1' },
      },
      {
        id: 'l2',
        a: { device: 'sw1', iface: 'Fa0/1' },
        b: { device: 'pc1', iface: 'eth0' },
      },
    ],
    solution: {},
    checks: [],
  },
  {
    id: 'sandbox-dual-router',
    title: 'Open Sandbox: Two Routers + PC (OSPF / NAT / ACL)',
    kind: 'sandbox',
    difficulty: 2,
    domains: ['3.0', '4.0', '5.0'],
    topics: ['d3-ospf', 'd4-nat', 'd5-acls'],
    summary:
      'R1 — R2 — PC1 topology with base IPs ready to experiment with routing, OSPF, NAT, and ACLs.',
    scenario:
      'Open sandbox: R1 (Lo0 10.1.1.1/32, Gi0/0 10.0.12.1/30), R2 (Gi0/0 10.0.12.2/30, Gi0/1 192.168.10.1/24), and PC1 (192.168.10.10/24). Try OSPF, static routes, DHCP, NAT, or ACLs.',
    hints: [
      'Use show ip interface brief and show ip route on R1 and R2 to inspect the initial state.',
    ],
    devices: [
      {
        id: 'r1',
        role: 'router',
        hostname: 'R1',
        x: 180,
        y: 170,
        interfaces: ['Gi0/0', 'Lo0'],
        initialConfig: [
          'enable',
          'conf t',
          'int lo0',
          'ip add 10.1.1.1 255.255.255.255',
          'int g0/0',
          'ip add 10.0.12.1 255.255.255.252',
          'no sh',
          'end',
        ],
      },
      {
        id: 'r2',
        role: 'router',
        hostname: 'R2',
        x: 490,
        y: 170,
        interfaces: ['Gi0/0', 'Gi0/1'],
        initialConfig: [
          'enable',
          'conf t',
          'int g0/0',
          'ip add 10.0.12.2 255.255.255.252',
          'no sh',
          'int g0/1',
          'ip add 192.168.10.1 255.255.255.0',
          'no sh',
          'end',
        ],
      },
      {
        id: 'pc1',
        role: 'pc',
        hostname: 'PC1',
        x: 800,
        y: 170,
        interfaces: ['eth0'],
        pc: {
          mode: 'static',
          ip: '192.168.10.10',
          mask: '255.255.255.0',
          gateway: '192.168.10.1',
        },
      },
    ],
    links: [
      {
        id: 'l1',
        a: { device: 'r1', iface: 'Gi0/0' },
        b: { device: 'r2', iface: 'Gi0/0' },
      },
      {
        id: 'l2',
        a: { device: 'r2', iface: 'Gi0/1' },
        b: { device: 'pc1', iface: 'eth0' },
      },
    ],
    solution: {},
    checks: [],
  },
  {
    id: 'sandbox-campus-l2',
    title: 'Open Sandbox: Campus Switching (R1 + SW1 + SW2 + 2 PCs)',
    kind: 'sandbox',
    difficulty: 2,
    domains: ['2.0', '3.0'],
    topics: ['d2-vlans', 'd2-stp', 'd2-etherchannel'],
    summary:
      'Two switches with dual links, one router, and two PCs for practicing VLANs, STP, and EtherChannel.',
    scenario:
      'Open Switching sandbox: SW1 and SW2 are connected via Gi0/1 and Gi0/2 (ideal for STP and EtherChannel), SW1 connects up to R1 via Gi0/3, and two PCs connect to Fa0/1 on each switch.',
    hints: [
      'Try show spanning-tree, show vlan brief, and show etherchannel summary on SW1 and SW2.',
    ],
    devices: [
      { id: 'r1', role: 'router', hostname: 'R1', x: 490, y: 55, interfaces: ['Gi0/0'] },
      {
        id: 'sw1',
        role: 'switch',
        hostname: 'SW1',
        x: 310,
        y: 175,
        interfaces: ['Gi0/1', 'Gi0/2', 'Gi0/3', 'Fa0/1'],
      },
      {
        id: 'sw2',
        role: 'switch',
        hostname: 'SW2',
        x: 670,
        y: 175,
        interfaces: ['Gi0/1', 'Gi0/2', 'Fa0/1'],
      },
      {
        id: 'pc1',
        role: 'pc',
        hostname: 'PC1',
        x: 200,
        y: 295,
        interfaces: ['eth0'],
        pc: {
          mode: 'static',
          ip: '192.168.10.10',
          mask: '255.255.255.0',
          gateway: '192.168.10.1',
        },
      },
      {
        id: 'pc2',
        role: 'pc',
        hostname: 'PC2',
        x: 780,
        y: 295,
        interfaces: ['eth0'],
        pc: {
          mode: 'static',
          ip: '192.168.20.10',
          mask: '255.255.255.0',
          gateway: '192.168.20.1',
        },
      },
    ],
    links: [
      {
        id: 'l1',
        a: { device: 'r1', iface: 'Gi0/0' },
        b: { device: 'sw1', iface: 'Gi0/3' },
      },
      {
        id: 'l2',
        a: { device: 'sw1', iface: 'Gi0/1' },
        b: { device: 'sw2', iface: 'Gi0/1' },
      },
      {
        id: 'l3',
        a: { device: 'sw1', iface: 'Gi0/2' },
        b: { device: 'sw2', iface: 'Gi0/2' },
      },
      {
        id: 'l4',
        a: { device: 'sw1', iface: 'Fa0/1' },
        b: { device: 'pc1', iface: 'eth0' },
      },
      {
        id: 'l5',
        a: { device: 'sw2', iface: 'Fa0/1' },
        b: { device: 'pc2', iface: 'eth0' },
      },
    ],
    solution: {},
    checks: [],
  },
]
