use ccna_core::quizgen::GenerateContext;

use super::static_case::{CaseSource, DynamicCase, StaticCaseGenerator};

fn strings(slice: &[&str]) -> Vec<String> {
    slice.iter().map(|&s| s.to_string()).collect()
}

fn build_etherchannel_protocol_cases(ctx: &mut GenerateContext<'_>) -> Vec<DynamicCase> {
    let ports = *ctx.rng.pick(&[2, 4, 8]).expect("non-empty port choices");
    vec![
        DynamicCase {
            stem: "Two switches are bundled with the Cisco protocol PAgP. Which channel-group mode do the physical ports use?".to_string(),
            correct: "channel-group 1 mode desirable".to_string(),
            wrong: strings(&[
                "channel-group 1 mode active",
                "channel-group 1 mode passive",
                "channel-group 1 mode on",
            ]),
            explanation: "PAgP is the Cisco protocol, and the modes that speak it are desirable and auto. Active and passive belong to LACP, while mode on does not negotiate.".to_string(),
        },
        DynamicCase {
            stem: "Two switches are bundled with IEEE 802.3ad. Which channel-group mode do the physical ports use?".to_string(),
            correct: "channel-group 1 mode active".to_string(),
            wrong: strings(&[
                "channel-group 1 mode desirable",
                "channel-group 1 mode auto",
                "channel-group 1 mode on",
            ]),
            explanation: "LACP is the IEEE standard (802.3ad) and uses active and passive modes. Desirable and auto belong to Cisco PAgP.".to_string(),
        },
        DynamicCase {
            stem: "One switch is configured with channel-group mode on, while the far switch has no EtherChannel configured at all. What is the result?".to_string(),
            correct: "The ports stay up and a Layer 2 loop forms, because nothing negotiated the bundle".to_string(),
            wrong: strings(&[
                "EtherChannel forms anyway with a single physical link",
                "The ports stay down until the far switch is configured",
                "LACP detects the mismatch and shuts both ends",
            ]),
            explanation: "Mode on does not negotiate: if the far side is not part of the same bundle, traffic is forwarded in parallel over all ports, which is exactly the Layer 2 loop STP would have blocked.".to_string(),
        },
        DynamicCase {
            stem: "An EtherChannel is built with LACP. What is the maximum number of physical ports that can be configured in the bundle (active plus standby)?".to_string(),
            correct: "16 ports (up to 8 active and 8 standby)".to_string(),
            wrong: strings(&["8 ports total", "32 ports", "4 ports"]),
            explanation: "LACP allows up to 16 ports per bundle (maximum 8 active at once, with up to 8 in standby); PAgP allows up to 8 active ports.".to_string(),
        },
        DynamicCase {
            stem: "A switch has four physical links between the same two switches and they are combined with PAgP. What is the maximum number of links PAgP supports in one bundle?".to_string(),
            correct: "8 ports".to_string(),
            wrong: strings(&["16 ports", "4 ports", "32 ports"]),
            explanation: "PAgP (Cisco) caps a bundle at 8 ports, while LACP (IEEE 802.3ad) goes up to 16.".to_string(),
        },
        DynamicCase {
            stem: format!("{ports} physical interfaces are already configured in bundle 1. Which command is applied to each physical interface to make them join that bundle?"),
            correct: "channel-group 1 mode active, followed by no shutdown".to_string(),
            wrong: strings(&[
                "interface port-channel 1, followed by no shutdown",
                "switchport mode trunk on each physical interface only",
                "channel-protocol lacp on the physical interface",
            ]),
            explanation: "The bundle is configured on the physical ports, which then inherit the port-channel configuration. The logical Port-channel interface comes into up once at least one member is up.".to_string(),
        },
        DynamicCase {
            stem: "A switch runs RSTP with an EtherChannel of four links between two switches. What does the spanning tree algorithm see on that segment?".to_string(),
            correct: "A single logical port, so the bundle is never blocked link by link".to_string(),
            wrong: strings(&[
                "Four separate ports, so three of them are blocked",
                "Two ports, one for each direction of traffic",
                "No port at all, because STP ignores port channels",
            ]),
            explanation: "STP treats the Port-channel as one logical interface, which is one of the main reasons to bundle links.".to_string(),
        },
        DynamicCase {
            stem: "Which statement about LACP is correct?".to_string(),
            correct: "It exchanges LACPDUs periodically so the bundle stays in sync on both ends".to_string(),
            wrong: strings(&[
                "It is a Cisco proprietary protocol and only runs between Cisco gear",
                "It only sends frames during the initial negotiation and never again",
                "It blocks the extra ports itself, the way STP does",
            ]),
            explanation: "LACP keeps sending its LACPDUs so a link that fails is detected and removed from the bundle without human intervention.".to_string(),
        },
    ]
}

pub const ETHERCHANNEL_PROTOCOL_GENERATOR: StaticCaseGenerator = StaticCaseGenerator {
    id: "gen-etherchannel-protocol",
    min_difficulty: 2,
    max_difficulty: 3,
    tags: &["etherchannel", "lacp", "pagp", "d2"],
    option_count: 4,
    cases: CaseSource::Dynamic(build_etherchannel_protocol_cases),
};

fn build_etherchannel_hash_cases(ctx: &mut GenerateContext<'_>) -> Vec<DynamicCase> {
    let links = *ctx.rng.pick(&[2, 4, 8]).expect("non-empty link choices");
    let speed = *ctx.rng.pick(&[1, 10, 40]).expect("non-empty speed choices");
    vec![
        DynamicCase {
            stem: "How does a classic Cisco Catalyst switch choose which physical member link of an EtherChannel carries a frame by default, and how can an administrator change it?".to_string(),
            correct: "It hashes the source MAC address (src-mac) by default, configurable globally with port-channel load-balance".to_string(),
            wrong: strings(&[
                "It always hashes destination IP first, then L4 ports, using the last 7 bits",
                "It sends frames round-robin across every active member link per packet",
                "It hashes the Ethernet frame length and VLAN ID on every switchport",
            ]),
            explanation: "Classic Catalyst switches default to src-mac (other platforms default to src-dst-ip or src-dst-mac), configurable globally with port-channel load-balance <method>. The switch computes an XOR hash over the selected address or port bits into a port-channel bucket.".to_string(),
        },
        DynamicCase {
            stem: "An EtherChannel has four links, but every flow in the lab shares the same destination IP and the same destination port. Why is only one link being used?".to_string(),
            correct: "The hash inputs are identical for every flow, so they all hash to the same member link".to_string(),
            wrong: strings(&[
                "The bundle is misconfigured and only the first link was enabled",
                "The switch needs load-balance src-dst-ip to consider MAC addresses",
                "Only the first member of a bundle can ever carry traffic",
            ]),
            explanation: "Load balancing is per flow, not per packet. If the hash inputs never change, every packet lands on the same member, and the fix is to diversify the source IPs and ports.".to_string(),
        },
        DynamicCase {
            stem: format!("A switch bundles {links} GigabitEthernet links with LACP between two switches. What aggregate throughput can the logical link carry?"),
            correct: format!("{links} Gbps in total, shared across the member links"),
            wrong: vec![
                "1 Gbps, the same as a single link".to_string(),
                format!("{} Gbps, double the sum of the members", links * 2),
                format!("{} Gbps, counting both directions of every link", links * 8),
            ],
            explanation: "The members act as one logical link, so the aggregate is the sum of the member speeds, not a multiple of it.".to_string(),
        },
        DynamicCase {
            stem: "Traffic on an EtherChannel is distributed over the members, but utilization looks uneven between links. Which traffic mix produces the most even distribution?".to_string(),
            correct: "Many flows with different destination and source IPs and ports".to_string(),
            wrong: strings(&[
                "One large file transfer between two fixed endpoints",
                "A stream of pings between the same two hosts",
                "Broadcast and multicast traffic only",
            ]),
            explanation: "Distribution depends on hash variety, so diverse endpoints and ports spread the load, while a single flow always stays on one link.".to_string(),
        },
        DynamicCase {
            stem: "Which load balancing method spreads traffic when all flows come from a single source server and only differ in the destination IP address?".to_string(),
            correct: "dst-ip".to_string(),
            wrong: strings(&["src-ip", "src-mac", "dst-mac"]),
            explanation: "When the source is a single host, hashing on src-ip or src-mac puts every flow on the same link; dst-ip spreads traffic across member links by destination IP.".to_string(),
        },
        DynamicCase {
            stem: format!("An EtherChannel of {links} links carries traffic at {speed} Gbps aggregate. Which statement about a single flow is correct?"),
            correct: "A single flow stays on one link, so it cannot exceed the speed of one member".to_string(),
            wrong: strings(&[
                "A single flow is split across all the members of the bundle",
                "A single flow can use the full aggregate bandwidth if it is large enough",
                "A single flow always uses the least loaded member",
            ]),
            explanation: "The hash is computed once per flow, so the bandwidth of one flow is capped by one physical link no matter how wide the bundle is.".to_string(),
        },
    ]
}

pub const ETHERCHANNEL_HASH_GENERATOR: StaticCaseGenerator = StaticCaseGenerator {
    id: "gen-etherchannel-hash",
    min_difficulty: 3,
    max_difficulty: 4,
    tags: &["etherchannel", "load-balancing", "d2"],
    option_count: 4,
    cases: CaseSource::Dynamic(build_etherchannel_hash_cases),
};

fn build_mac_learning_cases(ctx: &mut GenerateContext<'_>) -> Vec<DynamicCase> {
    let vlan = ctx.rng.int(10, 99);
    vec![
        DynamicCase {
            stem: "A switch receives a frame on GigabitEthernet0/1 from a source MAC that is not in its MAC address table. What does the switch do?".to_string(),
            correct: "Learns the source MAC on GigabitEthernet0/1 and floods the frame to the other ports of the VLAN".to_string(),
            wrong: strings(&[
                "Drops the frame because the source MAC is unknown",
                "Learns the source MAC and floods the frame out of every port of every VLAN",
                "Learns the source MAC only, and unicasts the frame back out GigabitEthernet0/1",
            ]),
            explanation: "A source MAC is always learned from the incoming port, and an unknown destination is flooded inside the same VLAN, never back out the ingress port.".to_string(),
        },
        DynamicCase {
            stem: format!("A host in VLAN {vlan} sends a frame to an IP whose MAC address is not in the MAC address table of the switch. Where does that frame go?"),
            correct: format!("Out every port of VLAN {vlan} except the port it arrived on"),
            wrong: vec![
                format!("Out every port of VLAN {vlan} including the port it arrived on"),
                "Out the trunk ports only".to_string(),
                "Only to the default gateway port".to_string(),
            ],
            explanation: "Unknown unicast is flooded within the same VLAN. The ingress port is excluded to avoid a loop, and other VLANs never see the frame.".to_string(),
        },
        DynamicCase {
            stem: "A switch has learned MAC 00:11:22:33:44:55 on port GigabitEthernet0/5. The same MAC is then seen on GigabitEthernet0/7. What happens to the table entry?".to_string(),
            correct: "It moves to GigabitEthernet0/7, replacing the previous entry".to_string(),
            wrong: strings(&[
                "The switch keeps both entries so traffic can be sent on either port",
                "The switch drops the entry and floods until the MAC reappears",
                "The switch ignores the new frame and marks the entry as stale",
            ]),
            explanation: "A MAC address lives in one place, so a switch relearns it on the new port, which is exactly what happens when a device moves between ports.".to_string(),
        },
        DynamicCase {
            stem: "What is the default aging time for dynamic MAC address table entries on a Cisco switch?".to_string(),
            correct: "300 seconds".to_string(),
            wrong: strings(&["30 seconds", "1800 seconds", "3600 seconds"]),
            explanation: "Dynamic entries are kept for 300 seconds by default (configured with mac address-table aging-time) and refreshed every time the switch sees the source MAC.".to_string(),
        },
        DynamicCase {
            stem: "Which frames does a switch always flood, regardless of what is in the MAC address table?".to_string(),
            correct: "Broadcast, multicast and unknown unicast frames, within the VLAN".to_string(),
            wrong: strings(&[
                "Only broadcast frames, since multicast is always tracked per port",
                "Only unknown unicast frames, since broadcast is tracked per VLAN",
                "Nothing, because flood entries are created in the MAC table",
            ]),
            explanation: "There is no table entry for those destinations, so they are flooded inside the VLAN. Known unicast goes to exactly one port.".to_string(),
        },
        DynamicCase {
            stem: "A switch has a static MAC entry for a server pointing to GigabitEthernet0/2. What does that entry guarantee?".to_string(),
            correct: "Frames for that MAC are never learned or moved to another port".to_string(),
            wrong: strings(&[
                "The switch still relearns the MAC on whichever port it appears",
                "The switch floods every frame for that MAC inside the VLAN",
                "The entry expires after 300 seconds like a dynamic one",
            ]),
            explanation: "Static entries do not age out and are not relearned, which is why they are used for servers whose port must stay known.".to_string(),
        },
    ]
}

pub const MAC_LEARNING_GENERATOR: StaticCaseGenerator = StaticCaseGenerator {
    id: "gen-switch-mac-learning",
    min_difficulty: 2,
    max_difficulty: 3,
    tags: &["mac-address-table", "switching", "flooding", "d2"],
    option_count: 4,
    cases: CaseSource::Dynamic(build_mac_learning_cases),
};
