use ccna_core::quizgen::GenerateContext;

use super::static_case::{CaseSource, DynamicCase, StaticCaseGenerator, StaticCaseSpec};

const ACL_WRONG_POOL: &[&str] = &[
    "deny - dropped by the implicit deny at the end",
    "permit - allowed by default when no explicit rule matches",
    "no match - ACLs do not apply to this traffic",
    "permit only on the inbound direction",
    "deny - blocked unless return traffic is explicitly permitted first",
];

const ACL_STATIC_CASES: &[StaticCaseSpec] = &[
    StaticCaseSpec {
        stem: "The interface applies this ACL to a source 10.0.0.55 to 8.8.8.8:\n1. permit ip 10.0.0.0 0.0.0.255 any\n2. deny ip any any\nWhat happens to the packet?",
        correct: "permit - matches the first ACE",
        wrong: ACL_WRONG_POOL,
        explanation:
            "Late processor ACE order matters: 10.0.0.55 is within 10.0.0.0/24, so the first ACE permits it and the deny is never evaluated.",
    },
    StaticCaseSpec {
        stem: "The interface applies this ACL to a source 10.0.0.8 to 8.8.8.8:\n1. deny ip host 10.0.0.7 any\n2. permit ip any any\nWhat happens to the packet?",
        correct: "permit - the deny only blocks 10.0.0.7",
        wrong: ACL_WRONG_POOL,
        explanation:
            "The explicit deny targets only host 10.0.0.7; any other source falls through to the permit any any.",
    },
    StaticCaseSpec {
        stem: "The interface applies this ACL to a TCP to 192.168.1.10 port 23:\n1. deny tcp any host 192.168.1.10 eq 22\n2. permit ip any any\nWhat happens to the packet?",
        correct: "permit - only SSH (22) is denied",
        wrong: ACL_WRONG_POOL,
        explanation:
            "The deny matches port 22 only; the Telnet packet to port 23 is matched by the trailing permit ip any any and allowed.",
    },
    StaticCaseSpec {
        stem: "The interface applies this ACL to a new TCP SYN from outside:\n1. permit tcp any any established\n2. deny tcp any any\n3. permit ip any any\nWhat happens to the packet?",
        correct: "deny - a fresh TCP session is not established",
        wrong: ACL_WRONG_POOL,
        explanation:
            "Without the ACK bit set, the packet is not considered established and falls through the \"established\" ACE, so the deny tcp any any blocks it.",
    },
    StaticCaseSpec {
        stem: "The interface applies this ACL to a source 172.16.30.5 to 1.1.1.1:\n1. permit ip 172.16.10.0 0.0.0.255 any\n2. permit ip 172.16.20.0 0.0.0.255 any\nWhat happens to the packet?",
        correct: "deny - dropped by the implicit deny at the end",
        wrong: ACL_WRONG_POOL,
        explanation:
            "Every Cisco ACL ends with an implicit deny ip any any; since 172.16.30.5 matches neither /24 permit, it is dropped.",
    },
    StaticCaseSpec {
        stem: "The interface applies this ACL to a TCP zone transfer to 10.0.0.53 port 53:\n1. deny udp any any eq 53\n2. permit ip any any\nWhat happens to the packet?",
        correct: "permit - only UDP port 53 is denied",
        wrong: ACL_WRONG_POOL,
        explanation:
            "The first ACE specifies protocol UDP; a TCP packet to port 53 does not match it and is permitted by permit ip any any.",
    },
    StaticCaseSpec {
        stem: "The interface applies this ACL to a source 192.168.1.200 to 10.0.0.1:\n1. deny ip 192.168.1.0 0.0.0.255 any\n2. permit ip 192.168.1.128 0.0.0.127 any\nWhat happens to the packet?",
        correct: "deny - the broader /24 deny is evaluated first",
        wrong: ACL_WRONG_POOL,
        explanation:
            "ACLs are evaluated top-down and first-match wins: 192.168.1.200 matches the /24 deny in line 1 before reaching the /25 permit in line 2.",
    },
    StaticCaseSpec {
        stem: "The interface applies this ACL to a ICMP echo request (ping) from 10.0.0.10:\n1. permit icmp any any echo-reply\n2. deny icmp any any\nWhat happens to the packet?",
        correct: "deny - only echo-reply is permitted, not echo request",
        wrong: ACL_WRONG_POOL,
        explanation:
            "Line 1 only matches echo-reply packets; an outbound or inbound echo request falls through to line 2 (deny icmp any any).",
    },
];

pub const ACL_EVALUATION_GENERATOR: StaticCaseGenerator = StaticCaseGenerator {
    id: "gen-acl-evaluation",
    min_difficulty: 3,
    max_difficulty: 5,
    tags: &["acl", "security", "d5"],
    option_count: 4,
    cases: CaseSource::Static(ACL_STATIC_CASES),
};

fn strings(slice: &[&str]) -> Vec<String> {
    slice.iter().map(|&s| s.to_string()).collect()
}

fn build_port_security_cases(ctx: &mut GenerateContext<'_>) -> Vec<DynamicCase> {
    let max = *ctx
        .rng
        .pick(&[1, 2, 3, 4])
        .expect("non-empty port-security max choices");
    vec![
        DynamicCase {
            stem: format!(
                "A switchport has port security with maximum {max} and no explicit violation action configured. A MAC address above the maximum is seen on it. What happens?"
            ),
            correct: "The port is disabled and moves to the error-disabled state".to_string(),
            wrong: strings(&[
                "The switch learns the extra MAC and keeps forwarding",
                "The extra MAC is dropped and the port stays up",
                "The port is placed in the STP blocking state",
            ]),
            explanation: "With no violation action configured the default is shutdown, so the port is disabled and reported as error-disabled.".to_string(),
        },
        DynamicCase {
            stem: format!(
                "A switchport is configured with port security maximum {max} and violation mode restrict. What happens when {} different MAC addresses are seen on the port?",
                max + 1
            ),
            correct: "Frames from the extra MACs are dropped and the port stays up, while the violation counter increments".to_string(),
            wrong: strings(&[
                "The port is disabled and moves to the error-disabled state",
                "The switch learns the extra MACs and keeps forwarding all traffic",
                "The extra MACs are forwarded but the port is placed in STP blocking",
            ]),
            explanation: "In restrict mode the switch drops frames from the offending MAC addresses, increments the violation counter and traps, but leaves the port operational.".to_string(),
        },
        DynamicCase {
            stem: format!(
                "A switchport is configured with port security maximum {max} and violation mode protect. What happens when {} different MAC addresses are seen on the port?",
                max + 1
            ),
            correct: "Frames from the unknown MACs are dropped silently and the port stays up".to_string(),
            wrong: strings(&[
                "The port is disabled and moves to the error-disabled state",
                "The switch traps, increments the counter and disables the port",
                "The extra MACs are learned and forwarded normally",
            ]),
            explanation: "Protect is the quietest mode: unknown addresses are dropped without a trap or counter increment, and the port stays up.".to_string(),
        },
        DynamicCase {
            stem: "What is the behaviour of port security with the sticky option on an access port?".to_string(),
            correct: "The switch learns the source MAC addresses dynamically and saves them in the running configuration".to_string(),
            wrong: strings(&[
                "The port only allows static MAC addresses configured manually",
                "The port stops learning after the first violation",
                "The learned addresses are stored in the startup configuration only",
            ]),
            explanation: "Sticky turns dynamic learning on and writes the learned MACs into the running configuration. They are still lost on reload unless you save running-config to startup-config.".to_string(),
        },
        DynamicCase {
            stem: "An access port goes into the error-disabled state after a port security violation. What brings it back without manual intervention?".to_string(),
            correct: "errdisable recovery configured for the cause and governed by errdisable recovery interval".to_string(),
            wrong: strings(&[
                "Rebooting the switch",
                "Waiting for the STP topology change",
                "Clearing the MAC address table",
            ]),
            explanation: "Error-disabled ports recover automatically only when errdisable recovery is enabled for that cause (such as psecure-violation) and the timer set by errdisable recovery interval expires (300 seconds by default), or manually with shutdown and no shutdown on the interface.".to_string(),
        },
        DynamicCase {
            stem: format!(
                "Port security is enabled on a switchport with maximum {max}. Which address count does the switch actually enforce on that port?"
            ),
            correct: format!("{max} learned or static MAC addresses at a time"),
            wrong: vec![
                "1 MAC address, regardless of the configured maximum".to_string(),
                format!("{} MAC addresses, to keep one slot free for management", max + 1),
                "As many MAC addresses as the CAM table can hold".to_string(),
            ],
            explanation: "The maximum is the exact cap: once that many unique addresses are learned, the next one is a violation and triggers the configured action.".to_string(),
        },
    ]
}

pub const PORT_SECURITY_GENERATOR: StaticCaseGenerator = StaticCaseGenerator {
    id: "gen-port-security",
    min_difficulty: 2,
    max_difficulty: 3,
    tags: &["port-security", "switch", "d5"],
    option_count: 4,
    cases: CaseSource::Dynamic(build_port_security_cases),
};

const VLAN_HOPPING_CASES: &[StaticCaseSpec] = &[
    StaticCaseSpec {
        stem: "The native VLAN is 1 by default. Why must both ends of an 802.1Q trunk use the same native VLAN?",
        correct:
            "Otherwise untagged frames leak into the wrong native VLAN on plain 802.1Q, while PVST+ blocks mismatched VLANs",
        wrong: &[
            "The native VLAN can differ freely because untagged frames still carry a VLAN ID",
            "The native VLAN must be a VLAN that no other port uses",
            "The native VLAN must be the lowest VLAN number on the switch",
        ],
        explanation:
            "Native VLAN frames cross the trunk untagged, so plain 802.1Q assigns them to the receiving switch\u{2019}s own native VLAN (a cross-VLAN leak). Cisco PVST+ detects a PVID inconsistency and blocks the affected VLANs, while CDP logs mismatch warnings.",
    },
    StaticCaseSpec {
        stem: "Why does the native VLAN become a security concern?",
        correct:
            "An attacker on the native VLAN can send double-tagged frames (outer native VLAN tag + inner target VLAN tag) to reach another VLAN",
        wrong: &[
            "It allows a host to change its own IP address",
            "It disables MAC address security on the native VLAN",
            "It makes the trunk encrypt traffic on the native VLAN only",
        ],
        explanation:
            "If user access ports share the trunk\u{2019}s native VLAN (such as VLAN 1), an attacker can send a frame with two 802.1Q tags: an outer native VLAN tag and an inner target VLAN tag. The first switch strips the outer tag and forwards the inner tag across the trunk into the target VLAN. The fix is an unused native VLAN, shutting unused ports, and tagging the native VLAN where supported.",
    },
    StaticCaseSpec {
        stem: "Which configuration change best reduces the risk of VLAN hopping on a trunk?",
        correct:
            "Use an unused native VLAN, shut unused ports and enable the VLAN tagging protection",
        wrong: &[
            "Enable port security with a maximum of 1 on the trunk",
            "Change the native VLAN to VLAN 1 and allow it on all access ports",
            "Disable STP on the trunk so no port is ever blocked",
        ],
        explanation:
            "Native VLAN, unused port shutdown and tagging protection (where the platform supports it, such as MAC hardening) are the standard VLAN hopping mitigations.",
    },
    StaticCaseSpec {
        stem: "A frame arrives on a trunk port with two 802.1Q tags. What does this indicate?",
        correct: "A double-tagging attempt, since a normal trunk carries at most one tag",
        wrong: &[
            "A QinQ service carrying two customer VLANs",
            "An STP topology change notification",
            "A malformed ARP request that should be ignored",
        ],
        explanation:
            "A standard 802.1Q trunk adds one tag. Two stacked tags are the double-tagging technique used to hop between VLANs.",
    },
    StaticCaseSpec {
        stem: "What does the extended-range VLAN range (1006 to 4094) mainly require?",
        correct:
            "VTP mode transparent (or VTPv3), because VTPv1/v2 only propagate normal-range VLANs",
        wrong: &[
            "Nothing, VTPv1/v2 propagate extended VLANs automatically",
            "A license upgrade on the switch",
            "Disabling STP on the VLANs in that range",
        ],
        explanation:
            "Extended-range VLANs (1006-4094) are stored in the running configuration rather than vlan.dat and require VTP transparent mode (or VTPv3).",
    },
    StaticCaseSpec {
        stem: "A trunk has native VLAN 10 on one switch and native VLAN 20 on the other while running PVST+. What does PVST+ do when it detects the mismatch?",
        correct:
            "It detects a PVID inconsistency and blocks the mismatched VLANs on the trunk until both ends match",
        wrong: &[
            "It automatically rewrites both switches to use VLAN 10 as native",
            "It falls back to VLAN 1 for untagged traffic without logging anything",
            "It disables the entire trunk link permanently",
        ],
        explanation:
            "PVST+ sends per-VLAN BPDUs carrying the VLAN ID; when a native VLAN mismatch is detected, it places the affected VLANs into a PVID-inconsistent (blocked) state to prevent cross-VLAN loops.",
    },
    StaticCaseSpec {
        stem: "Which command shows which VLANs are allowed on a trunk and which one is native?",
        correct: "show interfaces trunk",
        wrong: &[
            "show vlan brief",
            "show ip interface brief",
            "show spanning-tree summary",
        ],
        explanation:
            "show interfaces trunk lists the allowed VLANs and the native VLAN for that trunk, and show vlan brief does not.",
    },
];

pub const VLAN_HOPPING_GENERATOR: StaticCaseGenerator = StaticCaseGenerator {
    id: "gen-vlan-hopping",
    min_difficulty: 4,
    max_difficulty: 5,
    tags: &["acl", "vlan", "security", "d5"],
    option_count: 4,
    cases: CaseSource::Static(VLAN_HOPPING_CASES),
};
