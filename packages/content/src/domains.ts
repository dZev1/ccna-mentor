import type { Domain } from '@ccna/shared'

export const domains: Domain[] = [
  {
    id: '1.0',
    name: 'Network Fundamentals',
    weight: 20,
    order: 1,
    objectives: [
      'Describe the role of network components in a network',
      'Describe the characteristics of the OSI and TCP/IP layers',
      'Compare and contrast IPv4 and IPv6 addressing and subnetting',
      'Describe how a Layer 2 switch forwards frames using MAC addresses',
      'Explain the difference between TCP and UDP',
    ],
  },
  {
    id: '2.0',
    name: 'Network Access',
    weight: 20,
    order: 2,
    objectives: [
      'Describe VLANs and their role in segmenting a network',
      'Configure and verify 802.1Q trunking between switches',
      'Describe how STP prevents Layer 2 loops and elects a root bridge',
      'Describe how EtherChannel bundles physical links into one logical link',
      'Describe the components of a wireless LAN and the roles of WLC and AP',
    ],
  },
  {
    id: '3.0',
    name: 'IP Connectivity',
    weight: 25,
    order: 3,
    objectives: [
      'Describe how a router builds and forwards packets using an IP routing table',
      'Configure and verify static routes and a default route',
      'Describe the OSPF neighbor adjacency and area concepts for a single area',
      'Describe how OSPF cost is calculated from interface bandwidth',
      'Compare router-on-a-stick with a Layer 3 switch for inter-VLAN routing',
    ],
  },
  {
    id: '4.0',
    name: 'IP Services',
    weight: 10,
    order: 4,
    objectives: [
      'Describe how NAT translates addresses, including dynamic and overload',
      'Describe the DORA sequence of DHCP',
      'Describe how DNS resolves names to addresses',
      'Describe the purpose of NTP, SNMP and syslog',
      'Describe how QoS classifies and marks traffic for treatment',
    ],
  },
  {
    id: '5.0',
    name: 'Security Fundamentals',
    weight: 15,
    order: 5,
    objectives: [
      'Describe how access control lists filter traffic by source or destination',
      'Describe how port security limits which MAC addresses a port accepts',
      'Describe how DHCP snooping and dynamic ARP inspection mitigate Layer 2 attacks',
      'Describe the purpose and types of VPN',
      'Describe the role of AAA in controlling access to network devices',
    ],
  },
  {
    id: '6.0',
    name: 'Automation and Programmability',
    weight: 10,
    order: 6,
    objectives: [
      'Describe how traditional networks differ from software defined networks',
      'Describe the function of a network controller and of Cisco DNA Center',
      'Describe how a REST API represents a request and a response',
      'Describe the structure and use of JSON data',
      'Describe the roles of configuration management tools such as Ansible, Puppet and Chef',
    ],
  },
]
