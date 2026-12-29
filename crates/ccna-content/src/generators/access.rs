use super::static_case::{CaseSource, StaticCaseGenerator, StaticCaseSpec};

const STP_COST_CASES: &[StaticCaseSpec] = &[
    StaticCaseSpec {
        stem: "What is the IEEE 802.1D (short) STP path cost of a 10 Mbps Ethernet interface?",
        correct: "100",
        wrong: &["19", "4", "2"],
        explanation:
            "In the classic 802.1D short path cost table, a 10 Mbps link has a cost of 100.",
    },
    StaticCaseSpec {
        stem: "What is the IEEE 802.1D (short) STP path cost of a 100 Mbps FastEthernet interface?",
        correct: "19",
        wrong: &["100", "4", "2"],
        explanation:
            "In the classic 802.1D table, 100 Mbps (FastEthernet) has a path cost of 19.",
    },
    StaticCaseSpec {
        stem: "What is the IEEE 802.1D (short) STP path cost of a 1 Gbps GigabitEthernet interface?",
        correct: "4",
        wrong: &["19", "2", "100"],
        explanation:
            "In the classic 802.1D table, 1 Gbps (GigabitEthernet) has a path cost of 4.",
    },
    StaticCaseSpec {
        stem: "What is the IEEE 802.1D (short) STP path cost of a 10 Gbps TenGigabitEthernet interface?",
        correct: "2",
        wrong: &["4", "19", "1"],
        explanation: "In the classic 802.1D table, 10 Gbps has a path cost of 2.",
    },
    StaticCaseSpec {
        stem: "A switch reaches the root bridge across two consecutive 1 Gbps links. What is its total 802.1D root path cost?",
        correct: "8",
        wrong: &["4", "19", "23"],
        explanation:
            "Each 1 Gbps link has an 802.1D cost of 4, so two hops in series add up to 4 + 4 = 8.",
    },
    StaticCaseSpec {
        stem: "A switch reaches the root bridge over one 100 Mbps link and one 1 Gbps link. What is its total 802.1D root path cost?",
        correct: "23",
        wrong: &["19", "4", "104"],
        explanation:
            "A 100 Mbps link costs 19 and a 1 Gbps link costs 4, giving a cumulative root path cost of 19 + 4 = 23.",
    },
    StaticCaseSpec {
        stem: "What is the default STP bridge priority on a Cisco switch before the VLAN ID (extended system ID) is added?",
        correct: "32768",
        wrong: &["4096", "65535", "1"],
        explanation:
            "The default IEEE 802.1D bridge priority is 32768, incremented in steps of 4096.",
    },
];

pub const STP_COST_GENERATOR: StaticCaseGenerator = StaticCaseGenerator {
    id: "gen-stp-cost",
    min_difficulty: 1,
    max_difficulty: 2,
    tags: &["stp", "cost", "switch", "d2"],
    option_count: 4,
    cases: CaseSource::Static(STP_COST_CASES),
};

const FRAME_CASES: &[StaticCaseSpec] = &[
    StaticCaseSpec {
        stem: "What is the maximum size of a classic Ethernet frame, including the 14-byte header and the 4-byte CRC, with no VLAN tag?",
        correct: "1518 bytes",
        wrong: &["1500 bytes", "1522 bytes", "1526 bytes"],
        explanation:
            "A classic Ethernet frame carries a 1500-byte MTU payload plus 14 bytes of header and 4 bytes of CRC, so 1518 bytes total.",
    },
    StaticCaseSpec {
        stem: "An 802.1Q VLAN tag adds 4 bytes to an Ethernet frame. What is the new maximum frame size in bytes?",
        correct: "1522 bytes",
        wrong: &["1518 bytes", "1526 bytes", "1530 bytes"],
        explanation:
            "The classic max Ethernet frame is 1518 bytes; the 802.1Q tag (4 bytes) extends it to 1522 bytes.",
    },
    StaticCaseSpec {
        stem: "A switch uses 802.1ad (QinQ) and stacks two 802.1Q tags on every frame. What is the maximum frame size in bytes?",
        correct: "1526 bytes",
        wrong: &["1522 bytes", "1530 bytes", "1518 bytes"],
        explanation:
            "Each tag adds 4 bytes: 1518 + 4 + 4 = 1526 bytes with the two stacked tags of QinQ.",
    },
    StaticCaseSpec {
        stem: "An interface carries an 802.1Q VLAN tag. What is the MTU of the interface, in bytes?",
        correct: "1500 bytes",
        wrong: &["1522 bytes", "1494 bytes", "1600 bytes"],
        explanation:
            "The tag lives in the frame header, not in the payload, so the MTU stays at the classic 1500 bytes while the frame grows to 1522.",
    },
    StaticCaseSpec {
        stem: "Jumbo frames are enabled with an MTU of 9216 bytes. What is the maximum frame size in bytes, including header and CRC?",
        correct: "9234 bytes",
        wrong: &["9216 bytes", "9238 bytes", "9220 bytes"],
        explanation: "The MTU is payload only: 9216 + 14 header + 4 CRC = 9234 bytes.",
    },
    StaticCaseSpec {
        stem: "An interface has an MTU of 9216 bytes and carries a single 802.1Q tag. What is the maximum frame size in bytes?",
        correct: "9238 bytes",
        wrong: &["9234 bytes", "9242 bytes", "9216 bytes"],
        explanation:
            "With an MTU of 9216 the frame is 9234 bytes, and the 4-byte 802.1Q tag takes it to 9238 bytes.",
    },
];

pub const VLAN_TAGGING_LENGTH_GENERATOR: StaticCaseGenerator = StaticCaseGenerator {
    id: "gen-vlan-length",
    min_difficulty: 1,
    max_difficulty: 2,
    tags: &["vlan", "802.1q", "ethernet", "d2"],
    option_count: 4,
    cases: CaseSource::Static(FRAME_CASES),
};
