use crate::types::{CliMode, DeviceRole, DeviceState, NetworkState};

#[derive(Debug, Clone, Copy)]
pub struct HelpNode {
    pub kw: &'static str,
    pub desc: &'static str,
    pub arg: bool,
    pub cr: bool,
    pub next: &'static [HelpNode],
}

const fn kw(kw: &'static str, desc: &'static str, cr: bool, next: &'static [HelpNode]) -> HelpNode {
    HelpNode {
        kw,
        desc,
        arg: false,
        cr,
        next,
    }
}

const fn arg(
    kw: &'static str,
    desc: &'static str,
    cr: bool,
    next: &'static [HelpNode],
) -> HelpNode {
    HelpNode {
        kw,
        desc,
        arg: true,
        cr,
        next,
    }
}

pub const SHOW_TREE: &[HelpNode] = &[
    kw(
        "running-config",
        "Current operating configuration",
        true,
        &[],
    ),
    kw(
        "startup-config",
        "Contents of startup configuration",
        true,
        &[],
    ),
    kw(
        "ip",
        "IP information",
        false,
        &[
            kw("access-lists", "List IP access lists", true, &[]),
            kw("dhcp", "Show DHCP pools and excluded ranges", true, &[]),
            kw(
                "interface",
                "IP interface status and configuration",
                true,
                &[kw(
                    "brief",
                    "Brief summary of IP status and configuration",
                    true,
                    &[],
                )],
            ),
            kw(
                "nat",
                "IP NAT information",
                true,
                &[kw("translations", "Translation entries", true, &[])],
            ),
            kw(
                "ospf",
                "OSPF information",
                true,
                &[
                    kw("interface", "Interface information", true, &[]),
                    kw("neighbor", "Neighbor list", true, &[]),
                ],
            ),
            kw(
                "protocols",
                "IP routing protocol process parameters",
                true,
                &[],
            ),
            kw("route", "IP routing table", true, &[]),
            kw("ssh", "Information on SSH", true, &[]),
        ],
    ),
    kw(
        "ipv6",
        "IPv6 information",
        false,
        &[
            kw(
                "interface",
                "IPv6 interface status and configuration",
                true,
                &[kw(
                    "brief",
                    "Brief summary of IPv6 status and configuration",
                    true,
                    &[],
                )],
            ),
            kw(
                "ospf",
                "OSPFv3 information",
                true,
                &[
                    kw("interface", "Interface information", true, &[]),
                    kw("neighbor", "Neighbor list", true, &[]),
                ],
            ),
            kw(
                "protocols",
                "IPv6 routing protocol process parameters",
                true,
                &[],
            ),
            kw("route", "IPv6 routing table", true, &[]),
        ],
    ),
    kw(
        "interfaces",
        "Interface status and configuration",
        true,
        &[
            kw("status", "Display interface line status", true, &[]),
            kw("trunk", "Show interface trunk information", true, &[]),
        ],
    ),
    kw(
        "vlan",
        "VTP VLAN status",
        true,
        &[kw("brief", "VTP all VLAN status in brief", true, &[])],
    ),
    kw(
        "etherchannel",
        "EtherChannel information",
        true,
        &[kw(
            "summary",
            "One-line summary per channel-group",
            true,
            &[],
        )],
    ),
    kw("spanning-tree", "Spanning tree topology", true, &[]),
    kw("access-lists", "List access lists", true, &[]),
    kw("port-security", "Show secure port information", true, &[]),
    kw("version", "System hardware and software status", true, &[]),
];

const IF_IP_TREE: &[HelpNode] = &[
    kw(
        "address",
        "Set the IP address of an interface",
        false,
        &[arg(
            "A.B.C.D",
            "IP address",
            false,
            &[arg("A.B.C.D", "IP subnet mask", true, &[])],
        )],
    ),
    kw(
        "mtu",
        "Set IP Maximum Transmission Unit",
        false,
        &[arg("<68-9216>", "MTU (bytes)", true, &[])],
    ),
    kw(
        "helper-address",
        "Specify a destination address for UDP broadcasts (DHCP relay)",
        false,
        &[arg("A.B.C.D", "IP destination address", true, &[])],
    ),
    kw(
        "nat",
        "NAT interface commands",
        false,
        &[
            kw(
                "inside",
                "Inside interface for address translation",
                true,
                &[],
            ),
            kw(
                "outside",
                "Outside interface for address translation",
                true,
                &[],
            ),
        ],
    ),
    kw(
        "access-group",
        "Specify access control for packets",
        false,
        &[arg(
            "<1-99|WORD>",
            "IP access list number or name",
            false,
            &[
                kw("in", "Inbound packets", true, &[]),
                kw("out", "Outbound packets", true, &[]),
            ],
        )],
    ),
    kw(
        "ospf",
        "OSPF interface commands",
        false,
        &[
            kw(
                "network",
                "Network type",
                false,
                &[
                    kw(
                        "broadcast",
                        "Specify OSPF broadcast multi-access network",
                        true,
                        &[],
                    ),
                    kw(
                        "point-to-point",
                        "Specify OSPF point-to-point network",
                        true,
                        &[],
                    ),
                    kw("non-broadcast", "Specify OSPF NBMA network", true, &[]),
                ],
            ),
            kw(
                "hello-interval",
                "Time between HELLO packets",
                false,
                &[arg("<1-65535>", "Seconds", true, &[])],
            ),
            kw(
                "dead-interval",
                "Interval after which a neighbor is declared dead",
                false,
                &[arg("<1-65535>", "Seconds", true, &[])],
            ),
            kw(
                "cost",
                "Interface cost",
                false,
                &[arg("<1-65535>", "Cost", true, &[])],
            ),
            kw(
                "priority",
                "Router priority",
                false,
                &[arg("<0-255>", "Priority", true, &[])],
            ),
            arg(
                "<1-65535>",
                "Process ID (ip ospf <pid> area <area>)",
                false,
                &[kw(
                    "area",
                    "Set the OSPF area ID",
                    false,
                    &[arg("<0-4294967295>", "OSPF area ID", true, &[])],
                )],
            ),
        ],
    ),
];

const IF_IPV6_TREE: &[HelpNode] = &[
    kw("enable", "Enable IPv6 on interface", true, &[]),
    kw(
        "address",
        "Configure IPv6 address on interface",
        false,
        &[arg(
            "X:X:X:X::X/<0-128>",
            "IPv6 prefix or link-local address",
            true,
            &[
                kw("eui-64", "Use eui-64 interface identifier", true, &[]),
                kw("link-local", "Use link-local address", true, &[]),
            ],
        )],
    ),
    kw(
        "mtu",
        "Set IPv6 Maximum Transmission Unit",
        false,
        &[arg("<1280-9216>", "MTU (bytes)", true, &[])],
    ),
    kw(
        "ospf",
        "OSPFv3 interface commands",
        false,
        &[
            kw(
                "network",
                "Network type",
                false,
                &[
                    kw(
                        "broadcast",
                        "Specify OSPF broadcast multi-access network",
                        true,
                        &[],
                    ),
                    kw(
                        "point-to-point",
                        "Specify OSPF point-to-point network",
                        true,
                        &[],
                    ),
                    kw("non-broadcast", "Specify OSPF NBMA network", true, &[]),
                ],
            ),
            kw(
                "hello-interval",
                "Time between HELLO packets",
                false,
                &[arg("<1-65535>", "Seconds", true, &[])],
            ),
            kw(
                "dead-interval",
                "Interval after which a neighbor is declared dead",
                false,
                &[arg("<1-65535>", "Seconds", true, &[])],
            ),
            kw(
                "cost",
                "Interface cost",
                false,
                &[arg("<1-65535>", "Cost", true, &[])],
            ),
            kw(
                "priority",
                "Router priority",
                false,
                &[arg("<0-255>", "Priority", true, &[])],
            ),
            arg(
                "<1-65535>",
                "Process ID (ipv6 ospf <pid> area <area>)",
                false,
                &[kw(
                    "area",
                    "Set the OSPF area ID",
                    false,
                    &[arg("<0-4294967295>", "OSPF area ID", true, &[])],
                )],
            ),
        ],
    ),
];

const USER_EXEC_HELP: &[HelpNode] = &[
    kw("enable", "Turn on privileged commands", true, &[]),
    kw("show", "Show running system information", false, SHOW_TREE),
    kw(
        "ping",
        "Send echo messages",
        false,
        &[arg(
            "A.B.C.D|X:X::X",
            "Destination IPv4 or IPv6 address",
            true,
            &[],
        )],
    ),
    kw(
        "traceroute",
        "Trace route to destination",
        false,
        &[arg(
            "A.B.C.D|X:X::X",
            "Destination IPv4 or IPv6 address",
            true,
            &[],
        )],
    ),
    kw("exit", "Exit EXEC", true, &[]),
    kw("clear", "Clear terminal screen", true, &[]),
];

const PRIV_EXEC_HELP: &[HelpNode] = &[
    kw(
        "configure",
        "Enter configuration mode",
        false,
        &[kw("terminal", "Configure from the terminal", true, &[])],
    ),
    kw("show", "Show running system information", false, SHOW_TREE),
    kw(
        "copy",
        "Copy from one file to another",
        false,
        &[kw(
            "running-config",
            "Copy from current system configuration",
            false,
            &[kw(
                "startup-config",
                "Copy to startup configuration",
                true,
                &[],
            )],
        )],
    ),
    kw(
        "write",
        "Write running configuration to memory",
        true,
        &[kw("memory", "Write to NV memory", true, &[])],
    ),
    kw(
        "ping",
        "Send echo messages",
        false,
        &[arg(
            "A.B.C.D|X:X::X",
            "Destination IPv4 or IPv6 address",
            true,
            &[],
        )],
    ),
    kw(
        "traceroute",
        "Trace route to destination",
        false,
        &[arg(
            "A.B.C.D|X:X::X",
            "Destination IPv4 or IPv6 address",
            true,
            &[],
        )],
    ),
    kw("disable", "Turn off privileged commands", true, &[]),
    kw("clear", "Clear terminal screen", true, &[]),
];

const GLOBAL_CONFIG_HELP: &[HelpNode] = &[
    kw(
        "hostname",
        "Set system network name",
        false,
        &[arg("WORD", "This system's network name", true, &[])],
    ),
    kw(
        "interface",
        "Select an interface to configure",
        false,
        &[arg(
            "<if-name>",
            "GigabitEthernet0/0, FastEthernet0/1, Loopback0, Vlan10, Port-channel1",
            true,
            &[],
        )],
    ),
    kw(
        "ip",
        "Global IP configuration subcommands",
        false,
        &[
            kw(
                "route",
                "Establish static routes",
                false,
                &[arg(
                    "A.B.C.D",
                    "Destination prefix",
                    false,
                    &[arg(
                        "A.B.C.D",
                        "Destination prefix mask",
                        false,
                        &[arg(
                            "A.B.C.D",
                            "Forwarding router address (next-hop) or exit interface",
                            true,
                            &[arg(
                                "<1-255>",
                                "Distance metric for this route (AD)",
                                true,
                                &[],
                            )],
                        )],
                    )],
                )],
            ),
            kw(
                "dhcp",
                "Configure DHCP server and relay parameters",
                false,
                &[
                    kw(
                        "excluded-address",
                        "Prevent DHCP from assigning certain addresses",
                        false,
                        &[arg(
                            "A.B.C.D",
                            "Low IP address",
                            true,
                            &[arg("A.B.C.D", "High IP address", true, &[])],
                        )],
                    ),
                    kw(
                        "pool",
                        "Configure DHCP address pool",
                        false,
                        &[arg("WORD", "Pool name", true, &[])],
                    ),
                ],
            ),
            kw(
                "nat",
                "NAT configuration commands",
                false,
                &[kw(
                    "inside",
                    "Inside address translation",
                    false,
                    &[kw(
                        "source",
                        "Source address translation",
                        false,
                        &[kw(
                            "list",
                            "Specify access list describing local addresses",
                            false,
                            &[arg(
                                "<1-99|WORD>",
                                "Access list number or name",
                                false,
                                &[kw(
                                    "interface",
                                    "Specify interface for global address",
                                    false,
                                    &[arg(
                                        "<if-name>",
                                        "Outside interface (e.g. GigabitEthernet0/0)",
                                        false,
                                        &[kw(
                                            "overload",
                                            "Overload an address translation (PAT)",
                                            true,
                                            &[],
                                        )],
                                    )],
                                )],
                            )],
                        )],
                    )],
                )],
            ),
            kw(
                "access-list",
                "Named access-list",
                false,
                &[
                    kw(
                        "standard",
                        "Standard Access List",
                        false,
                        &[arg("WORD", "Access-list name", true, &[])],
                    ),
                    kw(
                        "extended",
                        "Extended Access List",
                        false,
                        &[arg("WORD", "Access-list name", true, &[])],
                    ),
                ],
            ),
            kw(
                "domain-name",
                "Define the default domain name",
                false,
                &[arg("WORD", "Default domain name", true, &[])],
            ),
        ],
    ),
    kw(
        "ipv6",
        "Global IPv6 configuration commands",
        false,
        &[
            kw("unicast-routing", "Enable unicast routing", true, &[]),
            kw(
                "route",
                "Configure static routes",
                false,
                &[arg(
                    "X:X:X:X::X/<0-128>",
                    "IPv6 destination prefix",
                    false,
                    &[arg(
                        "<if-name|X:X::X>",
                        "Exit interface or next-hop IPv6 address",
                        true,
                        &[arg(
                            "<X:X::X|1-255>",
                            "Next-hop IPv6 address or administrative distance",
                            true,
                            &[arg("<1-255>", "Administrative distance", true, &[])],
                        )],
                    )],
                )],
            ),
            kw(
                "router",
                "IPv6 Router configuration",
                false,
                &[kw(
                    "ospf",
                    "Open Shortest Path First (OSPFv3)",
                    false,
                    &[arg("<1-65535>", "Process ID", true, &[])],
                )],
            ),
        ],
    ),
    kw(
        "router",
        "Enable a routing process",
        false,
        &[kw(
            "ospf",
            "Open Shortest Path First (OSPF)",
            false,
            &[arg("<1-65535>", "Process ID", true, &[])],
        )],
    ),
    kw(
        "vlan",
        "Vlan commands",
        false,
        &[arg("<1-4094>", "ISL VLAN ID", true, &[])],
    ),
    kw(
        "spanning-tree",
        "Spanning Tree Subsystem",
        false,
        &[
            kw(
                "mode",
                "Spanning tree operating mode",
                false,
                &[
                    kw("pvst", "Per-Vlan spanning tree mode", true, &[]),
                    kw("rapid-pvst", "Per-Vlan rapid spanning tree mode", true, &[]),
                ],
            ),
            kw(
                "vlan",
                "VLAN Switch Spanning Tree",
                false,
                &[arg(
                    "<1-4094>",
                    "VLAN ID",
                    false,
                    &[
                        kw(
                            "priority",
                            "Set the bridge priority for the spanning tree",
                            false,
                            &[arg(
                                "<0-61440>",
                                "Bridge priority in increments of 4096",
                                true,
                                &[],
                            )],
                        ),
                        kw(
                            "root",
                            "Configure switch as root",
                            false,
                            &[
                                kw(
                                    "primary",
                                    "Configure this switch as primary root",
                                    true,
                                    &[],
                                ),
                                kw("secondary", "Configure switch as secondary root", true, &[]),
                            ],
                        ),
                    ],
                )],
            ),
        ],
    ),
    kw(
        "access-list",
        "Add an access list entry (standard numbered)",
        false,
        &[arg(
            "<1-99>",
            "IP standard access list",
            false,
            &[
                kw(
                    "permit",
                    "Specify packets to forward",
                    false,
                    &[arg(
                        "A.B.C.D",
                        "Address to match (or \"host <ip>\" / \"any\")",
                        true,
                        &[arg("A.B.C.D", "Wildcard bits", true, &[])],
                    )],
                ),
                kw(
                    "deny",
                    "Specify packets to reject",
                    false,
                    &[arg(
                        "A.B.C.D",
                        "Address to match (or \"host <ip>\" / \"any\")",
                        true,
                        &[arg("A.B.C.D", "Wildcard bits", true, &[])],
                    )],
                ),
            ],
        )],
    ),
    kw(
        "enable",
        "Modify enable password parameters",
        false,
        &[kw(
            "secret",
            "Assign the privileged level secret",
            false,
            &[arg("WORD", "The unencrypted secret", true, &[])],
        )],
    ),
    kw(
        "username",
        "Establish User Name Authentication",
        false,
        &[arg(
            "WORD",
            "User name",
            false,
            &[
                kw(
                    "secret",
                    "Specify the secret for the user",
                    false,
                    &[arg("WORD", "Secret password", true, &[])],
                ),
                kw(
                    "password",
                    "Specify the password for the user",
                    false,
                    &[arg("WORD", "Password", true, &[])],
                ),
            ],
        )],
    ),
    kw(
        "service",
        "Modify use of network based services",
        false,
        &[kw(
            "password-encryption",
            "Encrypt system passwords",
            true,
            &[],
        )],
    ),
    kw(
        "crypto",
        "Encryption module",
        false,
        &[kw(
            "key",
            "Long term key operations",
            false,
            &[kw(
                "generate",
                "Generate new keys",
                false,
                &[kw(
                    "rsa",
                    "Generate RSA keys",
                    true,
                    &[kw(
                        "modulus",
                        "Provide number of modulus bits on the command line",
                        false,
                        &[arg("<512-4096>", "Key modulus size (e.g. 2048)", true, &[])],
                    )],
                )],
            )],
        )],
    ),
    kw(
        "banner",
        "Define a login banner",
        false,
        &[kw(
            "motd",
            "Set Message of the Day banner",
            false,
            &[arg(
                "LINE",
                "c banner-text c (where c is a delimiting character)",
                true,
                &[],
            )],
        )],
    ),
    kw(
        "line",
        "Configure a terminal line",
        false,
        &[
            kw(
                "console",
                "Primary terminal line",
                false,
                &[arg("0", "First line number", true, &[])],
            ),
            kw(
                "vty",
                "Virtual terminal",
                false,
                &[arg(
                    "<0-15>",
                    "First line number",
                    true,
                    &[arg("<1-15>", "Last line number", true, &[])],
                )],
            ),
        ],
    ),
    kw("no", "Negate a command or set its defaults", false, &[]),
    kw("do", "To run exec commands in config mode", false, &[]),
    kw("exit", "Exit from configure mode", true, &[]),
    kw("end", "Exit from configure mode", true, &[]),
];

const IF_CONFIG_HELP: &[HelpNode] = &[
    kw(
        "ip",
        "Interface Internet Protocol config commands",
        false,
        IF_IP_TREE,
    ),
    kw(
        "ipv6",
        "Interface IPv6 config commands",
        false,
        IF_IPV6_TREE,
    ),
    kw("shutdown", "Shutdown the selected interface", true, &[]),
    kw("no", "Negate a command (e.g. no shutdown)", false, &[]),
    kw(
        "description",
        "Interface specific description",
        false,
        &[arg(
            "LINE",
            "Up to 240 characters describing this interface",
            true,
            &[],
        )],
    ),
    kw(
        "switchport",
        "Set switching mode characteristics",
        false,
        &[
            kw(
                "mode",
                "Set trunking mode of the interface",
                false,
                &[
                    kw(
                        "access",
                        "Set trunking mode to ACCESS unconditionally",
                        true,
                        &[],
                    ),
                    kw(
                        "trunk",
                        "Set trunking mode to TRUNK unconditionally",
                        true,
                        &[],
                    ),
                ],
            ),
            kw(
                "access",
                "Set access mode characteristics of the interface",
                false,
                &[kw(
                    "vlan",
                    "Set VLAN when interface is in access mode",
                    false,
                    &[arg("<1-4094>", "VLAN ID of the VLAN", true, &[])],
                )],
            ),
            kw(
                "trunk",
                "Set trunking characteristics of the interface",
                false,
                &[
                    kw(
                        "native",
                        "Set trunking native characteristics when interface is in trunking mode",
                        false,
                        &[kw(
                            "vlan",
                            "Set native VLAN when interface is in trunking mode",
                            false,
                            &[arg("<1-4094>", "VLAN ID of the native VLAN", true, &[])],
                        )],
                    ),
                    kw(
                        "allowed",
                        "Set allowed VLAN characteristics when interface is in trunking mode",
                        false,
                        &[kw(
                            "vlan",
                            "Set allowed VLANs when interface is in trunking mode",
                            false,
                            &[
                                kw("all", "All VLANs", true, &[]),
                                kw(
                                    "add",
                                    "Add VLANs to the current list",
                                    false,
                                    &[arg("WORD", "VLAN list (e.g. 10,20-30)", true, &[])],
                                ),
                                kw(
                                    "remove",
                                    "Remove VLANs from the current list",
                                    false,
                                    &[arg("WORD", "VLAN list (e.g. 10,20)", true, &[])],
                                ),
                                arg("WORD", "VLAN IDs (e.g. 10,20,99)", true, &[]),
                            ],
                        )],
                    ),
                    kw(
                        "encapsulation",
                        "Set trunking encapsulation",
                        false,
                        &[kw(
                            "dot1q",
                            "Interface uses only 802.1q trunking encapsulation",
                            true,
                            &[],
                        )],
                    ),
                ],
            ),
            kw(
                "port-security",
                "Security related command",
                true,
                &[
                    kw(
                        "maximum",
                        "Max secure addresses",
                        false,
                        &[arg("<1-132>", "Maximum addresses", true, &[])],
                    ),
                    kw(
                        "violation",
                        "Security violation mode",
                        false,
                        &[
                            kw("shutdown", "Security violation shutdown mode", true, &[]),
                            kw("restrict", "Security violation restrict mode", true, &[]),
                            kw("protect", "Security violation protect mode", true, &[]),
                        ],
                    ),
                    kw(
                        "mac-address",
                        "Secure mac address",
                        false,
                        &[kw(
                            "sticky",
                            "Configure dynamic secure addresses as sticky",
                            true,
                            &[],
                        )],
                    ),
                ],
            ),
        ],
    ),
    kw(
        "spanning-tree",
        "Spanning Tree Subsystem",
        false,
        &[
            kw(
                "portfast",
                "Enable an interface to move directly to forwarding on link up",
                true,
                &[],
            ),
            kw(
                "bpduguard",
                "Don't accept BPDUs on this interface",
                true,
                &[
                    kw("enable", "Enable BPDU guard for this interface", true, &[]),
                    kw(
                        "disable",
                        "Disable BPDU guard for this interface",
                        true,
                        &[],
                    ),
                ],
            ),
        ],
    ),
    kw(
        "channel-group",
        "Etherchannel/port bundling configuration",
        false,
        &[arg(
            "<1-48>",
            "Channel group number",
            false,
            &[kw(
                "mode",
                "Etherchannel Mode of the interface",
                false,
                &[
                    kw("active", "Enable LACP unconditionally", true, &[]),
                    kw(
                        "passive",
                        "Enable LACP only if a LACP device is detected",
                        true,
                        &[],
                    ),
                    kw("desirable", "Enable PAgP unconditionally", true, &[]),
                    kw(
                        "auto",
                        "Enable PAgP only if a PAgP device is detected",
                        true,
                        &[],
                    ),
                    kw("on", "Enable Etherchannel only", true, &[]),
                ],
            )],
        )],
    ),
    kw("do", "Run exec commands", false, &[]),
    kw("exit", "Exit from interface configuration mode", true, &[]),
    kw("end", "Exit to privileged EXEC", true, &[]),
];

const SUBIF_CONFIG_HELP: &[HelpNode] = &[
    kw(
        "encapsulation",
        "Set encapsulation type for an interface",
        false,
        &[kw(
            "dot1Q",
            "IEEE 802.1Q Virtual LAN",
            false,
            &[arg("<1-4094>", "IEEE 802.1Q VLAN ID", true, &[])],
        )],
    ),
    kw(
        "ip",
        "Interface Internet Protocol config commands",
        false,
        IF_IP_TREE,
    ),
    kw(
        "ipv6",
        "Interface IPv6 config commands",
        false,
        IF_IPV6_TREE,
    ),
    kw(
        "description",
        "Interface specific description",
        false,
        &[arg("LINE", "Description text", true, &[])],
    ),
    kw("shutdown", "Shutdown the subinterface", true, &[]),
    kw("no", "Negate a command", false, &[]),
    kw("do", "Run exec commands", false, &[]),
    kw(
        "exit",
        "Exit from subinterface configuration mode",
        true,
        &[],
    ),
    kw("end", "Exit to privileged EXEC", true, &[]),
];

const ROUTER_OSPF_HELP: &[HelpNode] = &[
    kw(
        "network",
        "Enable routing on an IP network",
        false,
        &[arg(
            "A.B.C.D",
            "Network number",
            false,
            &[arg(
                "A.B.C.D",
                "OSPF wild card bits",
                false,
                &[kw(
                    "area",
                    "Set the OSPF area ID",
                    false,
                    &[arg("<0-4294967295>", "OSPF area ID", true, &[])],
                )],
            )],
        )],
    ),
    kw(
        "router-id",
        "router-id for this OSPF process",
        false,
        &[arg(
            "A.B.C.D",
            "OSPF router-id in IP address format",
            true,
            &[],
        )],
    ),
    kw(
        "passive-interface",
        "Suppress routing updates on an interface",
        false,
        &[arg(
            "<if-name>",
            "Interface name (e.g. GigabitEthernet0/1)",
            true,
            &[],
        )],
    ),
    kw(
        "auto-cost",
        "Calculate OSPF interface cost according to bandwidth",
        false,
        &[kw(
            "reference-bandwidth",
            "Use reference bandwidth method to assign OSPF cost",
            false,
            &[arg(
                "<1-4294967>",
                "The reference bandwidth in terms of Mbits per second",
                true,
                &[],
            )],
        )],
    ),
    kw("no", "Negate a command", false, &[]),
    kw("do", "Run exec commands", false, &[]),
    kw(
        "exit",
        "Exit from routing protocol configuration mode",
        true,
        &[],
    ),
    kw("end", "Exit to privileged EXEC", true, &[]),
];

const ROUTER_OSPFV3_HELP: &[HelpNode] = &[
    kw(
        "router-id",
        "router-id for this OSPFv3 process",
        false,
        &[arg(
            "A.B.C.D",
            "OSPFv3 router-id in IPv4 address format",
            true,
            &[],
        )],
    ),
    kw(
        "passive-interface",
        "Suppress routing updates on an interface",
        false,
        &[arg(
            "<if-name>",
            "Interface name (e.g. GigabitEthernet0/1)",
            true,
            &[],
        )],
    ),
    kw(
        "auto-cost",
        "Calculate OSPF interface cost according to bandwidth",
        false,
        &[kw(
            "reference-bandwidth",
            "Use reference bandwidth method to assign OSPF cost",
            false,
            &[arg(
                "<1-4294967>",
                "The reference bandwidth in terms of Mbits per second",
                true,
                &[],
            )],
        )],
    ),
    kw("no", "Negate a command", false, &[]),
    kw("do", "Run exec commands", false, &[]),
    kw(
        "exit",
        "Exit from OSPFv3 router configuration mode",
        true,
        &[],
    ),
    kw("end", "Exit to privileged EXEC", true, &[]),
];

const VLAN_CONFIG_HELP: &[HelpNode] = &[
    kw(
        "name",
        "Ascii name of the VLAN",
        false,
        &[arg("WORD", "The ascii name for the VLAN", true, &[])],
    ),
    kw("no", "Negate a command", false, &[]),
    kw("exit", "Apply changes and exit VLAN mode", true, &[]),
    kw("end", "Exit to privileged EXEC", true, &[]),
];

const LINE_CONFIG_HELP: &[HelpNode] = &[
    kw(
        "login",
        "Enable password checking",
        true,
        &[kw("local", "Local password checking", true, &[])],
    ),
    kw(
        "password",
        "Set a password",
        false,
        &[arg("WORD", "The unencrypted password", true, &[])],
    ),
    kw(
        "transport",
        "Define transport protocols for line",
        false,
        &[kw(
            "input",
            "Define which protocols to use when connecting to the terminal server",
            false,
            &[
                kw("ssh", "TCP/IP SSH protocol", true, &[]),
                kw("telnet", "TCP/IP Telnet protocol", true, &[]),
                kw("all", "All protocols", true, &[]),
                kw("none", "No protocols", true, &[]),
            ],
        )],
    ),
    kw("no", "Negate a command", false, &[]),
    kw("exit", "Exit from line configuration mode", true, &[]),
    kw("end", "Exit to privileged EXEC", true, &[]),
];

const STD_NACL_HELP: &[HelpNode] = &[
    kw(
        "permit",
        "Specify packets to forward",
        false,
        &[arg(
            "A.B.C.D",
            "Source address (or \"host <ip>\" / \"any\")",
            true,
            &[arg("A.B.C.D", "Wildcard bits", true, &[])],
        )],
    ),
    kw(
        "deny",
        "Specify packets to reject",
        false,
        &[arg(
            "A.B.C.D",
            "Source address (or \"host <ip>\" / \"any\")",
            true,
            &[arg("A.B.C.D", "Wildcard bits", true, &[])],
        )],
    ),
    kw("no", "Delete an entry (e.g. no 10)", false, &[]),
    kw(
        "exit",
        "Exit from access-list configuration mode",
        true,
        &[],
    ),
    kw("end", "Exit to privileged EXEC", true, &[]),
];

const EXT_NACL_HELP: &[HelpNode] = &[
    kw(
        "permit",
        "Specify packets to forward",
        false,
        &[arg(
            "ip|tcp|udp|icmp",
            "Protocol (ip, tcp, udp, icmp)",
            false,
            &[arg(
                "<src>",
                "Source: A.B.C.D <wildcard> | host A.B.C.D | any",
                false,
                &[arg(
                    "<dst>",
                    "Destination: A.B.C.D <wildcard> | host A.B.C.D | any [eq <port>]",
                    true,
                    &[],
                )],
            )],
        )],
    ),
    kw(
        "deny",
        "Specify packets to reject",
        false,
        &[arg(
            "ip|tcp|udp|icmp",
            "Protocol (ip, tcp, udp, icmp)",
            false,
            &[arg(
                "<src>",
                "Source: A.B.C.D <wildcard> | host A.B.C.D | any",
                false,
                &[arg(
                    "<dst>",
                    "Destination: A.B.C.D <wildcard> | host A.B.C.D | any [eq <port>]",
                    true,
                    &[],
                )],
            )],
        )],
    ),
    kw("no", "Delete an entry (e.g. no 10)", false, &[]),
    kw(
        "exit",
        "Exit from access-list configuration mode",
        true,
        &[],
    ),
    kw("end", "Exit to privileged EXEC", true, &[]),
];

const DHCP_CONFIG_HELP: &[HelpNode] = &[
    kw(
        "network",
        "Network number and mask",
        false,
        &[arg(
            "A.B.C.D",
            "Network number",
            false,
            &[arg("A.B.C.D", "Network mask", true, &[])],
        )],
    ),
    kw(
        "default-router",
        "Default routers",
        false,
        &[arg("A.B.C.D", "Router's IP address", true, &[])],
    ),
    kw(
        "dns-server",
        "DNS servers",
        false,
        &[arg("A.B.C.D", "Server's IP address", true, &[])],
    ),
    kw("no", "Negate a command", false, &[]),
    kw("exit", "Exit from DHCP pool configuration mode", true, &[]),
    kw("end", "Exit to privileged EXEC", true, &[]),
];

pub fn mode_help(mode: CliMode) -> &'static [HelpNode] {
    match mode {
        CliMode::UserExec => USER_EXEC_HELP,
        CliMode::PrivExec => PRIV_EXEC_HELP,
        CliMode::GlobalConfig => GLOBAL_CONFIG_HELP,
        CliMode::IfConfig => IF_CONFIG_HELP,
        CliMode::SubifConfig => SUBIF_CONFIG_HELP,
        CliMode::RouterOspf => ROUTER_OSPF_HELP,
        CliMode::RouterOspfv3 => ROUTER_OSPFV3_HELP,
        CliMode::VlanConfig => VLAN_CONFIG_HELP,
        CliMode::LineConfig => LINE_CONFIG_HELP,
        CliMode::StdNacl => STD_NACL_HELP,
        CliMode::ExtNacl => EXT_NACL_HELP,
        CliMode::DhcpConfig => DHCP_CONFIG_HELP,
    }
}

#[derive(Debug, Clone, Copy)]
pub struct WalkResult {
    pub nodes: &'static [HelpNode],
    pub can_cr: bool,
    pub unrecognized: bool,
}

pub fn walk_help_tree(mode: CliMode, committed: &[&str]) -> WalkResult {
    let mut start_nodes = mode_help(mode);
    let mut tokens = committed;
    let mut negated = false;

    if mode != CliMode::UserExec && mode != CliMode::PrivExec {
        if tokens.first().is_some_and(|t| t.eq_ignore_ascii_case("do")) {
            start_nodes = mode_help(CliMode::PrivExec);
            tokens = &tokens[1..];
        } else if tokens.first().is_some_and(|t| t.eq_ignore_ascii_case("no")) {
            negated = true;
            tokens = &tokens[1..];
        }
    }

    let mut current_nodes = start_nodes;
    let mut can_cr = false;

    for &raw_tok in tokens {
        let low = raw_tok.to_ascii_lowercase();
        let exact = current_nodes
            .iter()
            .find(|n| !n.arg && n.kw.to_ascii_lowercase() == low);
        let prefix_matches: Vec<&HelpNode> = match exact {
            Some(node) => vec![node],
            None => current_nodes
                .iter()
                .filter(|n| !n.arg && n.kw.to_ascii_lowercase().starts_with(&low))
                .collect(),
        };

        if prefix_matches.len() == 1 {
            let node = prefix_matches[0];
            current_nodes = node.next;
            can_cr = node.cr
                || (negated && !current_nodes.is_empty() && current_nodes.iter().all(|c| c.arg));
            continue;
        }

        if let Some(arg_node) = current_nodes.iter().find(|n| n.arg) {
            current_nodes = arg_node.next;
            can_cr = arg_node.cr;
            continue;
        }

        return WalkResult {
            nodes: &[],
            can_cr: false,
            unrecognized: true,
        };
    }

    WalkResult {
        nodes: current_nodes,
        can_cr,
        unrecognized: false,
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AutocompleteResult {
    pub completed: String,
    pub suggestions: Vec<String>,
}

pub fn autocomplete_command(
    network: &NetworkState,
    device_id: &str,
    partial: &str,
) -> AutocompleteResult {
    let Some(device) = network.devices.get(device_id) else {
        return AutocompleteResult {
            completed: partial.to_string(),
            suggestions: Vec::new(),
        };
    };

    let trimmed_start = partial.trim_start();
    if device.role == DeviceRole::Pc {
        const PC_CMDS: &[&str] = &["ipconfig", "ping", "tracert", "arp", "help", "clear"];
        let parts: Vec<&str> = trimmed_start.split_whitespace().collect();
        if parts.len() <= 1 {
            let head = parts.first().copied().unwrap_or("").to_ascii_lowercase();
            let matches: Vec<String> = PC_CMDS
                .iter()
                .filter(|c| c.starts_with(&head))
                .map(|s| (*s).to_string())
                .collect();
            if matches.len() == 1 {
                return AutocompleteResult {
                    completed: format!("{} ", matches[0]),
                    suggestions: Vec::new(),
                };
            }
            return AutocompleteResult {
                completed: partial.to_string(),
                suggestions: matches,
            };
        }
        return AutocompleteResult {
            completed: partial.to_string(),
            suggestions: Vec::new(),
        };
    }

    let trailing_space = partial.ends_with(' ');
    let parts: Vec<&str> = if trimmed_start.is_empty() {
        Vec::new()
    } else {
        trimmed_start.split_whitespace().collect()
    };
    let (committed, current) = if trailing_space {
        (parts.as_slice(), String::new())
    } else if let Some((last, rest)) = parts.split_last() {
        (rest, last.to_ascii_lowercase())
    } else {
        (&[][..], String::new())
    };

    let walked = walk_help_tree(device.cli_mode, committed);
    if walked.unrecognized {
        return AutocompleteResult {
            completed: partial.to_string(),
            suggestions: Vec::new(),
        };
    }

    let kw_matches: Vec<String> = walked
        .nodes
        .iter()
        .filter(|n| !n.arg && n.kw.to_ascii_lowercase().starts_with(&current))
        .map(|n| n.kw.to_string())
        .collect();

    if kw_matches.len() == 1 && !trailing_space {
        let prefix = if committed.is_empty() {
            String::new()
        } else {
            format!("{} ", committed.join(" "))
        };
        return AutocompleteResult {
            completed: format!("{prefix}{} ", kw_matches[0]),
            suggestions: Vec::new(),
        };
    }

    AutocompleteResult {
        completed: partial.to_string(),
        suggestions: kw_matches,
    }
}

pub fn render_help(device: &DeviceState, raw_before_question: &str) -> Vec<String> {
    let trailing_space = raw_before_question.is_empty()
        || raw_before_question
            .chars()
            .last()
            .is_some_and(char::is_whitespace);
    let trimmed = raw_before_question.trim();
    let parts: Vec<&str> = if trimmed.is_empty() {
        Vec::new()
    } else {
        trimmed.split_whitespace().collect()
    };
    let (committed, partial) = if trailing_space {
        (parts.as_slice(), String::new())
    } else if let Some((last, rest)) = parts.split_last() {
        (rest, last.to_ascii_lowercase())
    } else {
        (&[][..], String::new())
    };

    let walked = walk_help_tree(device.cli_mode, committed);
    if walked.unrecognized {
        return vec!["% Unrecognized command".to_string()];
    }

    if partial.is_empty() {
        let mut lines: Vec<String> = walked
            .nodes
            .iter()
            .map(|n| format!("  {:<18} {}", n.kw, n.desc))
            .collect();
        if walked.can_cr || lines.is_empty() {
            lines.push("  <cr>".to_string());
        }
        return lines;
    }

    let kw_matches: Vec<&HelpNode> = walked
        .nodes
        .iter()
        .filter(|n| !n.arg && n.kw.to_ascii_lowercase().starts_with(&partial))
        .collect();
    if !kw_matches.is_empty() {
        return kw_matches
            .into_iter()
            .map(|n| format!("  {:<18} {}", n.kw, n.desc))
            .collect();
    }

    let arg_nodes: Vec<&HelpNode> = walked.nodes.iter().filter(|n| n.arg).collect();
    if !arg_nodes.is_empty() {
        return arg_nodes
            .into_iter()
            .map(|n| format!("  {:<18} {}", n.kw, n.desc))
            .collect();
    }

    vec!["% Unrecognized command".to_string()]
}
