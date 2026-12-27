import type { NetSimLabSpec } from '../types.ts'

export const DOMAIN1_LABS: readonly NetSimLabSpec[] = [
  // =========================================================================
  // DOMAIN 1.0 — Network Fundamentals
  // =========================================================================
  {
    id: 'd1-basic-router-setup',
    title: 'Initial Router and Loopback Configuration',
    kind: 'configure',
    difficulty: 1,
    domains: ['1.0'],
    topics: ['d1-ipv4-addressing'],
    summary:
      'Configure an IP on the LAN interface, bring it up, create Loopback0, and save to startup-config.',
    scenario:
      'Router R1 booted with no configuration on its LAN interface. Configure GigabitEthernet0/0 with 192.168.10.1/24 (no shutdown), create Loopback0 with 1.1.1.1/32, and save the configuration to startup-config.',
    addressingTable: [
      {
        device: 'R1',
        iface: 'Gi0/0',
        ip: '192.168.10.1/24',
        note: 'PC1 default gateway',
      },
      { device: 'R1', iface: 'Lo0', ip: '1.1.1.1/32', note: 'Test loopback' },
      { device: 'PC1', iface: 'eth0', ip: '192.168.10.10/24', note: 'GW 192.168.10.1' },
    ],
    hints: [
      'On R1, enter: enable -> conf t -> interface g0/0',
      'Assign the IP with ip address 192.168.10.1 255.255.255.0 and bring it up with no shutdown.',
      'Create interface loopback 0 with ip address 1.1.1.1 255.255.255.255 and save with copy run start.',
    ],
    devices: [
      { id: 'r1', role: 'router', hostname: 'R1', x: 260, y: 170, interfaces: ['Gi0/0'] },
      {
        id: 'pc1',
        role: 'pc',
        hostname: 'PC1',
        x: 680,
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
        b: { device: 'pc1', iface: 'eth0' },
      },
    ],
    solution: {
      r1: [
        'enable',
        'configure terminal',
        'interface GigabitEthernet0/0',
        'ip address 192.168.10.1 255.255.255.0',
        'no shutdown',
        'interface Loopback0',
        'ip address 1.1.1.1 255.255.255.255',
        'end',
        'copy running-config startup-config',
      ],
    },
    checks: [
      {
        kind: 'ping',
        from: 'pc1',
        to: '1.1.1.1',
        label: 'PC1 pings Loopback0 (1.1.1.1)',
      },
      {
        kind: 'saved',
        device: 'r1',
        label: 'Configuration saved to startup-config on R1',
      },
    ],
  },
  {
    id: 'd1-lan-mask-mismatch',
    title: 'Troubleshooting: LAN Subnet Mask Too Small (/29 vs /24)',
    kind: 'troubleshoot',
    difficulty: 2,
    domains: ['1.0'],
    topics: ['d1-ipv4-addressing'],
    summary:
      'PC1 (192.168.10.20/24) cannot reach its default gateway on R2 due to a subnet mask mismatch.',
    scenario:
      'PC1 is configured with 192.168.10.20/24 and gateway 192.168.10.1, but it cannot ping its gateway or R1 (10.1.1.1). Use show commands on R2 to locate the error on the LAN interface and fix it.',
    addressingTable: [
      { device: 'R1', iface: 'Lo0 / Gi0/0', ip: '10.1.1.1/32 · 10.0.12.1/30' },
      { device: 'R2', iface: 'Gi0/0 / Gi0/1', ip: '10.0.12.2/30 · 192.168.10.1/24' },
      { device: 'PC1', iface: 'eth0', ip: '192.168.10.20/24', note: 'GW 192.168.10.1' },
    ],
    hints: [
      'On PC1, try ping 10.1.1.1 to inspect the failure.',
      'On R2, run show running-config and check the subnet mask on GigabitEthernet0/1.',
      'A /29 (255.255.255.248) only covers .1 through .6; change it to 255.255.255.0.',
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
          'exit',
          'ip route 192.168.10.0 255.255.255.0 10.0.12.2',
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
          'ip add 192.168.10.1 255.255.255.248',
          'no sh',
          'exit',
          'ip route 0.0.0.0 0.0.0.0 10.0.12.1',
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
          ip: '192.168.10.20',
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
    solution: {
      r2: [
        'enable',
        'conf t',
        'interface GigabitEthernet0/1',
        'ip address 192.168.10.1 255.255.255.0',
        'end',
      ],
    },
    checks: [
      {
        kind: 'ping',
        from: 'pc1',
        to: '10.1.1.1',
        label: 'PC1 reaches R1 Loopback0 (10.1.1.1)',
      },
    ],
  },
  {
    id: 'd1-transit-mtu-mismatch',
    title: 'Troubleshooting: OSPF Stuck in EXSTART Due to MTU Mismatch',
    kind: 'troubleshoot',
    difficulty: 3,
    domains: ['1.0', '3.0'],
    topics: ['d1-osi-tcpip', 'd3-ospf'],
    summary:
      'The OSPF adjacency between R1 and R2 fails to reach FULL and remains stuck in EXSTART.',
    scenario:
      'R1 and R2 are running OSPF area 0, but they are not exchanging routes. Check neighbor states with show ip ospf neighbor and show ip ospf interface, identify which interface has the misconfigured MTU, and restore it to 1500.',
    addressingTable: [
      { device: 'R1', iface: 'Lo0 / Gi0/0', ip: '10.1.1.1/32 · 10.0.12.1/30' },
      { device: 'R2', iface: 'Gi0/0 / Gi0/1', ip: '10.0.12.2/30 · 192.168.20.1/24' },
      { device: 'PC1', iface: 'eth0', ip: '192.168.20.10/24', note: 'GW 192.168.20.1' },
    ],
    hints: [
      'Run show ip ospf neighbor on R1 or R2: you will see the EXSTART state.',
      'Run show ip ospf interface on R2 to compare the MTU on Gi0/0.',
      'On R2 -> interface Gi0/0 -> no ip mtu (restores 1500).',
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
          'router ospf 1',
          'router-id 1.1.1.1',
          'network 10.0.12.0 0.0.0.3 area 0',
          'network 10.1.1.1 0.0.0.0 area 0',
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
          'ip mtu 1400',
          'no sh',
          'int g0/1',
          'ip add 192.168.20.1 255.255.255.0',
          'no sh',
          'router ospf 1',
          'router-id 2.2.2.2',
          'network 10.0.12.0 0.0.0.3 area 0',
          'network 192.168.20.0 0.0.0.255 area 0',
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
        b: { device: 'r2', iface: 'Gi0/0' },
      },
      {
        id: 'l2',
        a: { device: 'r2', iface: 'Gi0/1' },
        b: { device: 'pc1', iface: 'eth0' },
      },
    ],
    solution: {
      r2: ['enable', 'conf t', 'interface GigabitEthernet0/0', 'no ip mtu', 'end'],
    },
    checks: [
      {
        kind: 'ospf-full',
        device: 'r1',
        neighbor: 'r2',
        label: 'OSPF R1 ↔ R2 in FULL state',
      },
      { kind: 'ping', from: 'pc1', to: '10.1.1.1', label: 'PC1 pings 10.1.1.1' },
    ],
  },
  {
    id: 'd1-ipv6-addressing-eui64',
    title: 'IPv6 Addressing: GUA, Static Link-Local, and EUI-64',
    kind: 'configure',
    difficulty: 2,
    domains: ['1.0'],
    topics: ['d1-ipv4-addressing'],
    summary:
      'Enable ipv6 unicast-routing and configure GUA + link-local on Gi0/0, EUI-64 on Gi0/1, and Loopback0.',
    scenario:
      'R1 booted without any IPv6 configuration. Enable ipv6 unicast-routing, configure GigabitEthernet0/0 with GUA 2001:db8:10::1/64 and static link-local fe80::1 (no shutdown), configure GigabitEthernet0/1 with prefix 2001:db8:20::/64 using eui-64 (no shutdown), and configure Loopback0 with 2001:db8:1::1/128.',
    addressingTable: [
      {
        device: 'R1',
        iface: 'Gi0/0',
        ip: '2001:db8:10::1/64 · fe80::1',
        note: 'LAN toward PC1',
      },
      {
        device: 'R1',
        iface: 'Gi0/1',
        ip: '2001:db8:20::/64 (EUI-64)',
        note: 'Secondary link',
      },
      { device: 'R1', iface: 'Lo0', ip: '2001:db8:1::1/128', note: 'Test loopback' },
      { device: 'PC1', iface: 'eth0', ip: '2001:db8:10::10/64', note: 'GW fe80::1' },
    ],
    hints: [
      'In global config mode: ipv6 unicast-routing.',
      'On Gi0/0: ipv6 address 2001:db8:10::1/64, ipv6 address fe80::1 link-local, and no shutdown.',
      'On Gi0/1: ipv6 address 2001:db8:20::/64 eui-64 and no shutdown; on Lo0: ipv6 address 2001:db8:1::1/128.',
    ],
    devices: [
      {
        id: 'r1',
        role: 'router',
        hostname: 'R1',
        x: 260,
        y: 170,
        interfaces: ['Gi0/0', 'Gi0/1'],
      },
      {
        id: 'pc1',
        role: 'pc',
        hostname: 'PC1',
        x: 680,
        y: 170,
        interfaces: ['eth0'],
        pc: {
          mode: 'static',
          ipv6: '2001:db8:10::10',
          ipv6Prefix: 64,
          ipv6Gateway: 'fe80::1',
        },
      },
    ],
    links: [
      {
        id: 'l1',
        a: { device: 'r1', iface: 'Gi0/0' },
        b: { device: 'pc1', iface: 'eth0' },
      },
    ],
    solution: {
      r1: [
        'enable',
        'configure terminal',
        'ipv6 unicast-routing',
        'interface GigabitEthernet0/0',
        'ipv6 address 2001:db8:10::1/64',
        'ipv6 address fe80::1 link-local',
        'no shutdown',
        'interface GigabitEthernet0/1',
        'ipv6 address 2001:db8:20::/64 eui-64',
        'no shutdown',
        'interface Loopback0',
        'ipv6 address 2001:db8:1::1/128',
        'end',
      ],
    },
    checks: [
      {
        kind: 'ping',
        from: 'pc1',
        to: '2001:db8:1::1',
        label: 'PC1 pings R1 Loopback0 (2001:db8:1::1)',
      },
    ],
  },
]
