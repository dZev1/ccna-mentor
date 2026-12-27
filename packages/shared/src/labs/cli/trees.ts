import type { CliMode, DeviceState, NetworkState } from '../types.ts'
import { ownGet } from '../own.ts'

export interface HelpNode {
  readonly kw: string
  readonly desc: string
  readonly arg?: boolean
  readonly next?: readonly HelpNode[]
  readonly cr?: boolean
}

export const SHOW_TREE: readonly HelpNode[] = [
  { kw: 'running-config', desc: 'Current operating configuration', cr: true },
  { kw: 'startup-config', desc: 'Contents of startup configuration', cr: true },
  {
    kw: 'ip',
    desc: 'IP information',
    next: [
      { kw: 'access-lists', desc: 'List IP access lists', cr: true },
      { kw: 'dhcp', desc: 'Show DHCP pools and excluded ranges', cr: true },
      {
        kw: 'interface',
        desc: 'IP interface status and configuration',
        cr: true,
        next: [
          { kw: 'brief', desc: 'Brief summary of IP status and configuration', cr: true },
        ],
      },
      {
        kw: 'nat',
        desc: 'IP NAT information',
        cr: true,
        next: [{ kw: 'translations', desc: 'Translation entries', cr: true }],
      },
      {
        kw: 'ospf',
        desc: 'OSPF information',
        cr: true,
        next: [
          { kw: 'interface', desc: 'Interface information', cr: true },
          { kw: 'neighbor', desc: 'Neighbor list', cr: true },
        ],
      },
      { kw: 'protocols', desc: 'IP routing protocol process parameters', cr: true },
      { kw: 'route', desc: 'IP routing table', cr: true },
      { kw: 'ssh', desc: 'Information on SSH', cr: true },
    ],
  },
  {
    kw: 'ipv6',
    desc: 'IPv6 information',
    next: [
      {
        kw: 'interface',
        desc: 'IPv6 interface status and configuration',
        cr: true,
        next: [
          {
            kw: 'brief',
            desc: 'Brief summary of IPv6 status and configuration',
            cr: true,
          },
        ],
      },
      {
        kw: 'ospf',
        desc: 'OSPFv3 information',
        cr: true,
        next: [
          { kw: 'interface', desc: 'Interface information', cr: true },
          { kw: 'neighbor', desc: 'Neighbor list', cr: true },
        ],
      },
      { kw: 'protocols', desc: 'IPv6 routing protocol process parameters', cr: true },
      { kw: 'route', desc: 'IPv6 routing table', cr: true },
    ],
  },
  {
    kw: 'interfaces',
    desc: 'Interface status and configuration',
    cr: true,
    next: [
      { kw: 'status', desc: 'Display interface line status', cr: true },
      { kw: 'trunk', desc: 'Show interface trunk information', cr: true },
    ],
  },
  {
    kw: 'vlan',
    desc: 'VTP VLAN status',
    cr: true,
    next: [{ kw: 'brief', desc: 'VTP all VLAN status in brief', cr: true }],
  },
  {
    kw: 'etherchannel',
    desc: 'EtherChannel information',
    cr: true,
    next: [{ kw: 'summary', desc: 'One-line summary per channel-group', cr: true }],
  },
  { kw: 'spanning-tree', desc: 'Spanning tree topology', cr: true },
  { kw: 'access-lists', desc: 'List access lists', cr: true },
  { kw: 'port-security', desc: 'Show secure port information', cr: true },
  { kw: 'version', desc: 'System hardware and software status', cr: true },
]

const IF_IP_TREE: readonly HelpNode[] = [
  {
    kw: 'address',
    desc: 'Set the IP address of an interface',
    next: [
      {
        kw: 'A.B.C.D',
        desc: 'IP address',
        arg: true,
        next: [{ kw: 'A.B.C.D', desc: 'IP subnet mask', arg: true, cr: true }],
      },
    ],
  },
  {
    kw: 'mtu',
    desc: 'Set IP Maximum Transmission Unit',
    next: [{ kw: '<68-9216>', desc: 'MTU (bytes)', arg: true, cr: true }],
  },
  {
    kw: 'helper-address',
    desc: 'Specify a destination address for UDP broadcasts (DHCP relay)',
    next: [{ kw: 'A.B.C.D', desc: 'IP destination address', arg: true, cr: true }],
  },
  {
    kw: 'nat',
    desc: 'NAT interface commands',
    next: [
      { kw: 'inside', desc: 'Inside interface for address translation', cr: true },
      { kw: 'outside', desc: 'Outside interface for address translation', cr: true },
    ],
  },
  {
    kw: 'access-group',
    desc: 'Specify access control for packets',
    next: [
      {
        kw: '<1-99|WORD>',
        desc: 'IP access list number or name',
        arg: true,
        next: [
          { kw: 'in', desc: 'Inbound packets', cr: true },
          { kw: 'out', desc: 'Outbound packets', cr: true },
        ],
      },
    ],
  },
  {
    kw: 'ospf',
    desc: 'OSPF interface commands',
    next: [
      {
        kw: 'network',
        desc: 'Network type',
        next: [
          {
            kw: 'broadcast',
            desc: 'Specify OSPF broadcast multi-access network',
            cr: true,
          },
          { kw: 'point-to-point', desc: 'Specify OSPF point-to-point network', cr: true },
          { kw: 'non-broadcast', desc: 'Specify OSPF NBMA network', cr: true },
        ],
      },
      {
        kw: 'hello-interval',
        desc: 'Time between HELLO packets',
        next: [{ kw: '<1-65535>', desc: 'Seconds', arg: true, cr: true }],
      },
      {
        kw: 'dead-interval',
        desc: 'Interval after which a neighbor is declared dead',
        next: [{ kw: '<1-65535>', desc: 'Seconds', arg: true, cr: true }],
      },
      {
        kw: 'cost',
        desc: 'Interface cost',
        next: [{ kw: '<1-65535>', desc: 'Cost', arg: true, cr: true }],
      },
      {
        kw: 'priority',
        desc: 'Router priority',
        next: [{ kw: '<0-255>', desc: 'Priority', arg: true, cr: true }],
      },
      {
        kw: '<1-65535>',
        desc: 'Process ID (ip ospf <pid> area <area>)',
        arg: true,
        next: [
          {
            kw: 'area',
            desc: 'Set the OSPF area ID',
            next: [{ kw: '<0-4294967295>', desc: 'OSPF area ID', arg: true, cr: true }],
          },
        ],
      },
    ],
  },
]

const IF_IPV6_TREE: readonly HelpNode[] = [
  { kw: 'enable', desc: 'Enable IPv6 on interface', cr: true },
  {
    kw: 'address',
    desc: 'Configure IPv6 address on interface',
    next: [
      {
        kw: 'X:X:X:X::X/<0-128>',
        desc: 'IPv6 prefix or link-local address',
        arg: true,
        cr: true,
        next: [
          { kw: 'eui-64', desc: 'Use eui-64 interface identifier', cr: true },
          { kw: 'link-local', desc: 'Use link-local address', cr: true },
        ],
      },
    ],
  },
  {
    kw: 'mtu',
    desc: 'Set IPv6 Maximum Transmission Unit',
    next: [{ kw: '<1280-9216>', desc: 'MTU (bytes)', arg: true, cr: true }],
  },
  {
    kw: 'ospf',
    desc: 'OSPFv3 interface commands',
    next: [
      {
        kw: 'network',
        desc: 'Network type',
        next: [
          {
            kw: 'broadcast',
            desc: 'Specify OSPF broadcast multi-access network',
            cr: true,
          },
          { kw: 'point-to-point', desc: 'Specify OSPF point-to-point network', cr: true },
          { kw: 'non-broadcast', desc: 'Specify OSPF NBMA network', cr: true },
        ],
      },
      {
        kw: 'hello-interval',
        desc: 'Time between HELLO packets',
        next: [{ kw: '<1-65535>', desc: 'Seconds', arg: true, cr: true }],
      },
      {
        kw: 'dead-interval',
        desc: 'Interval after which a neighbor is declared dead',
        next: [{ kw: '<1-65535>', desc: 'Seconds', arg: true, cr: true }],
      },
      {
        kw: 'cost',
        desc: 'Interface cost',
        next: [{ kw: '<1-65535>', desc: 'Cost', arg: true, cr: true }],
      },
      {
        kw: 'priority',
        desc: 'Router priority',
        next: [{ kw: '<0-255>', desc: 'Priority', arg: true, cr: true }],
      },
      {
        kw: '<1-65535>',
        desc: 'Process ID (ipv6 ospf <pid> area <area>)',
        arg: true,
        next: [
          {
            kw: 'area',
            desc: 'Set the OSPF area ID',
            next: [{ kw: '<0-4294967295>', desc: 'OSPF area ID', arg: true, cr: true }],
          },
        ],
      },
    ],
  },
]

const MODE_HELP: Record<CliMode, readonly HelpNode[]> = {
  'user-exec': [
    { kw: 'enable', desc: 'Turn on privileged commands', cr: true },
    { kw: 'show', desc: 'Show running system information', next: SHOW_TREE },
    {
      kw: 'ping',
      desc: 'Send echo messages',
      next: [
        {
          kw: 'A.B.C.D|X:X::X',
          desc: 'Destination IPv4 or IPv6 address',
          arg: true,
          cr: true,
        },
      ],
    },
    {
      kw: 'traceroute',
      desc: 'Trace route to destination',
      next: [
        {
          kw: 'A.B.C.D|X:X::X',
          desc: 'Destination IPv4 or IPv6 address',
          arg: true,
          cr: true,
        },
      ],
    },
    { kw: 'exit', desc: 'Exit EXEC', cr: true },
    { kw: 'clear', desc: 'Clear terminal screen', cr: true },
  ],
  'priv-exec': [
    {
      kw: 'configure',
      desc: 'Enter configuration mode',
      next: [{ kw: 'terminal', desc: 'Configure from the terminal', cr: true }],
    },
    { kw: 'show', desc: 'Show running system information', next: SHOW_TREE },
    {
      kw: 'copy',
      desc: 'Copy from one file to another',
      next: [
        {
          kw: 'running-config',
          desc: 'Copy from current system configuration',
          next: [
            { kw: 'startup-config', desc: 'Copy to startup configuration', cr: true },
          ],
        },
      ],
    },
    {
      kw: 'write',
      desc: 'Write running configuration to memory',
      cr: true,
      next: [{ kw: 'memory', desc: 'Write to NV memory', cr: true }],
    },
    {
      kw: 'ping',
      desc: 'Send echo messages',
      next: [
        {
          kw: 'A.B.C.D|X:X::X',
          desc: 'Destination IPv4 or IPv6 address',
          arg: true,
          cr: true,
        },
      ],
    },
    {
      kw: 'traceroute',
      desc: 'Trace route to destination',
      next: [
        {
          kw: 'A.B.C.D|X:X::X',
          desc: 'Destination IPv4 or IPv6 address',
          arg: true,
          cr: true,
        },
      ],
    },
    { kw: 'disable', desc: 'Turn off privileged commands', cr: true },
    { kw: 'clear', desc: 'Clear terminal screen', cr: true },
  ],
  'global-config': [
    {
      kw: 'hostname',
      desc: 'Set system network name',
      next: [{ kw: 'WORD', desc: "This system's network name", arg: true, cr: true }],
    },
    {
      kw: 'interface',
      desc: 'Select an interface to configure',
      next: [
        {
          kw: '<if-name>',
          desc: 'GigabitEthernet0/0, FastEthernet0/1, Loopback0, Vlan10, Port-channel1',
          arg: true,
          cr: true,
        },
      ],
    },
    {
      kw: 'ip',
      desc: 'Global IP configuration subcommands',
      next: [
        {
          kw: 'route',
          desc: 'Establish static routes',
          next: [
            {
              kw: 'A.B.C.D',
              desc: 'Destination prefix',
              arg: true,
              next: [
                {
                  kw: 'A.B.C.D',
                  desc: 'Destination prefix mask',
                  arg: true,
                  next: [
                    {
                      kw: 'A.B.C.D',
                      desc: 'Forwarding router address (next-hop) or exit interface',
                      arg: true,
                      cr: true,
                      next: [
                        {
                          kw: '<1-255>',
                          desc: 'Distance metric for this route (AD)',
                          arg: true,
                          cr: true,
                        },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
        {
          kw: 'dhcp',
          desc: 'Configure DHCP server and relay parameters',
          next: [
            {
              kw: 'excluded-address',
              desc: 'Prevent DHCP from assigning certain addresses',
              next: [
                {
                  kw: 'A.B.C.D',
                  desc: 'Low IP address',
                  arg: true,
                  cr: true,
                  next: [{ kw: 'A.B.C.D', desc: 'High IP address', arg: true, cr: true }],
                },
              ],
            },
            {
              kw: 'pool',
              desc: 'Configure DHCP address pool',
              next: [{ kw: 'WORD', desc: 'Pool name', arg: true, cr: true }],
            },
          ],
        },
        {
          kw: 'nat',
          desc: 'NAT configuration commands',
          next: [
            {
              kw: 'inside',
              desc: 'Inside address translation',
              next: [
                {
                  kw: 'source',
                  desc: 'Source address translation',
                  next: [
                    {
                      kw: 'list',
                      desc: 'Specify access list describing local addresses',
                      next: [
                        {
                          kw: '<1-99|WORD>',
                          desc: 'Access list number or name',
                          arg: true,
                          next: [
                            {
                              kw: 'interface',
                              desc: 'Specify interface for global address',
                              next: [
                                {
                                  kw: '<if-name>',
                                  desc: 'Outside interface (e.g. GigabitEthernet0/0)',
                                  arg: true,
                                  next: [
                                    {
                                      kw: 'overload',
                                      desc: 'Overload an address translation (PAT)',
                                      cr: true,
                                    },
                                  ],
                                },
                              ],
                            },
                          ],
                        },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
        {
          kw: 'access-list',
          desc: 'Named access-list',
          next: [
            {
              kw: 'standard',
              desc: 'Standard Access List',
              next: [{ kw: 'WORD', desc: 'Access-list name', arg: true, cr: true }],
            },
            {
              kw: 'extended',
              desc: 'Extended Access List',
              next: [{ kw: 'WORD', desc: 'Access-list name', arg: true, cr: true }],
            },
          ],
        },
        {
          kw: 'domain-name',
          desc: 'Define the default domain name',
          next: [{ kw: 'WORD', desc: 'Default domain name', arg: true, cr: true }],
        },
      ],
    },
    {
      kw: 'ipv6',
      desc: 'Global IPv6 configuration commands',
      next: [
        { kw: 'unicast-routing', desc: 'Enable unicast routing', cr: true },
        {
          kw: 'route',
          desc: 'Configure static routes',
          next: [
            {
              kw: 'X:X:X:X::X/<0-128>',
              desc: 'IPv6 destination prefix',
              arg: true,
              next: [
                {
                  kw: '<if-name|X:X::X>',
                  desc: 'Exit interface or next-hop IPv6 address',
                  arg: true,
                  cr: true,
                  next: [
                    {
                      kw: '<X:X::X|1-255>',
                      desc: 'Next-hop IPv6 address or administrative distance',
                      arg: true,
                      cr: true,
                      next: [
                        {
                          kw: '<1-255>',
                          desc: 'Administrative distance',
                          arg: true,
                          cr: true,
                        },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
        {
          kw: 'router',
          desc: 'IPv6 Router configuration',
          next: [
            {
              kw: 'ospf',
              desc: 'Open Shortest Path First (OSPFv3)',
              next: [{ kw: '<1-65535>', desc: 'Process ID', arg: true, cr: true }],
            },
          ],
        },
      ],
    },
    {
      kw: 'router',
      desc: 'Enable a routing process',
      next: [
        {
          kw: 'ospf',
          desc: 'Open Shortest Path First (OSPF)',
          next: [{ kw: '<1-65535>', desc: 'Process ID', arg: true, cr: true }],
        },
      ],
    },
    {
      kw: 'vlan',
      desc: 'Vlan commands',
      next: [{ kw: '<1-4094>', desc: 'ISL VLAN ID', arg: true, cr: true }],
    },
    {
      kw: 'spanning-tree',
      desc: 'Spanning Tree Subsystem',
      next: [
        {
          kw: 'mode',
          desc: 'Spanning tree operating mode',
          next: [
            { kw: 'pvst', desc: 'Per-Vlan spanning tree mode', cr: true },
            { kw: 'rapid-pvst', desc: 'Per-Vlan rapid spanning tree mode', cr: true },
          ],
        },
        {
          kw: 'vlan',
          desc: 'VLAN Switch Spanning Tree',
          next: [
            {
              kw: '<1-4094>',
              desc: 'VLAN ID',
              arg: true,
              next: [
                {
                  kw: 'priority',
                  desc: 'Set the bridge priority for the spanning tree',
                  next: [
                    {
                      kw: '<0-61440>',
                      desc: 'Bridge priority in increments of 4096',
                      arg: true,
                      cr: true,
                    },
                  ],
                },
                {
                  kw: 'root',
                  desc: 'Configure switch as root',
                  next: [
                    {
                      kw: 'primary',
                      desc: 'Configure this switch as primary root',
                      cr: true,
                    },
                    {
                      kw: 'secondary',
                      desc: 'Configure switch as secondary root',
                      cr: true,
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    },
    {
      kw: 'access-list',
      desc: 'Add an access list entry (standard numbered)',
      next: [
        {
          kw: '<1-99>',
          desc: 'IP standard access list',
          arg: true,
          next: [
            {
              kw: 'permit',
              desc: 'Specify packets to forward',
              next: [
                {
                  kw: 'A.B.C.D',
                  desc: 'Address to match (or "host <ip>" / "any")',
                  arg: true,
                  cr: true,
                  next: [{ kw: 'A.B.C.D', desc: 'Wildcard bits', arg: true, cr: true }],
                },
              ],
            },
            {
              kw: 'deny',
              desc: 'Specify packets to reject',
              next: [
                {
                  kw: 'A.B.C.D',
                  desc: 'Address to match (or "host <ip>" / "any")',
                  arg: true,
                  cr: true,
                  next: [{ kw: 'A.B.C.D', desc: 'Wildcard bits', arg: true, cr: true }],
                },
              ],
            },
          ],
        },
      ],
    },
    {
      kw: 'enable',
      desc: 'Modify enable password parameters',
      next: [
        {
          kw: 'secret',
          desc: 'Assign the privileged level secret',
          next: [{ kw: 'WORD', desc: 'The unencrypted secret', arg: true, cr: true }],
        },
      ],
    },
    {
      kw: 'username',
      desc: 'Establish User Name Authentication',
      next: [
        {
          kw: 'WORD',
          desc: 'User name',
          arg: true,
          next: [
            {
              kw: 'secret',
              desc: 'Specify the secret for the user',
              next: [{ kw: 'WORD', desc: 'Secret password', arg: true, cr: true }],
            },
            {
              kw: 'password',
              desc: 'Specify the password for the user',
              next: [{ kw: 'WORD', desc: 'Password', arg: true, cr: true }],
            },
          ],
        },
      ],
    },
    {
      kw: 'service',
      desc: 'Modify use of network based services',
      next: [{ kw: 'password-encryption', desc: 'Encrypt system passwords', cr: true }],
    },
    {
      kw: 'crypto',
      desc: 'Encryption module',
      next: [
        {
          kw: 'key',
          desc: 'Long term key operations',
          next: [
            {
              kw: 'generate',
              desc: 'Generate new keys',
              next: [
                {
                  kw: 'rsa',
                  desc: 'Generate RSA keys',
                  cr: true,
                  next: [
                    {
                      kw: 'modulus',
                      desc: 'Provide number of modulus bits on the command line',
                      next: [
                        {
                          kw: '<512-4096>',
                          desc: 'Key modulus size (e.g. 2048)',
                          arg: true,
                          cr: true,
                        },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    },
    {
      kw: 'banner',
      desc: 'Define a login banner',
      next: [
        {
          kw: 'motd',
          desc: 'Set Message of the Day banner',
          next: [
            {
              kw: 'LINE',
              desc: 'c banner-text c (where c is a delimiting character)',
              arg: true,
              cr: true,
            },
          ],
        },
      ],
    },
    {
      kw: 'line',
      desc: 'Configure a terminal line',
      next: [
        {
          kw: 'console',
          desc: 'Primary terminal line',
          next: [{ kw: '0', desc: 'First line number', arg: true, cr: true }],
        },
        {
          kw: 'vty',
          desc: 'Virtual terminal',
          next: [
            {
              kw: '<0-15>',
              desc: 'First line number',
              arg: true,
              cr: true,
              next: [{ kw: '<1-15>', desc: 'Last line number', arg: true, cr: true }],
            },
          ],
        },
      ],
    },
    { kw: 'no', desc: 'Negate a command or set its defaults' },
    { kw: 'do', desc: 'To run exec commands in config mode' },
    { kw: 'exit', desc: 'Exit from configure mode', cr: true },
    { kw: 'end', desc: 'Exit from configure mode', cr: true },
  ],
  'if-config': [
    { kw: 'ip', desc: 'Interface Internet Protocol config commands', next: IF_IP_TREE },
    { kw: 'ipv6', desc: 'Interface IPv6 config commands', next: IF_IPV6_TREE },
    { kw: 'shutdown', desc: 'Shutdown the selected interface', cr: true },
    { kw: 'no', desc: 'Negate a command (e.g. no shutdown)' },
    {
      kw: 'description',
      desc: 'Interface specific description',
      next: [
        {
          kw: 'LINE',
          desc: 'Up to 240 characters describing this interface',
          arg: true,
          cr: true,
        },
      ],
    },
    {
      kw: 'switchport',
      desc: 'Set switching mode characteristics',
      next: [
        {
          kw: 'mode',
          desc: 'Set trunking mode of the interface',
          next: [
            {
              kw: 'access',
              desc: 'Set trunking mode to ACCESS unconditionally',
              cr: true,
            },
            { kw: 'trunk', desc: 'Set trunking mode to TRUNK unconditionally', cr: true },
          ],
        },
        {
          kw: 'access',
          desc: 'Set access mode characteristics of the interface',
          next: [
            {
              kw: 'vlan',
              desc: 'Set VLAN when interface is in access mode',
              next: [
                { kw: '<1-4094>', desc: 'VLAN ID of the VLAN', arg: true, cr: true },
              ],
            },
          ],
        },
        {
          kw: 'trunk',
          desc: 'Set trunking characteristics of the interface',
          next: [
            {
              kw: 'native',
              desc: 'Set trunking native characteristics when interface is in trunking mode',
              next: [
                {
                  kw: 'vlan',
                  desc: 'Set native VLAN when interface is in trunking mode',
                  next: [
                    {
                      kw: '<1-4094>',
                      desc: 'VLAN ID of the native VLAN',
                      arg: true,
                      cr: true,
                    },
                  ],
                },
              ],
            },
            {
              kw: 'allowed',
              desc: 'Set allowed VLAN characteristics when interface is in trunking mode',
              next: [
                {
                  kw: 'vlan',
                  desc: 'Set allowed VLANs when interface is in trunking mode',
                  next: [
                    { kw: 'all', desc: 'All VLANs', cr: true },
                    {
                      kw: 'add',
                      desc: 'Add VLANs to the current list',
                      next: [
                        {
                          kw: 'WORD',
                          desc: 'VLAN list (e.g. 10,20-30)',
                          arg: true,
                          cr: true,
                        },
                      ],
                    },
                    {
                      kw: 'remove',
                      desc: 'Remove VLANs from the current list',
                      next: [
                        {
                          kw: 'WORD',
                          desc: 'VLAN list (e.g. 10,20)',
                          arg: true,
                          cr: true,
                        },
                      ],
                    },
                    { kw: 'WORD', desc: 'VLAN IDs (e.g. 10,20,99)', arg: true, cr: true },
                  ],
                },
              ],
            },
            {
              kw: 'encapsulation',
              desc: 'Set trunking encapsulation',
              next: [
                {
                  kw: 'dot1q',
                  desc: 'Interface uses only 802.1q trunking encapsulation',
                  cr: true,
                },
              ],
            },
          ],
        },
        {
          kw: 'port-security',
          desc: 'Security related command',
          cr: true,
          next: [
            {
              kw: 'maximum',
              desc: 'Max secure addresses',
              next: [{ kw: '<1-132>', desc: 'Maximum addresses', arg: true, cr: true }],
            },
            {
              kw: 'violation',
              desc: 'Security violation mode',
              next: [
                { kw: 'shutdown', desc: 'Security violation shutdown mode', cr: true },
                { kw: 'restrict', desc: 'Security violation restrict mode', cr: true },
                { kw: 'protect', desc: 'Security violation protect mode', cr: true },
              ],
            },
            {
              kw: 'mac-address',
              desc: 'Secure mac address',
              next: [
                {
                  kw: 'sticky',
                  desc: 'Configure dynamic secure addresses as sticky',
                  cr: true,
                },
              ],
            },
          ],
        },
      ],
    },
    {
      kw: 'spanning-tree',
      desc: 'Spanning Tree Subsystem',
      next: [
        {
          kw: 'portfast',
          desc: 'Enable an interface to move directly to forwarding on link up',
          cr: true,
        },
        {
          kw: 'bpduguard',
          desc: "Don't accept BPDUs on this interface",
          cr: true,
          next: [
            { kw: 'enable', desc: 'Enable BPDU guard for this interface', cr: true },
            { kw: 'disable', desc: 'Disable BPDU guard for this interface', cr: true },
          ],
        },
      ],
    },
    {
      kw: 'channel-group',
      desc: 'Etherchannel/port bundling configuration',
      next: [
        {
          kw: '<1-48>',
          desc: 'Channel group number',
          arg: true,
          next: [
            {
              kw: 'mode',
              desc: 'Etherchannel Mode of the interface',
              next: [
                { kw: 'active', desc: 'Enable LACP unconditionally', cr: true },
                {
                  kw: 'passive',
                  desc: 'Enable LACP only if a LACP device is detected',
                  cr: true,
                },
                { kw: 'desirable', desc: 'Enable PAgP unconditionally', cr: true },
                {
                  kw: 'auto',
                  desc: 'Enable PAgP only if a PAgP device is detected',
                  cr: true,
                },
                { kw: 'on', desc: 'Enable Etherchannel only', cr: true },
              ],
            },
          ],
        },
      ],
    },
    { kw: 'do', desc: 'Run exec commands' },
    { kw: 'exit', desc: 'Exit from interface configuration mode', cr: true },
    { kw: 'end', desc: 'Exit to privileged EXEC', cr: true },
  ],
  'subif-config': [
    {
      kw: 'encapsulation',
      desc: 'Set encapsulation type for an interface',
      next: [
        {
          kw: 'dot1Q',
          desc: 'IEEE 802.1Q Virtual LAN',
          next: [{ kw: '<1-4094>', desc: 'IEEE 802.1Q VLAN ID', arg: true, cr: true }],
        },
      ],
    },
    { kw: 'ip', desc: 'Interface Internet Protocol config commands', next: IF_IP_TREE },
    { kw: 'ipv6', desc: 'Interface IPv6 config commands', next: IF_IPV6_TREE },
    {
      kw: 'description',
      desc: 'Interface specific description',
      next: [{ kw: 'LINE', desc: 'Description text', arg: true, cr: true }],
    },
    { kw: 'shutdown', desc: 'Shutdown the subinterface', cr: true },
    { kw: 'no', desc: 'Negate a command' },
    { kw: 'do', desc: 'Run exec commands' },
    { kw: 'exit', desc: 'Exit from subinterface configuration mode', cr: true },
    { kw: 'end', desc: 'Exit to privileged EXEC', cr: true },
  ],
  'router-ospf': [
    {
      kw: 'network',
      desc: 'Enable routing on an IP network',
      next: [
        {
          kw: 'A.B.C.D',
          desc: 'Network number',
          arg: true,
          next: [
            {
              kw: 'A.B.C.D',
              desc: 'OSPF wild card bits',
              arg: true,
              next: [
                {
                  kw: 'area',
                  desc: 'Set the OSPF area ID',
                  next: [
                    { kw: '<0-4294967295>', desc: 'OSPF area ID', arg: true, cr: true },
                  ],
                },
              ],
            },
          ],
        },
      ],
    },
    {
      kw: 'router-id',
      desc: 'router-id for this OSPF process',
      next: [
        {
          kw: 'A.B.C.D',
          desc: 'OSPF router-id in IP address format',
          arg: true,
          cr: true,
        },
      ],
    },
    {
      kw: 'passive-interface',
      desc: 'Suppress routing updates on an interface',
      next: [
        {
          kw: '<if-name>',
          desc: 'Interface name (e.g. GigabitEthernet0/1)',
          arg: true,
          cr: true,
        },
      ],
    },
    {
      kw: 'auto-cost',
      desc: 'Calculate OSPF interface cost according to bandwidth',
      next: [
        {
          kw: 'reference-bandwidth',
          desc: 'Use reference bandwidth method to assign OSPF cost',
          next: [
            {
              kw: '<1-4294967>',
              desc: 'The reference bandwidth in terms of Mbits per second',
              arg: true,
              cr: true,
            },
          ],
        },
      ],
    },
    { kw: 'no', desc: 'Negate a command' },
    { kw: 'do', desc: 'Run exec commands' },
    { kw: 'exit', desc: 'Exit from routing protocol configuration mode', cr: true },
    { kw: 'end', desc: 'Exit to privileged EXEC', cr: true },
  ],
  'router-ospfv3': [
    {
      kw: 'router-id',
      desc: 'router-id for this OSPFv3 process',
      next: [
        {
          kw: 'A.B.C.D',
          desc: 'OSPFv3 router-id in IPv4 address format',
          arg: true,
          cr: true,
        },
      ],
    },
    {
      kw: 'passive-interface',
      desc: 'Suppress routing updates on an interface',
      next: [
        {
          kw: '<if-name>',
          desc: 'Interface name (e.g. GigabitEthernet0/1)',
          arg: true,
          cr: true,
        },
      ],
    },
    {
      kw: 'auto-cost',
      desc: 'Calculate OSPF interface cost according to bandwidth',
      next: [
        {
          kw: 'reference-bandwidth',
          desc: 'Use reference bandwidth method to assign OSPF cost',
          next: [
            {
              kw: '<1-4294967>',
              desc: 'The reference bandwidth in terms of Mbits per second',
              arg: true,
              cr: true,
            },
          ],
        },
      ],
    },
    { kw: 'no', desc: 'Negate a command' },
    { kw: 'do', desc: 'Run exec commands' },
    { kw: 'exit', desc: 'Exit from OSPFv3 router configuration mode', cr: true },
    { kw: 'end', desc: 'Exit to privileged EXEC', cr: true },
  ],
  'vlan-config': [
    {
      kw: 'name',
      desc: 'Ascii name of the VLAN',
      next: [{ kw: 'WORD', desc: 'The ascii name for the VLAN', arg: true, cr: true }],
    },
    { kw: 'no', desc: 'Negate a command' },
    { kw: 'exit', desc: 'Apply changes and exit VLAN mode', cr: true },
    { kw: 'end', desc: 'Exit to privileged EXEC', cr: true },
  ],
  'line-config': [
    {
      kw: 'login',
      desc: 'Enable password checking',
      cr: true,
      next: [{ kw: 'local', desc: 'Local password checking', cr: true }],
    },
    {
      kw: 'password',
      desc: 'Set a password',
      next: [{ kw: 'WORD', desc: 'The unencrypted password', arg: true, cr: true }],
    },
    {
      kw: 'transport',
      desc: 'Define transport protocols for line',
      next: [
        {
          kw: 'input',
          desc: 'Define which protocols to use when connecting to the terminal server',
          next: [
            { kw: 'ssh', desc: 'TCP/IP SSH protocol', cr: true },
            { kw: 'telnet', desc: 'TCP/IP Telnet protocol', cr: true },
            { kw: 'all', desc: 'All protocols', cr: true },
            { kw: 'none', desc: 'No protocols', cr: true },
          ],
        },
      ],
    },
    { kw: 'no', desc: 'Negate a command' },
    { kw: 'exit', desc: 'Exit from line configuration mode', cr: true },
    { kw: 'end', desc: 'Exit to privileged EXEC', cr: true },
  ],
  'std-nacl': [
    {
      kw: 'permit',
      desc: 'Specify packets to forward',
      next: [
        {
          kw: 'A.B.C.D',
          desc: 'Source address (or "host <ip>" / "any")',
          arg: true,
          cr: true,
          next: [{ kw: 'A.B.C.D', desc: 'Wildcard bits', arg: true, cr: true }],
        },
      ],
    },
    {
      kw: 'deny',
      desc: 'Specify packets to reject',
      next: [
        {
          kw: 'A.B.C.D',
          desc: 'Source address (or "host <ip>" / "any")',
          arg: true,
          cr: true,
          next: [{ kw: 'A.B.C.D', desc: 'Wildcard bits', arg: true, cr: true }],
        },
      ],
    },
    { kw: 'no', desc: 'Delete an entry (e.g. no 10)' },
    { kw: 'exit', desc: 'Exit from access-list configuration mode', cr: true },
    { kw: 'end', desc: 'Exit to privileged EXEC', cr: true },
  ],
  'ext-nacl': [
    {
      kw: 'permit',
      desc: 'Specify packets to forward',
      next: [
        {
          kw: 'ip|tcp|udp|icmp',
          desc: 'Protocol (ip, tcp, udp, icmp)',
          arg: true,
          next: [
            {
              kw: '<src>',
              desc: 'Source: A.B.C.D <wildcard> | host A.B.C.D | any',
              arg: true,
              next: [
                {
                  kw: '<dst>',
                  desc: 'Destination: A.B.C.D <wildcard> | host A.B.C.D | any [eq <port>]',
                  arg: true,
                  cr: true,
                },
              ],
            },
          ],
        },
      ],
    },
    {
      kw: 'deny',
      desc: 'Specify packets to reject',
      next: [
        {
          kw: 'ip|tcp|udp|icmp',
          desc: 'Protocol (ip, tcp, udp, icmp)',
          arg: true,
          next: [
            {
              kw: '<src>',
              desc: 'Source: A.B.C.D <wildcard> | host A.B.C.D | any',
              arg: true,
              next: [
                {
                  kw: '<dst>',
                  desc: 'Destination: A.B.C.D <wildcard> | host A.B.C.D | any [eq <port>]',
                  arg: true,
                  cr: true,
                },
              ],
            },
          ],
        },
      ],
    },
    { kw: 'no', desc: 'Delete an entry (e.g. no 10)' },
    { kw: 'exit', desc: 'Exit from access-list configuration mode', cr: true },
    { kw: 'end', desc: 'Exit to privileged EXEC', cr: true },
  ],
  'dhcp-config': [
    {
      kw: 'network',
      desc: 'Network number and mask',
      next: [
        {
          kw: 'A.B.C.D',
          desc: 'Network number',
          arg: true,
          next: [{ kw: 'A.B.C.D', desc: 'Network mask', arg: true, cr: true }],
        },
      ],
    },
    {
      kw: 'default-router',
      desc: 'Default routers',
      next: [{ kw: 'A.B.C.D', desc: "Router's IP address", arg: true, cr: true }],
    },
    {
      kw: 'dns-server',
      desc: 'DNS servers',
      next: [{ kw: 'A.B.C.D', desc: "Server's IP address", arg: true, cr: true }],
    },
    { kw: 'no', desc: 'Negate a command' },
    { kw: 'exit', desc: 'Exit from DHCP pool configuration mode', cr: true },
    { kw: 'end', desc: 'Exit to privileged EXEC', cr: true },
  ],
}

function walkHelpTree(
  mode: CliMode,
  committed: readonly string[],
): { nodes: readonly HelpNode[]; canCr: boolean; unrecognized: boolean } {
  let startNodes: readonly HelpNode[] = MODE_HELP[mode]
  let tokens = [...committed]
  let negated = false

  if (mode !== 'user-exec' && mode !== 'priv-exec') {
    if (tokens[0]?.toLowerCase() === 'do') {
      startNodes = MODE_HELP['priv-exec']
      tokens = tokens.slice(1)
    } else if (tokens[0]?.toLowerCase() === 'no') {
      negated = true
      tokens = tokens.slice(1)
    }
  }

  let currentNodes = startNodes
  let canCr = false

  for (const rawTok of tokens) {
    const low = rawTok.toLowerCase()
    const kwNodes = currentNodes.filter((n) => !n.arg)
    const exact = kwNodes.find((n) => n.kw.toLowerCase() === low)
    const prefixMatches = exact
      ? [exact]
      : kwNodes.filter((n) => n.kw.toLowerCase().startsWith(low))

    if (prefixMatches.length === 1) {
      const node = prefixMatches[0]!
      currentNodes = node.next ?? []
      canCr =
        node.cr === true ||
        (negated && currentNodes.length > 0 && currentNodes.every((c) => c.arg))
      continue
    }

    const argNode = currentNodes.find((n) => n.arg)
    if (argNode) {
      currentNodes = argNode.next ?? []
      canCr = argNode.cr === true
      continue
    }

    return { nodes: [], canCr: false, unrecognized: true }
  }

  return { nodes: currentNodes, canCr, unrecognized: false }
}

export function autocompleteCommand(
  network: NetworkState,
  deviceId: string,
  partial: string,
): { completed: string; suggestions: string[] } {
  const device = ownGet(network.devices, deviceId)
  if (!device) return { completed: partial, suggestions: [] }
  const trimmedStart = partial.trimStart()
  if (device.role === 'pc') {
    const cmds = ['ipconfig', 'ping', 'tracert', 'arp', 'help', 'clear']
    const parts = trimmedStart.split(/\s+/)
    if (parts.length <= 1) {
      const matches = cmds.filter((c) => c.startsWith((parts[0] ?? '').toLowerCase()))
      if (matches.length === 1) return { completed: `${matches[0]} `, suggestions: [] }
      return { completed: partial, suggestions: matches }
    }
    return { completed: partial, suggestions: [] }
  }

  const trailingSpace = partial.endsWith(' ')
  const parts = trimmedStart.length === 0 ? [] : trimmedStart.trim().split(/\s+/)
  const committed = trailingSpace ? parts : parts.slice(0, -1)
  const current = trailingSpace ? '' : (parts[parts.length - 1] ?? '').toLowerCase()

  const walked = walkHelpTree(device.cliMode, committed)
  if (walked.unrecognized) return { completed: partial, suggestions: [] }

  const kwMatches = walked.nodes
    .filter((n) => !n.arg && n.kw.toLowerCase().startsWith(current))
    .map((n) => n.kw)

  if (kwMatches.length === 1 && !trailingSpace) {
    const prefix = committed.length > 0 ? `${committed.join(' ')} ` : ''
    return { completed: `${prefix}${kwMatches[0]} `, suggestions: [] }
  }
  return { completed: partial, suggestions: kwMatches }
}

export function renderHelp(device: DeviceState, rawBeforeQuestion: string): string[] {
  const trailingSpace = rawBeforeQuestion.length === 0 || /\s$/.test(rawBeforeQuestion)
  const trimmed = rawBeforeQuestion.trim()
  const parts = trimmed.length === 0 ? [] : trimmed.split(/\s+/)
  const committed = trailingSpace ? parts : parts.slice(0, -1)
  const partial = trailingSpace ? '' : (parts[parts.length - 1] ?? '').toLowerCase()

  const walked = walkHelpTree(device.cliMode, committed)
  if (walked.unrecognized) {
    return ['% Unrecognized command']
  }

  if (partial === '') {
    const lines = walked.nodes.map((n) => `  ${n.kw.padEnd(18)} ${n.desc}`)
    if (walked.canCr || lines.length === 0) {
      lines.push('  <cr>')
    }
    return lines
  }

  const kwMatches = walked.nodes.filter(
    (n) => !n.arg && n.kw.toLowerCase().startsWith(partial),
  )
  if (kwMatches.length > 0) {
    return kwMatches.map((n) => `  ${n.kw.padEnd(18)} ${n.desc}`)
  }

  const argNodes = walked.nodes.filter((n) => n.arg)
  if (argNodes.length > 0) {
    return argNodes.map((n) => `  ${n.kw.padEnd(18)} ${n.desc}`)
  }

  return ['% Unrecognized command']
}
