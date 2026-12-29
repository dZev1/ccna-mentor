use std::collections::BTreeMap;
use std::time::Instant;

use ccna_core::content::ContentBundle;
use ccna_netsim::{
    catalog_entries, check_labs_catalog, clone_network, compute_eui64_address,
    create_empty_network, create_interface, device_hash_byte, effective_link_local,
    extract_semantic_config, find_lab, format_vlan_list, lab_catalog, longest_ipv6_prefix_route,
    longest_prefix_route, mac_for_interface_index, mac_for_interface_name,
    normalize_interface_name, parse_vlan_list, recompute_topology, short_interface_name,
    simulate_packet, AclAction, AclConfig, AclEntry, AclKind, AclProtocol, ChannelGroupConfig,
    CliMode, CtfMetadata, DeviceRole, DeviceState, DhcpExcludedRange, DhcpPoolConfig,
    EtherChannelMemberFlag, EtherChannelMode, EtherChannelProtocol, FunctionalCheck,
    InterfaceConfig, InterfaceOspfv3Config, Ipv6AddressEntry, Ipv6StaticRoute, LabKind,
    LinkEndpoint, NatDirection, NatOverloadConfig, NetworkState, OspfConfig, OspfNeighborState,
    OspfNetworkStatement, OspfNetworkType, Ospfv3Config, PacketProtocol, PacketTraceOptions,
    PcConfig, PcMode, PortSecurityConfig, PortSecurityViolation, RouteCode, StaticRoute, StpConfig,
    StpMode, StpPortRole, StpPortState, SwitchportMode, TopologyLink, VlanConfig,
};

const CONTENT_BUNDLE_JSON: &str = include_str!("../../../tools/parity/golden/content-bundle.json");

// ---------- Fixture builders ----------

fn make_router(id: &str, hostname: &str, ifaces: &[&str]) -> DeviceState {
    let mut interfaces = BTreeMap::new();
    for (idx, &raw) in ifaces.iter().enumerate() {
        let name = normalize_interface_name(raw).unwrap_or_else(|| raw.to_string());
        let mac = mac_for_interface_index(id, idx);
        interfaces.insert(
            name.clone(),
            create_interface(&name, DeviceRole::Router, Some(mac)),
        );
    }
    let mut vlans = BTreeMap::new();
    vlans.insert(
        1,
        VlanConfig {
            id: 1,
            name: "default".to_string(),
        },
    );
    DeviceState {
        id: id.to_string(),
        role: DeviceRole::Router,
        hostname: hostname.to_string(),
        x: 0.0,
        y: 0.0,
        enable_secret: None,
        domain_name: None,
        rsa_key_bits: None,
        service_password_encryption: false,
        banner_motd: None,
        users: BTreeMap::new(),
        lines: BTreeMap::new(),
        interfaces,
        vlans,
        stp: None,
        static_routes: Vec::new(),
        ipv6_unicast_routing: false,
        ipv6_static_routes: Vec::new(),
        ospf: None,
        ospfv3: None,
        acls: BTreeMap::new(),
        dhcp_excluded: Vec::new(),
        dhcp_pools: BTreeMap::new(),
        nat_overload: None,
        pc: None,
        saved_config: None,
        cli_mode: CliMode::UserExec,
        cli_context: None,
    }
}

fn make_switch(id: &str, hostname: &str, stp_mac: &str, ifaces: &[&str]) -> DeviceState {
    let mut dev = make_router(id, hostname, &[]);
    dev.role = DeviceRole::Switch;
    for (idx, &raw) in ifaces.iter().enumerate() {
        let name = normalize_interface_name(raw).unwrap_or_else(|| raw.to_string());
        let mac = mac_for_interface_index(id, idx);
        dev.interfaces.insert(
            name.clone(),
            create_interface(&name, DeviceRole::Switch, Some(mac)),
        );
    }
    dev.stp = Some(StpConfig {
        mode: StpMode::RapidPvst,
        priorities: BTreeMap::new(),
        mac: stp_mac.to_string(),
    });
    dev
}

fn make_pc(id: &str, hostname: &str, pc: PcConfig) -> DeviceState {
    let mut dev = make_router(id, hostname, &[]);
    dev.role = DeviceRole::Pc;
    dev.interfaces.insert(
        "eth0".to_string(),
        create_interface("eth0", DeviceRole::Pc, Some(pc.mac.clone())),
    );
    dev.pc = Some(pc);
    dev
}

fn make_link(id: &str, dev_a: &str, if_a: &str, dev_b: &str, if_b: &str) -> TopologyLink {
    TopologyLink {
        id: id.to_string(),
        a: LinkEndpoint {
            device: dev_a.to_string(),
            iface: normalize_interface_name(if_a).unwrap_or_else(|| if_a.to_string()),
        },
        b: LinkEndpoint {
            device: dev_b.to_string(),
            iface: normalize_interface_name(if_b).unwrap_or_else(|| if_b.to_string()),
        },
    }
}

fn set_ipv4(iface: &mut InterfaceConfig, ip: &str, mask: &str) {
    iface.admin_up = true;
    iface.ip = Some(ip.to_string());
    iface.mask = Some(mask.to_string());
}

fn make_network(devices: Vec<DeviceState>, links: Vec<TopologyLink>) -> NetworkState {
    let mut map = BTreeMap::new();
    for dev in devices {
        map.insert(dev.id.clone(), dev);
    }
    NetworkState {
        devices: map,
        links,
        nat_translations: Vec::new(),
    }
}

// ---------- 1. Catalog & Validation Parity ----------

#[test]
fn embedded_labs_catalog_loads_all_38_and_validates_cleanly() {
    let labs = lab_catalog();
    assert_eq!(labs.len(), 38, "expected all 38 embedded labs");

    let bundle: ContentBundle =
        serde_json::from_str(CONTENT_BUNDLE_JSON).expect("valid content-bundle.json");
    let issues = check_labs_catalog(labs, &bundle.domains, &bundle.topics);
    assert!(
        issues.is_empty(),
        "expected 0 catalog validation issues, got: {issues:#?}"
    );

    // Verify kind distribution
    let ctf_count = labs.iter().filter(|l| l.kind == LabKind::Ctf).count();
    let sandbox_count = labs.iter().filter(|l| l.kind == LabKind::Sandbox).count();
    assert_eq!(ctf_count, 5);
    assert_eq!(sandbox_count, 3);

    // Verify lookup & summary entries
    let mtu_lab = find_lab("d1-transit-mtu-mismatch").expect("lab exists");
    assert_eq!(mtu_lab.kind, LabKind::Troubleshoot);
    assert!(find_lab("non-existent-lab").is_none());

    let entries = catalog_entries();
    assert_eq!(entries.len(), 38);
    assert!(entries
        .iter()
        .find(|e| e.id == "ctf-sq01-silent-branch")
        .and_then(|e| e.incident_code.as_deref())
        .is_some());
}

#[test]
fn check_labs_catalog_catches_ctf_and_structural_violations() {
    let bundle: ContentBundle =
        serde_json::from_str(CONTENT_BUNDLE_JSON).expect("valid content-bundle.json");
    let mut bad_ctf = find_lab("ctf-sq01-silent-branch").unwrap().clone();
    bad_ctf.ctf = Some(CtfMetadata {
        flag: "CTF{INVALID-UPPER}".to_string(),
        incident_code: "   ".to_string(),
    });
    bad_ctf.hints = vec!["No hints allowed".to_string()];
    bad_ctf.addressing_table = Some(Vec::new());
    bad_ctf.checks = Vec::new();
    bad_ctf.summary = "Investigate this incident blindly with no hints.".to_string();
    bad_ctf.scenario = "Capture the flag on this router.".to_string();
    bad_ctf.domains.push("9.9".to_string());
    bad_ctf.topics.push("unknown-topic".to_string());

    let dup = bad_ctf.clone();
    let issues = check_labs_catalog(&[bad_ctf, dup], &bundle.domains, &bundle.topics);
    let messages: Vec<&str> = issues.iter().map(|i| i.message.as_str()).collect();

    assert!(messages.iter().any(|m| m.contains("duplicate lab id")));
    assert!(messages.iter().any(|m| m.contains("unknown domain")));
    assert!(messages.iter().any(|m| m.contains("unknown topic")));
    assert!(messages
        .iter()
        .any(|m| m.contains("incidentCode must be non-empty")));
    assert!(messages
        .iter()
        .any(|m| m.contains("must match /^CTF\\{[a-z0-9_]+\\}$/")));
    assert!(messages
        .iter()
        .any(|m| m.contains("must not include hints")));
    assert!(messages
        .iter()
        .any(|m| m.contains("must not include an addressingTable")));
    assert!(messages
        .iter()
        .any(|m| m.contains("must define at least one functional check")));
    assert!(messages
        .iter()
        .any(|m| m.contains("CTF lab summary repeats blind-mode boilerplate")));
    assert!(messages
        .iter()
        .any(|m| m.contains("CTF lab scenario repeats blind-mode boilerplate")));
}

// ---------- 2. IOS Names & Deterministic State ----------

#[test]
fn ios_names_and_mac_derivation_match_ts() {
    assert_eq!(
        normalize_interface_name("g0/0").as_deref(),
        Some("GigabitEthernet0/0")
    );
    assert_eq!(
        normalize_interface_name("gi0/0.10").as_deref(),
        Some("GigabitEthernet0/0.10")
    );
    assert_eq!(
        normalize_interface_name("fa 0/1").as_deref(),
        Some("FastEthernet0/1")
    );
    assert_eq!(
        normalize_interface_name("lo 0").as_deref(),
        Some("Loopback0")
    );
    assert_eq!(
        normalize_interface_name("po 1").as_deref(),
        Some("Port-channel1")
    );
    assert_eq!(normalize_interface_name("vl 10").as_deref(), Some("Vlan10"));
    assert_eq!(normalize_interface_name("eth0").as_deref(), Some("eth0"));
    assert_eq!(
        normalize_interface_name("s0/0/0").as_deref(),
        Some("Serial0/0/0")
    );
    assert_eq!(normalize_interface_name("bogus0"), None);

    assert_eq!(short_interface_name("GigabitEthernet0/1"), "Gi0/1");
    assert_eq!(short_interface_name("FastEthernet0/2"), "Fa0/2");
    assert_eq!(short_interface_name("Loopback0"), "Lo0");
    assert_eq!(short_interface_name("Port-channel1"), "Po1");
    assert_eq!(short_interface_name("Serial0/0/0"), "Se0/0/0");

    assert_eq!(parse_vlan_list("10,20-22,10"), Some(vec![10, 20, 21, 22]));
    assert_eq!(parse_vlan_list("0"), None);
    assert_eq!(parse_vlan_list("4095"), None);
    assert_eq!(parse_vlan_list("20-10"), None);
    assert_eq!(format_vlan_list(&[22, 10, 20, 21, 30]), "10,20-22,30");
    assert_eq!(format_vlan_list(&[]), "none");

    // Deterministic device hash byte & MAC derivation
    // "r1": ((11*31 + 114) % 250) = 455 % 250 = 205; ((205*31 + 49) % 250) = 6404 % 250 = 154 = 0x9a
    assert_eq!(device_hash_byte("r1"), "9a");
    assert_eq!(mac_for_interface_index("r1", 0), "00:50:79:aa:9a:01");
    let named_mac = mac_for_interface_name("r1", "GigabitEthernet0/0.10");
    assert!(named_mac.starts_with("00:50:79:aa:9a:"));

    // EUI-64 RFC 5952 parity (single zero hextet is NOT compressed per RFC 5952 §4.2.2)
    let eui = compute_eui64_address("2001:db8:1::", 64, "00:50:79:66:68:0b").unwrap();
    assert_eq!(eui, "2001:db8:1:0:250:79ff:fe66:680b");
    let eui_zero_subnet = compute_eui64_address("2001:db8::", 64, "00:50:79:66:68:0b").unwrap();
    assert_eq!(eui_zero_subnet, "2001:db8::250:79ff:fe66:680b");

    // Effective link-local
    let mut iface = create_interface(
        "GigabitEthernet0/0",
        DeviceRole::Router,
        Some("00:50:79:66:68:0b".to_string()),
    );
    assert_eq!(effective_link_local(&iface), None);
    iface.ipv6_enabled = Some(true);
    assert_eq!(
        effective_link_local(&iface).as_deref(),
        Some("fe80::250:79ff:fe66:680b")
    );
    iface.ipv6_addresses.push(Ipv6AddressEntry::LinkLocal {
        address: "fe80::1".to_string(),
    });
    assert_eq!(effective_link_local(&iface).as_deref(), Some("fe80::1"));
}

#[test]
fn semantic_config_extraction_covers_switch_and_router_features() {
    let mut sw = make_switch("sw1", "SW1", "000c.29aa.0001", &["Fa0/1", "Gi0/1"]);
    sw.vlans.insert(
        10,
        VlanConfig {
            id: 10,
            name: "SALES".to_string(),
        },
    );
    sw.stp.as_mut().unwrap().priorities.insert(10, 4096);
    {
        let fa1 = sw.interfaces.get_mut("FastEthernet0/1").unwrap();
        fa1.access_vlan = Some(10);
        fa1.port_security = Some(PortSecurityConfig {
            enabled: true,
            maximum: 2,
            violation: PortSecurityViolation::Restrict,
            sticky: true,
        });
        fa1.spanning_tree_portfast = Some(true);
        fa1.spanning_tree_bpdu_guard = Some(true);
    }
    {
        let gi1 = sw.interfaces.get_mut("GigabitEthernet0/1").unwrap();
        gi1.switchport_mode = Some(SwitchportMode::Trunk);
        gi1.trunk_native_vlan = Some(99);
        gi1.trunk_allowed_vlans = Some(vec![10, 20, 21]);
        gi1.channel_group = Some(ChannelGroupConfig {
            id: 1,
            mode: EtherChannelMode::Active,
        });
    }

    let lines = extract_semantic_config(&sw);
    assert!(lines.contains(&"hostname SW1".to_string()));
    assert!(lines.contains(&"vlan 10".to_string()));
    assert!(lines.contains(&"vlan 10 > name SALES".to_string()));
    assert!(lines.contains(&"spanning-tree vlan 10 priority 4096".to_string()));
    assert!(lines.contains(&"interface FastEthernet0/1 > switchport access vlan 10".to_string()));
    assert!(lines
        .contains(&"interface FastEthernet0/1 > switchport port-security maximum 2".to_string()));
    assert!(lines.contains(
        &"interface FastEthernet0/1 > switchport port-security violation restrict".to_string()
    ));
    assert!(lines.contains(
        &"interface FastEthernet0/1 > switchport port-security mac-address sticky".to_string()
    ));
    assert!(lines.contains(&"interface FastEthernet0/1 > spanning-tree portfast".to_string()));
    assert!(
        lines.contains(&"interface FastEthernet0/1 > spanning-tree bpduguard enable".to_string())
    );
    assert!(lines
        .contains(&"interface GigabitEthernet0/1 > switchport trunk native vlan 99".to_string()));
    assert!(lines.contains(
        &"interface GigabitEthernet0/1 > switchport trunk allowed vlan 10,20-21".to_string()
    ));
    assert!(
        lines.contains(&"interface GigabitEthernet0/1 > channel-group 1 mode active".to_string())
    );
}

// ---------- 3. Links Evaluation ----------

#[test]
fn links_detect_shutdown_mode_mismatch_native_vlan_mismatch_and_dup_ip() {
    let mut r1 = make_router("r1", "R1", &["Gi0/0"]);
    let mut r2 = make_router("r2", "R2", &["Gi0/0"]);
    set_ipv4(
        r1.interfaces.get_mut("GigabitEthernet0/0").unwrap(),
        "10.0.12.1",
        "255.255.255.252",
    );
    set_ipv4(
        r2.interfaces.get_mut("GigabitEthernet0/0").unwrap(),
        "10.0.12.1",
        "255.255.255.252",
    );

    let mut sw1 = make_switch("sw1", "SW1", "000c.29aa.0001", &["Gi0/1", "Gi0/2", "Gi0/3"]);
    let mut sw2 = make_switch("sw2", "SW2", "000c.29aa.0002", &["Gi0/1", "Gi0/2", "Gi0/3"]);
    // Link 2: mode mismatch (trunk vs access)
    sw1.interfaces
        .get_mut("GigabitEthernet0/1")
        .unwrap()
        .switchport_mode = Some(SwitchportMode::Trunk);
    // Link 3: native VLAN mismatch (99 vs 1)
    sw1.interfaces
        .get_mut("GigabitEthernet0/2")
        .unwrap()
        .switchport_mode = Some(SwitchportMode::Trunk);
    sw1.interfaces
        .get_mut("GigabitEthernet0/2")
        .unwrap()
        .trunk_native_vlan = Some(99);
    sw2.interfaces
        .get_mut("GigabitEthernet0/2")
        .unwrap()
        .switchport_mode = Some(SwitchportMode::Trunk);
    // Link 4: admin shutdown
    sw2.interfaces
        .get_mut("GigabitEthernet0/3")
        .unwrap()
        .admin_up = false;

    let net = make_network(
        vec![r1, r2, sw1, sw2],
        vec![
            make_link("l-dup", "r1", "Gi0/0", "r2", "Gi0/0"),
            make_link("l-mode", "sw1", "Gi0/1", "sw2", "Gi0/1"),
            make_link("l-nat", "sw1", "Gi0/2", "sw2", "Gi0/2"),
            make_link("l-down", "sw1", "Gi0/3", "sw2", "Gi0/3"),
        ],
    );
    let derived = recompute_topology(&net);

    assert!(derived.links["l-dup"].up);
    assert!(derived.links["l-dup"]
        .issues
        .iter()
        .any(|s| s.contains("duplicate IP 10.0.12.1")));

    assert!(derived.links["l-mode"].up);
    assert!(derived.links["l-mode"]
        .issues
        .iter()
        .any(|s| s.contains("switchport mode mismatch (trunk vs access)")));

    assert!(derived.links["l-nat"].up);
    assert!(derived.links["l-nat"]
        .issues
        .iter()
        .any(|s| s.contains("native VLAN mismatch (99 vs 1)")));

    assert!(!derived.links["l-down"].up);
    assert!(derived.links["l-down"]
        .issues
        .iter()
        .any(|s| s.contains("SW2 GigabitEthernet0/3 is shutdown")));
}

// ---------- 4. EtherChannel ----------

#[test]
fn etherchannel_lacp_pagp_static_and_mismatch_matrix() {
    let mut sw1 = make_switch(
        "sw1",
        "SW1",
        "000c.29aa.0001",
        &["Gi0/1", "Gi0/2", "Fa0/1", "Fa0/2", "Fa0/3", "Fa0/4"],
    );
    let mut sw2 = make_switch(
        "sw2",
        "SW2",
        "000c.29aa.0002",
        &["Gi0/1", "Gi0/2", "Fa0/1", "Fa0/2", "Fa0/3", "Fa0/4"],
    );

    // Group 1: LACP active <-> passive (UP, 2 Gig members)
    for iface in ["GigabitEthernet0/1", "GigabitEthernet0/2"] {
        sw1.interfaces.get_mut(iface).unwrap().channel_group = Some(ChannelGroupConfig {
            id: 1,
            mode: EtherChannelMode::Active,
        });
        sw2.interfaces.get_mut(iface).unwrap().channel_group = Some(ChannelGroupConfig {
            id: 1,
            mode: EtherChannelMode::Passive,
        });
    }
    // Group 2: LACP passive <-> passive (DOWN)
    sw1.interfaces
        .get_mut("FastEthernet0/1")
        .unwrap()
        .channel_group = Some(ChannelGroupConfig {
        id: 2,
        mode: EtherChannelMode::Passive,
    });
    sw2.interfaces
        .get_mut("FastEthernet0/1")
        .unwrap()
        .channel_group = Some(ChannelGroupConfig {
        id: 2,
        mode: EtherChannelMode::Passive,
    });
    // Group 3: PAgP desirable <-> auto (UP)
    sw1.interfaces
        .get_mut("FastEthernet0/2")
        .unwrap()
        .channel_group = Some(ChannelGroupConfig {
        id: 3,
        mode: EtherChannelMode::Desirable,
    });
    sw2.interfaces
        .get_mut("FastEthernet0/2")
        .unwrap()
        .channel_group = Some(ChannelGroupConfig {
        id: 3,
        mode: EtherChannelMode::Auto,
    });
    // Group 4: On <-> On (UP)
    sw1.interfaces
        .get_mut("FastEthernet0/3")
        .unwrap()
        .channel_group = Some(ChannelGroupConfig {
        id: 4,
        mode: EtherChannelMode::On,
    });
    sw2.interfaces
        .get_mut("FastEthernet0/3")
        .unwrap()
        .channel_group = Some(ChannelGroupConfig {
        id: 4,
        mode: EtherChannelMode::On,
    });
    // Group 5: On <-> Active mismatch (DOWN)
    sw1.interfaces
        .get_mut("FastEthernet0/4")
        .unwrap()
        .channel_group = Some(ChannelGroupConfig {
        id: 5,
        mode: EtherChannelMode::On,
    });
    sw2.interfaces
        .get_mut("FastEthernet0/4")
        .unwrap()
        .channel_group = Some(ChannelGroupConfig {
        id: 5,
        mode: EtherChannelMode::Active,
    });

    let net = make_network(
        vec![sw1, sw2],
        vec![
            make_link("l1", "sw1", "Gi0/1", "sw2", "Gi0/1"),
            make_link("l2", "sw1", "Gi0/2", "sw2", "Gi0/2"),
            make_link("l3", "sw1", "Fa0/1", "sw2", "Fa0/1"),
            make_link("l4", "sw1", "Fa0/2", "sw2", "Fa0/2"),
            make_link("l5", "sw1", "Fa0/3", "sw2", "Fa0/3"),
            make_link("l6", "sw1", "Fa0/4", "sw2", "Fa0/4"),
        ],
    );
    let derived = recompute_topology(&net);
    let sw1_chs = &derived.ether_channels["sw1"];
    assert_eq!(sw1_chs.len(), 5);

    assert_eq!(sw1_chs[0].group_id, 1);
    assert_eq!(sw1_chs[0].protocol, EtherChannelProtocol::Lacp);
    assert!(sw1_chs[0].up);
    assert!(sw1_chs[0]
        .members
        .iter()
        .all(|m| m.flag == EtherChannelMemberFlag::P));

    assert_eq!(sw1_chs[1].group_id, 2);
    assert!(!sw1_chs[1].up);
    assert_eq!(sw1_chs[1].members[0].flag, EtherChannelMemberFlag::I);
    assert!(sw1_chs[1]
        .reason
        .as_deref()
        .unwrap()
        .contains("both sides are passive"));

    assert_eq!(sw1_chs[2].group_id, 3);
    assert_eq!(sw1_chs[2].protocol, EtherChannelProtocol::Pagp);
    assert!(sw1_chs[2].up);

    assert_eq!(sw1_chs[3].group_id, 4);
    assert_eq!(sw1_chs[3].protocol, EtherChannelProtocol::On);
    assert!(sw1_chs[3].up);

    assert_eq!(sw1_chs[4].group_id, 5);
    assert!(!sw1_chs[4].up);
    assert!(sw1_chs[4]
        .reason
        .as_deref()
        .unwrap()
        .contains("does not negotiate"));
}

// ---------- 5. PVST STP Dijkstra ----------

#[test]
fn stp_root_election_port_roles_blocking_and_etherchannel_cost() {
    let mut sw1 = make_switch("sw1", "SW1", "000c.29aa.0001", &["Gi0/1", "Gi0/2", "Fa0/1"]);
    let mut sw2 = make_switch("sw2", "SW2", "000c.29aa.0002", &["Gi0/1", "Gi0/2", "Fa0/1"]);
    let sw3 = make_switch("sw3", "SW3", "000c.29aa.0003", &["Fa0/1", "Fa0/2"]);

    // SW1 has priority 4096 on VLAN 1 -> guaranteed root
    sw1.stp.as_mut().unwrap().priorities.insert(1, 4096);

    // Bundle Gi0/1 + Gi0/2 between SW1 and SW2 as Port-channel1 (cost 3!)
    for iface in ["GigabitEthernet0/1", "GigabitEthernet0/2"] {
        sw1.interfaces.get_mut(iface).unwrap().channel_group = Some(ChannelGroupConfig {
            id: 1,
            mode: EtherChannelMode::Active,
        });
        sw2.interfaces.get_mut(iface).unwrap().channel_group = Some(ChannelGroupConfig {
            id: 1,
            mode: EtherChannelMode::Active,
        });
    }

    // Triangle: SW1--Po1(cost 3)--SW2, SW1--Fa0/1(cost 19)--SW3(Fa0/1), SW2--Fa0/1(cost 19)--SW3(Fa0/2)
    let net = make_network(
        vec![sw1, sw2, sw3],
        vec![
            make_link("l1", "sw1", "Gi0/1", "sw2", "Gi0/1"),
            make_link("l2", "sw1", "Gi0/2", "sw2", "Gi0/2"),
            make_link("l3", "sw1", "Fa0/1", "sw3", "Fa0/1"),
            make_link("l4", "sw2", "Fa0/1", "sw3", "Fa0/2"),
        ],
    );
    let derived = recompute_topology(&net);

    let stp_sw1 = &derived.stp["sw1"][0];
    assert_eq!(stp_sw1.vlan, 1);
    assert!(stp_sw1.is_root);
    assert_eq!(stp_sw1.root_device_id, "sw1");
    assert_eq!(stp_sw1.priority, 4097);
    assert_eq!(stp_sw1.root_bridge_id, "4097.000c.29aa.0001");
    assert!(stp_sw1
        .ports
        .iter()
        .all(|p| p.role == StpPortRole::Desg && p.state == StpPortState::Fwd));
    let po1 = stp_sw1
        .ports
        .iter()
        .find(|p| p.iface == "Port-channel1")
        .expect("Port-channel1 in STP");
    assert_eq!(po1.cost, 3);

    // SW2: Po1 is Root (cost 3 to SW1), Fa0/1 to SW3 is Desg (SW2 cost 3 < SW3 cost 19)
    let stp_sw2 = &derived.stp["sw2"][0];
    assert!(!stp_sw2.is_root);
    let sw2_po1 = stp_sw2
        .ports
        .iter()
        .find(|p| p.iface == "Port-channel1")
        .unwrap();
    assert_eq!(sw2_po1.role, StpPortRole::Root);
    assert_eq!(sw2_po1.state, StpPortState::Fwd);
    let sw2_fa1 = stp_sw2
        .ports
        .iter()
        .find(|p| p.iface == "FastEthernet0/1")
        .unwrap();
    assert_eq!(sw2_fa1.role, StpPortRole::Desg);
    assert_eq!(sw2_fa1.state, StpPortState::Fwd);

    // SW3: Fa0/1 to SW1 is Root (cost 19 < 3+19=22), Fa0/2 to SW2 is Altn/BLK!
    let stp_sw3 = &derived.stp["sw3"][0];
    let sw3_fa1 = stp_sw3
        .ports
        .iter()
        .find(|p| p.iface == "FastEthernet0/1")
        .unwrap();
    assert_eq!(sw3_fa1.role, StpPortRole::Root);
    assert_eq!(sw3_fa1.state, StpPortState::Fwd);
    let sw3_fa2 = stp_sw3
        .ports
        .iter()
        .find(|p| p.iface == "FastEthernet0/2")
        .unwrap();
    assert_eq!(sw3_fa2.role, StpPortRole::Altn);
    assert_eq!(sw3_fa2.state, StpPortState::Blk);
}

// ---------- 6. OSPFv2 & Dijkstra & AD Tie-Break ----------

#[test]
fn ospfv2_full_exstart_dijkstra_and_ad_tiebreak() {
    let mut r1 = make_router("r1", "R1", &["Gi0/0", "Gi0/1", "Lo0"]);
    let mut r2 = make_router("r2", "R2", &["Gi0/0", "Gi0/1", "Lo0"]);
    let mut r3 = make_router("r3", "R3", &["Gi0/0", "Gi0/1", "Lo0"]);

    set_ipv4(
        r1.interfaces.get_mut("GigabitEthernet0/0").unwrap(),
        "10.0.12.1",
        "255.255.255.252",
    );
    set_ipv4(
        r1.interfaces.get_mut("GigabitEthernet0/1").unwrap(),
        "10.0.13.1",
        "255.255.255.252",
    );
    set_ipv4(
        r1.interfaces.get_mut("Loopback0").unwrap(),
        "1.1.1.1",
        "255.255.255.255",
    );
    // High cost direct path R1->R3 (cost 50) so Dijkstra prefers R1->R2->R3 (1+1+1 = 3 vs 50+1 = 51)
    r1.interfaces
        .get_mut("GigabitEthernet0/1")
        .unwrap()
        .ospf_cost = Some(50);

    set_ipv4(
        r2.interfaces.get_mut("GigabitEthernet0/0").unwrap(),
        "10.0.12.2",
        "255.255.255.252",
    );
    set_ipv4(
        r2.interfaces.get_mut("GigabitEthernet0/1").unwrap(),
        "10.0.23.1",
        "255.255.255.252",
    );
    set_ipv4(
        r2.interfaces.get_mut("Loopback0").unwrap(),
        "2.2.2.2",
        "255.255.255.255",
    );

    set_ipv4(
        r3.interfaces.get_mut("GigabitEthernet0/0").unwrap(),
        "10.0.23.2",
        "255.255.255.252",
    );
    set_ipv4(
        r3.interfaces.get_mut("GigabitEthernet0/1").unwrap(),
        "10.0.13.2",
        "255.255.255.252",
    );
    set_ipv4(
        r3.interfaces.get_mut("Loopback0").unwrap(),
        "3.3.3.3",
        "255.255.255.255",
    );
    r3.interfaces
        .get_mut("GigabitEthernet0/1")
        .unwrap()
        .ospf_cost = Some(50);

    for (r, rid) in [
        (&mut r1, "1.1.1.1"),
        (&mut r2, "2.2.2.2"),
        (&mut r3, "3.3.3.3"),
    ] {
        r.ospf = Some(OspfConfig {
            process_id: 1,
            router_id: Some(rid.to_string()),
            reference_bandwidth: 100,
            passive_interfaces: vec!["Loopback0".to_string()],
            networks: vec![
                OspfNetworkStatement {
                    network: "10.0.0.0".to_string(),
                    wildcard: "0.0.255.255".to_string(),
                    area: 0,
                },
                OspfNetworkStatement {
                    network: "0.0.0.0".to_string(),
                    wildcard: "255.255.255.255".to_string(),
                    area: 0,
                },
            ],
        });
    }

    // Floating static route on R1 with AD 200 should be beaten by OSPF (AD 110)
    r1.static_routes.push(StaticRoute {
        network: "3.3.3.3".to_string(),
        mask: "255.255.255.255".to_string(),
        next_hop: "10.0.13.2".to_string(),
        ad: 200,
    });
    // Standard static route on R1 for 2.2.2.2/32 with AD 1 blocks OSPF installation
    r1.static_routes.push(StaticRoute {
        network: "2.2.2.2".to_string(),
        mask: "255.255.255.255".to_string(),
        next_hop: "10.0.12.2".to_string(),
        ad: 1,
    });

    let mut net = make_network(
        vec![r1, r2, r3],
        vec![
            make_link("l12", "r1", "Gi0/0", "r2", "Gi0/0"),
            make_link("l23", "r2", "Gi0/1", "r3", "Gi0/0"),
            make_link("l13", "r1", "Gi0/1", "r3", "Gi0/1"),
        ],
    );

    let derived = recompute_topology(&net);
    assert_eq!(derived.ospf_neighbors["r1"].len(), 2);
    assert!(derived.ospf_neighbors["r1"]
        .iter()
        .all(|n| n.state == OspfNeighborState::Full));

    // R1's best route to 3.3.3.3 should be OSPF via R2 (metric 3, next-hop 10.0.12.2), beating AD 200 static
    let best_to_r3 = longest_prefix_route(&derived.routes["r1"], "3.3.3.3").unwrap();
    assert_eq!(best_to_r3.code, RouteCode::O);
    assert_eq!(best_to_r3.next_hop.as_deref(), Some("10.0.12.2"));
    assert_eq!(best_to_r3.metric, 3);

    // R1's route to 2.2.2.2 should be Static (AD 1 blocked OSPF)
    let best_to_r2 = longest_prefix_route(&derived.routes["r1"], "2.2.2.2").unwrap();
    assert_eq!(best_to_r2.code, RouteCode::S);
    assert_eq!(best_to_r2.ad, 1);

    // Simulate packet from R1 to 3.3.3.3 -> traverses R2 then R3
    let trace = simulate_packet(&mut net, "r1", "3.3.3.3", PacketTraceOptions::default());
    assert!(trace.reachable, "expected reachable: {trace:?}");
    assert_eq!(trace.hops, vec!["10.0.12.2", "10.0.23.2", "3.3.3.3"]);

    // Introduce MTU mismatch on R1 Gi0/0 -> EXSTART
    net.devices
        .get_mut("r1")
        .unwrap()
        .interfaces
        .get_mut("GigabitEthernet0/0")
        .unwrap()
        .mtu = 1400;
    let derived_mtu = recompute_topology(&net);
    let nbr_r2 = derived_mtu.ospf_neighbors["r1"]
        .iter()
        .find(|n| n.neighbor_device_id == "r2")
        .unwrap();
    assert_eq!(nbr_r2.state, OspfNeighborState::Exstart);
    assert_eq!(
        nbr_r2.reason.as_deref(),
        Some("MTU mismatch (1400 vs 1500)")
    );

    // Now R1 routes to 3.3.3.3 over direct high-cost link R1->R3 (metric 51)
    let fallback_to_r3 = longest_prefix_route(&derived_mtu.routes["r1"], "3.3.3.3").unwrap();
    assert_eq!(fallback_to_r3.code, RouteCode::O);
    assert_eq!(fallback_to_r3.next_hop.as_deref(), Some("10.0.13.2"));
    assert_eq!(fallback_to_r3.metric, 51);
}

// ---------- 7. OSPFv3 & IPv6 Forwarding ----------

#[test]
fn ospfv3_adjacency_dijkstra_and_ipv6_forwarding() {
    let mut r1 = make_router("r1", "R1", &["Gi0/0", "Gi0/1", "Lo0"]);
    let mut r2 = make_router("r2", "R2", &["Gi0/0", "Lo0"]);
    r1.ipv6_unicast_routing = true;
    r2.ipv6_unicast_routing = true;

    r1.ospfv3 = Some(Ospfv3Config {
        process_id: 1,
        router_id: Some("1.1.1.1".to_string()),
        reference_bandwidth: 100,
        passive_interfaces: vec!["GigabitEthernet0/1".to_string()],
    });
    r2.ospfv3 = Some(Ospfv3Config {
        process_id: 1,
        router_id: Some("2.2.2.2".to_string()),
        reference_bandwidth: 100,
        passive_interfaces: Vec::new(),
    });

    // R1 <-> R2 link (link-local only on transit via ipv6_enabled!)
    {
        let i = r1.interfaces.get_mut("GigabitEthernet0/0").unwrap();
        i.admin_up = true;
        i.ipv6_enabled = Some(true);
        i.ospfv3 = Some(InterfaceOspfv3Config {
            process_id: 1,
            area: 0,
        });
        i.ospfv3_network_type = Some(OspfNetworkType::PointToPoint);
    }
    {
        let i = r2.interfaces.get_mut("GigabitEthernet0/0").unwrap();
        i.admin_up = true;
        i.ipv6_enabled = Some(true);
        i.ospfv3 = Some(InterfaceOspfv3Config {
            process_id: 1,
            area: 0,
        });
        i.ospfv3_network_type = Some(OspfNetworkType::PointToPoint);
    }
    // R1 LAN for PC1
    {
        let i = r1.interfaces.get_mut("GigabitEthernet0/1").unwrap();
        i.admin_up = true;
        i.ipv6_addresses.push(Ipv6AddressEntry::Global {
            address: "2001:db8:10::1".to_string(),
            prefix: 64,
            eui64: None,
        });
        i.ipv6_addresses.push(Ipv6AddressEntry::LinkLocal {
            address: "fe80::1".to_string(),
        });
        i.ospfv3 = Some(InterfaceOspfv3Config {
            process_id: 1,
            area: 0,
        });
    }
    // R2 Loopback0 advertised via OSPFv3
    {
        let i = r2.interfaces.get_mut("Loopback0").unwrap();
        i.admin_up = true;
        i.ipv6_addresses.push(Ipv6AddressEntry::Global {
            address: "2001:db8:2::2".to_string(),
            prefix: 128,
            eui64: None,
        });
        i.ospfv3 = Some(InterfaceOspfv3Config {
            process_id: 1,
            area: 0,
        });
    }

    // Add an IPv6 static route with link-local next-hop missing out_interface (must be ignored)
    r1.ipv6_static_routes.push(Ipv6StaticRoute {
        prefix: "2001:db8:99::".to_string(),
        prefix_length: 64,
        next_hop: Some("fe80::99".to_string()),
        out_interface: None,
        ad: 1,
    });

    let pc1 = make_pc(
        "pc1",
        "PC1",
        PcConfig {
            mode: PcMode::Static,
            ip: None,
            mask: None,
            gateway: None,
            dns: None,
            ipv6: Some("2001:db8:10::10".to_string()),
            ipv6_prefix: Some(64),
            ipv6_gateway: Some("fe80::1".to_string()),
            mac: "00:50:79:66:68:01".to_string(),
        },
    );

    let r2_ll = effective_link_local(&r2.interfaces["GigabitEthernet0/0"]).unwrap();
    let mut net = make_network(
        vec![r1, r2, pc1],
        vec![
            make_link("l1", "r1", "Gi0/0", "r2", "Gi0/0"),
            make_link("l2", "r1", "Gi0/1", "pc1", "eth0"),
        ],
    );

    let derived = recompute_topology(&net);
    assert_eq!(derived.ospfv3_neighbors["r1"].len(), 1);
    assert_eq!(
        derived.ospfv3_neighbors["r1"][0].state,
        OspfNeighborState::Full
    );
    assert_eq!(derived.ospfv3_neighbors["r1"][0].neighbor_ip, r2_ll);

    // Link-local static without exit iface was skipped
    assert!(longest_ipv6_prefix_route(&derived.ipv6_routes["r1"], "2001:db8:99::1").is_none());

    // Route to R2 Lo0 uses R2's link-local next-hop
    let r2_lo_route = longest_ipv6_prefix_route(&derived.ipv6_routes["r1"], "2001:db8:2::2")
        .expect("OSPFv3 route to R2 Lo0");
    assert_eq!(r2_lo_route.code, RouteCode::O);
    assert_eq!(r2_lo_route.next_hop.as_deref(), Some(r2_ll.as_str()));

    // Ping from PC1 to 2001:db8:2::2 succeeds via R2's link-local next-hop
    let trace = simulate_packet(
        &mut net,
        "pc1",
        "2001:db8:2::2",
        PacketTraceOptions::default(),
    );
    assert!(trace.reachable, "expected IPv6 reachable: {trace:?}");
    assert_eq!(trace.hops, vec![r2_ll, "2001:db8:2::2".to_string()]);
}

// ---------- 8. DHCP Local, Relay, Exclusions, APIPA ----------

#[test]
fn dhcp_local_pool_exclusions_relay_and_apipa_fallback() {
    let mut r1 = make_router("r1", "R1", &["Gi0/0", "Gi0/1"]);
    let mut r2 = make_router("r2", "R2", &["Gi0/0", "Gi0/1"]);

    set_ipv4(
        r1.interfaces.get_mut("GigabitEthernet0/0").unwrap(),
        "192.168.10.1",
        "255.255.255.0",
    );
    set_ipv4(
        r1.interfaces.get_mut("GigabitEthernet0/1").unwrap(),
        "10.0.12.1",
        "255.255.255.252",
    );
    set_ipv4(
        r2.interfaces.get_mut("GigabitEthernet0/0").unwrap(),
        "10.0.12.2",
        "255.255.255.252",
    );
    set_ipv4(
        r2.interfaces.get_mut("GigabitEthernet0/1").unwrap(),
        "192.168.20.1",
        "255.255.255.0",
    );

    // R1 runs DHCP server for BOTH 192.168.10.0/24 (local) and 192.168.20.0/24 (relayed from R2)
    r1.dhcp_excluded.push(DhcpExcludedRange {
        start: "192.168.10.1".to_string(),
        end: Some("192.168.10.10".to_string()),
    });
    r1.dhcp_pools.insert(
        "LAN10".to_string(),
        DhcpPoolConfig {
            name: "LAN10".to_string(),
            network: Some("192.168.10.0".to_string()),
            mask: Some("255.255.255.0".to_string()),
            default_router: Some("192.168.10.1".to_string()),
            dns_server: Some("8.8.8.8".to_string()),
        },
    );
    r1.dhcp_pools.insert(
        "LAN20".to_string(),
        DhcpPoolConfig {
            name: "LAN20".to_string(),
            network: Some("192.168.20.0".to_string()),
            mask: Some("255.255.255.0".to_string()),
            default_router: Some("192.168.20.1".to_string()),
            dns_server: Some("1.1.1.1".to_string()),
        },
    );

    // R2 relays to R1 (10.0.12.1), initially WITHOUT return route on R1 -> relay fails!
    r2.interfaces
        .get_mut("GigabitEthernet0/1")
        .unwrap()
        .helper_address = Some("10.0.12.1".to_string());

    let pc1 = make_pc(
        "pc1",
        "PC1",
        PcConfig {
            mode: PcMode::Dhcp,
            ip: None,
            mask: None,
            gateway: None,
            dns: None,
            ipv6: None,
            ipv6_prefix: None,
            ipv6_gateway: None,
            mac: "00:50:79:66:68:01".to_string(),
        },
    );
    let pc2 = make_pc(
        "pc2",
        "PC2",
        PcConfig {
            mode: PcMode::Dhcp,
            ip: None,
            mask: None,
            gateway: None,
            dns: None,
            ipv6: None,
            ipv6_prefix: None,
            ipv6_gateway: None,
            mac: "00:50:79:66:68:02".to_string(),
        },
    );

    let mut net = make_network(
        vec![r1, r2, pc1, pc2],
        vec![
            make_link("l1", "r1", "Gi0/0", "pc1", "eth0"),
            make_link("l2", "r1", "Gi0/1", "r2", "Gi0/0"),
            make_link("l3", "r2", "Gi0/1", "pc2", "eth0"),
        ],
    );

    let derived_before = recompute_topology(&net);
    // PC1 gets local lease 192.168.10.11 (skipping .1..=.10)
    let l1 = &derived_before.dhcp_leases["pc1"];
    assert!(l1.ok);
    assert_eq!(l1.ip, "192.168.10.11");
    assert_eq!(l1.gateway.as_deref(), Some("192.168.10.1"));
    assert_eq!(l1.dns.as_deref(), Some("8.8.8.8"));
    assert_eq!(l1.pool_name.as_deref(), Some("LAN10"));

    // PC2 fails with APIPA because R1 has no return route to 192.168.20.1
    let l2_fail = &derived_before.dhcp_leases["pc2"];
    assert!(!l2_fail.ok);
    assert_eq!(l2_fail.ip, "169.254.10.20");
    assert!(l2_fail
        .reason
        .as_deref()
        .unwrap()
        .contains("ip helper-address 10.0.12.1 unreachable"));

    // Add return route on R1 for 192.168.20.0/24 via 10.0.12.2 -> PC2 gets relayed lease!
    net.devices
        .get_mut("r1")
        .unwrap()
        .static_routes
        .push(StaticRoute {
            network: "192.168.20.0".to_string(),
            mask: "255.255.255.0".to_string(),
            next_hop: "10.0.12.2".to_string(),
            ad: 1,
        });
    let derived_after = recompute_topology(&net);
    let l2_ok = &derived_after.dhcp_leases["pc2"];
    assert!(l2_ok.ok, "expected relayed lease: {l2_ok:?}");
    assert_eq!(l2_ok.ip, "192.168.20.2"); // .1 is router_iface IP so skipped
    assert_eq!(l2_ok.server_device_id.as_deref(), Some("r1"));
    assert_eq!(l2_ok.pool_name.as_deref(), Some("LAN20"));
}

// ---------- 9. L2 VLAN/Trunk, Router-on-a-Stick, ACL Hits, NAT Overload ----------

#[test]
fn l2_trunk_roas_acl_hit_counts_and_nat_overload() {
    let mut r1 = make_router("r1", "R1", &["Gi0/0", "Gi0/1"]);
    let mut isp = make_router("isp", "ISP", &["Gi0/0", "Lo0"]);
    let mut sw1 = make_switch("sw1", "SW1", "000c.29aa.0001", &["Fa0/1", "Fa0/2", "Gi0/1"]);

    // VLAN 10 on SW1, trunk to R1 Gi0/0
    sw1.vlans.insert(
        10,
        VlanConfig {
            id: 10,
            name: "USERS".to_string(),
        },
    );
    sw1.interfaces
        .get_mut("FastEthernet0/1")
        .unwrap()
        .access_vlan = Some(10);
    sw1.interfaces
        .get_mut("FastEthernet0/2")
        .unwrap()
        .access_vlan = Some(10);
    {
        let gi1 = sw1.interfaces.get_mut("GigabitEthernet0/1").unwrap();
        gi1.switchport_mode = Some(SwitchportMode::Trunk);
        gi1.trunk_allowed_vlans = Some(vec![10]);
    }

    // R1 subinterface Gi0/0.10 (NAT inside) + Gi0/1 (NAT outside)
    r1.interfaces
        .get_mut("GigabitEthernet0/0")
        .unwrap()
        .admin_up = true;
    let mut sub10 = create_interface("GigabitEthernet0/0.10", DeviceRole::Router, None);
    set_ipv4(&mut sub10, "192.168.10.1", "255.255.255.0");
    sub10.encapsulation_dot1q = Some(10);
    sub10.nat_direction = Some(NatDirection::Inside);
    sub10.access_group_in = Some("WEB_ONLY".to_string());
    r1.interfaces
        .insert("GigabitEthernet0/0.10".to_string(), sub10);

    set_ipv4(
        r1.interfaces.get_mut("GigabitEthernet0/1").unwrap(),
        "203.0.113.2",
        "255.255.255.252",
    );
    r1.interfaces
        .get_mut("GigabitEthernet0/1")
        .unwrap()
        .nat_direction = Some(NatDirection::Outside);
    r1.static_routes.push(StaticRoute {
        network: "0.0.0.0".to_string(),
        mask: "0.0.0.0".to_string(),
        next_hop: "203.0.113.1".to_string(),
        ad: 1,
    });

    // Extended ACL: permit TCP 443, deny TCP 23, permit ICMP (for ping)
    r1.acls.insert(
        "WEB_ONLY".to_string(),
        AclConfig {
            id: "WEB_ONLY".to_string(),
            kind: AclKind::Extended,
            entries: vec![
                AclEntry {
                    action: AclAction::Permit,
                    protocol: AclProtocol::Tcp,
                    src: "192.168.10.0".to_string(),
                    src_wildcard: "0.0.0.255".to_string(),
                    dst: Some("0.0.0.0".to_string()),
                    dst_wildcard: Some("255.255.255.255".to_string()),
                    dst_port: Some(443),
                    hits: 0,
                },
                AclEntry {
                    action: AclAction::Deny,
                    protocol: AclProtocol::Tcp,
                    src: "192.168.10.0".to_string(),
                    src_wildcard: "0.0.0.255".to_string(),
                    dst: Some("0.0.0.0".to_string()),
                    dst_wildcard: Some("255.255.255.255".to_string()),
                    dst_port: Some(23),
                    hits: 0,
                },
            ],
        },
    );

    // NAT ACL 1 permits 192.168.10.0/24; ISP has NO route to 192.168.10.0/24 so return only works if NAT translates to 203.0.113.2!
    r1.acls.insert(
        "1".to_string(),
        AclConfig {
            id: "1".to_string(),
            kind: AclKind::Standard,
            entries: vec![AclEntry {
                action: AclAction::Permit,
                protocol: AclProtocol::Ip,
                src: "192.168.10.0".to_string(),
                src_wildcard: "0.0.0.255".to_string(),
                dst: None,
                dst_wildcard: None,
                dst_port: None,
                hits: 0,
            }],
        },
    );
    r1.nat_overload = Some(NatOverloadConfig {
        acl: "1".to_string(),
        out_interface: "GigabitEthernet0/1".to_string(),
    });

    set_ipv4(
        isp.interfaces.get_mut("GigabitEthernet0/0").unwrap(),
        "203.0.113.1",
        "255.255.255.252",
    );
    set_ipv4(
        isp.interfaces.get_mut("Loopback0").unwrap(),
        "8.8.8.8",
        "255.255.255.255",
    );

    let pc1 = make_pc(
        "pc1",
        "PC1",
        PcConfig {
            mode: PcMode::Static,
            ip: Some("192.168.10.10".to_string()),
            mask: Some("255.255.255.0".to_string()),
            gateway: Some("192.168.10.1".to_string()),
            dns: None,
            ipv6: None,
            ipv6_prefix: None,
            ipv6_gateway: None,
            mac: "00:50:79:66:68:01".to_string(),
        },
    );
    let pc2 = make_pc(
        "pc2",
        "PC2",
        PcConfig {
            mode: PcMode::Static,
            ip: Some("192.168.10.20".to_string()),
            mask: Some("255.255.255.0".to_string()),
            gateway: Some("192.168.10.1".to_string()),
            dns: None,
            ipv6: None,
            ipv6_prefix: None,
            ipv6_gateway: None,
            mac: "00:50:79:66:68:02".to_string(),
        },
    );

    let mut net = make_network(
        vec![r1, isp, sw1, pc1, pc2],
        vec![
            make_link("l1", "pc1", "eth0", "sw1", "Fa0/1"),
            make_link("l2", "pc2", "eth0", "sw1", "Fa0/2"),
            make_link("l3", "sw1", "Gi0/1", "r1", "Gi0/0"),
            make_link("l4", "r1", "Gi0/1", "isp", "Gi0/0"),
        ],
    );

    // Same-VLAN L2 PC1 -> PC2 succeeds
    let l2_ok = simulate_packet(
        &mut net,
        "pc1",
        "192.168.10.20",
        PacketTraceOptions::default(),
    );
    assert!(l2_ok.reachable);
    assert_eq!(l2_ok.hops, vec!["192.168.10.20"]);

    // TCP 443 PC1 -> 8.8.8.8 permitted by ACL and translated by NAT overload
    let https = simulate_packet(
        &mut net,
        "pc1",
        "8.8.8.8",
        PacketTraceOptions {
            protocol: PacketProtocol::Tcp,
            dst_port: Some(443),
        },
    );
    assert!(https.reachable, "expected HTTPS reachable: {https:?}");
    assert_eq!(https.nat_translated, Some(true));
    assert_eq!(https.hops, vec!["203.0.113.1", "8.8.8.8"]);
    assert_eq!(net.nat_translations.len(), 1);
    assert_eq!(net.nat_translations[0].inside_local, "192.168.10.10:1024");
    assert_eq!(net.nat_translations[0].inside_global, "203.0.113.2:1024");
    assert_eq!(net.devices["r1"].acls["WEB_ONLY"].entries[0].hits, 1);
    assert_eq!(net.devices["r1"].acls["1"].entries[0].hits, 1);

    // TCP 23 PC1 -> 8.8.8.8 explicitly denied by ACL
    let telnet = simulate_packet(
        &mut net,
        "pc1",
        "8.8.8.8",
        PacketTraceOptions {
            protocol: PacketProtocol::Tcp,
            dst_port: Some(23),
        },
    );
    assert!(!telnet.reachable);
    assert_eq!(
        telnet.reason.as_deref(),
        Some("blocked by ACL WEB_ONLY (in) on R1 GigabitEthernet0/0.10")
    );
    assert_eq!(net.devices["r1"].acls["WEB_ONLY"].entries[1].hits, 1);

    // ICMP PC1 -> 8.8.8.8 hits implicit deny (no entry hit increments)
    let icmp = simulate_packet(&mut net, "pc1", "8.8.8.8", PacketTraceOptions::default());
    assert!(!icmp.reachable);
    assert_eq!(net.devices["r1"].acls["WEB_ONLY"].entries[0].hits, 1);
    assert_eq!(net.devices["r1"].acls["WEB_ONLY"].entries[1].hits, 1);

    // Clone network independence check
    let mut cloned = clone_network(&net);
    cloned.nat_translations.clear();
    assert_eq!(net.nat_translations.len(), 1);
}

#[test]
fn routing_loop_is_detected() {
    let mut r1 = make_router("r1", "R1", &["Gi0/0"]);
    let mut r2 = make_router("r2", "R2", &["Gi0/0"]);
    set_ipv4(
        r1.interfaces.get_mut("GigabitEthernet0/0").unwrap(),
        "10.0.12.1",
        "255.255.255.252",
    );
    set_ipv4(
        r2.interfaces.get_mut("GigabitEthernet0/0").unwrap(),
        "10.0.12.2",
        "255.255.255.252",
    );
    r1.static_routes.push(StaticRoute {
        network: "198.51.100.0".to_string(),
        mask: "255.255.255.0".to_string(),
        next_hop: "10.0.12.2".to_string(),
        ad: 1,
    });
    r2.static_routes.push(StaticRoute {
        network: "198.51.100.0".to_string(),
        mask: "255.255.255.0".to_string(),
        next_hop: "10.0.12.1".to_string(),
        ad: 1,
    });
    let mut net = make_network(
        vec![r1, r2],
        vec![make_link("l1", "r1", "Gi0/0", "r2", "Gi0/0")],
    );
    let trace = simulate_packet(
        &mut net,
        "r1",
        "198.51.100.1",
        PacketTraceOptions::default(),
    );
    assert!(!trace.reachable);
    assert_eq!(trace.reason.as_deref(), Some("routing loop detected"));
}

#[test]
fn ospf_and_ospfv3_mismatch_guards_and_ipv6_unicast_routing_check() {
    let mut r1 = make_router("r1", "R1", &["Gi0/0", "Lo0"]);
    let mut r2 = make_router("r2", "R2", &["Gi0/0", "Lo0"]);
    set_ipv4(
        r1.interfaces.get_mut("GigabitEthernet0/0").unwrap(),
        "10.0.12.1",
        "255.255.255.252",
    );
    set_ipv4(
        r2.interfaces.get_mut("GigabitEthernet0/0").unwrap(),
        "10.0.12.2",
        "255.255.255.252",
    );
    r1.interfaces
        .get_mut("GigabitEthernet0/0")
        .unwrap()
        .ospf_area = Some(0);
    r2.interfaces
        .get_mut("GigabitEthernet0/0")
        .unwrap()
        .ospf_area = Some(1); // area mismatch

    r1.ospf = Some(OspfConfig {
        process_id: 1,
        router_id: Some("1.1.1.1".to_string()),
        reference_bandwidth: 100,
        passive_interfaces: Vec::new(),
        networks: Vec::new(),
    });
    r2.ospf = Some(OspfConfig {
        process_id: 1,
        router_id: Some("2.2.2.2".to_string()),
        reference_bandwidth: 100,
        passive_interfaces: Vec::new(),
        networks: Vec::new(),
    });

    // OSPFv3 with matching area but mismatched MTU -> EXSTART
    r1.ipv6_unicast_routing = true;
    r2.ipv6_unicast_routing = true;
    r1.ospfv3 = Some(Ospfv3Config {
        process_id: 1,
        router_id: Some("1.1.1.1".to_string()),
        reference_bandwidth: 100,
        passive_interfaces: Vec::new(),
    });
    r2.ospfv3 = Some(Ospfv3Config {
        process_id: 1,
        router_id: Some("2.2.2.2".to_string()),
        reference_bandwidth: 100,
        passive_interfaces: Vec::new(),
    });
    {
        let i1 = r1.interfaces.get_mut("GigabitEthernet0/0").unwrap();
        i1.ipv6_enabled = Some(true);
        i1.ospfv3 = Some(InterfaceOspfv3Config {
            process_id: 1,
            area: 0,
        });
        i1.mtu = 1400;
    }
    {
        let i2 = r2.interfaces.get_mut("GigabitEthernet0/0").unwrap();
        i2.ipv6_enabled = Some(true);
        i2.ospfv3 = Some(InterfaceOspfv3Config {
            process_id: 1,
            area: 0,
        });
        i2.mtu = 1500;
    }
    {
        let lo2 = r2.interfaces.get_mut("Loopback0").unwrap();
        lo2.admin_up = true;
        lo2.ipv6_addresses.push(Ipv6AddressEntry::Global {
            address: "2001:db8:2::2".to_string(),
            prefix: 128,
            eui64: None,
        });
    }

    let mut net = make_network(
        vec![r1, r2],
        vec![make_link("l1", "r1", "Gi0/0", "r2", "Gi0/0")],
    );
    let derived = recompute_topology(&net);
    assert!(derived.ospf_neighbors["r1"].is_empty());
    assert_eq!(derived.ospfv3_neighbors["r1"].len(), 1);
    assert_eq!(
        derived.ospfv3_neighbors["r1"][0].state,
        OspfNeighborState::Exstart
    );

    // Fix area, introduce timer mismatch -> still no OSPF adjacency
    net.devices
        .get_mut("r2")
        .unwrap()
        .interfaces
        .get_mut("GigabitEthernet0/0")
        .unwrap()
        .ospf_area = Some(0);
    net.devices
        .get_mut("r1")
        .unwrap()
        .interfaces
        .get_mut("GigabitEthernet0/0")
        .unwrap()
        .ospf_hello_interval = Some(5);
    assert!(recompute_topology(&net).ospf_neighbors["r1"].is_empty());

    // Disable ipv6_unicast_routing on R1 with a static IPv6 route -> forwarding reports missing ipv6 unicast-routing
    let r2_ll = effective_link_local(&net.devices["r2"].interfaces["GigabitEthernet0/0"]).unwrap();
    net.devices.get_mut("r1").unwrap().ipv6_unicast_routing = false;
    net.devices
        .get_mut("r1")
        .unwrap()
        .ipv6_static_routes
        .push(Ipv6StaticRoute {
            prefix: "2001:db8:2::2".to_string(),
            prefix_length: 128,
            next_hop: Some(r2_ll),
            out_interface: Some("GigabitEthernet0/0".to_string()),
            ad: 1,
        });
    let v6_fail = simulate_packet(
        &mut net,
        "r1",
        "2001:db8:2::2",
        PacketTraceOptions::default(),
    );
    assert!(!v6_fail.reachable);
    assert_eq!(
        v6_fail.reason.as_deref(),
        Some("R1 does not have ipv6 unicast-routing enabled")
    );
}

#[test]
fn l2_trunk_native_vlan_mismatch_blocks_pc_to_pc_and_stp_fastethernet_portchannel_cost() {
    let mut sw1 = make_switch("sw1", "SW1", "000c.29aa.0001", &["Fa0/1", "Fa0/2", "Fa0/3"]);
    let mut sw2 = make_switch("sw2", "SW2", "000c.29aa.0002", &["Fa0/1", "Fa0/2", "Fa0/3"]);
    for sw in [&mut sw1, &mut sw2] {
        sw.vlans.insert(
            10,
            VlanConfig {
                id: 10,
                name: "DATA".to_string(),
            },
        );
        sw.interfaces
            .get_mut("FastEthernet0/3")
            .unwrap()
            .access_vlan = Some(10);
        for iface in ["FastEthernet0/1", "FastEthernet0/2"] {
            let i = sw.interfaces.get_mut(iface).unwrap();
            i.switchport_mode = Some(SwitchportMode::Trunk);
            i.trunk_allowed_vlans = Some(vec![10]);
            i.channel_group = Some(ChannelGroupConfig {
                id: 1,
                mode: EtherChannelMode::Active,
            });
        }
    }
    // Native VLAN mismatch on trunks (SW1 native 99 vs SW2 native 1)
    sw1.interfaces
        .get_mut("FastEthernet0/1")
        .unwrap()
        .trunk_native_vlan = Some(99);
    sw1.interfaces
        .get_mut("FastEthernet0/2")
        .unwrap()
        .trunk_native_vlan = Some(99);

    let pc1 = make_pc(
        "pc1",
        "PC1",
        PcConfig {
            mode: PcMode::Static,
            ip: Some("10.10.10.10".to_string()),
            mask: Some("255.255.255.0".to_string()),
            gateway: None,
            dns: None,
            ipv6: None,
            ipv6_prefix: None,
            ipv6_gateway: None,
            mac: "00:50:79:66:68:01".to_string(),
        },
    );
    let pc2 = make_pc(
        "pc2",
        "PC2",
        PcConfig {
            mode: PcMode::Static,
            ip: Some("10.10.10.20".to_string()),
            mask: Some("255.255.255.0".to_string()),
            gateway: None,
            dns: None,
            ipv6: None,
            ipv6_prefix: None,
            ipv6_gateway: None,
            mac: "00:50:79:66:68:02".to_string(),
        },
    );

    let mut net = make_network(
        vec![sw1, sw2, pc1, pc2],
        vec![
            make_link("l1", "sw1", "Fa0/1", "sw2", "Fa0/1"),
            make_link("l2", "sw1", "Fa0/2", "sw2", "Fa0/2"),
            make_link("l3", "sw1", "Fa0/3", "pc1", "eth0"),
            make_link("l4", "sw2", "Fa0/3", "pc2", "eth0"),
        ],
    );

    // STP MAC tie-break elects SW1 (000c.29aa.0001 < 000c.29aa.0002), FastEthernet 2-member Po1 has cost 12
    let derived = recompute_topology(&net);
    let vlan10_sw1 = derived.stp["sw1"].iter().find(|s| s.vlan == 10).unwrap();
    assert!(vlan10_sw1.is_root);
    let po1 = vlan10_sw1
        .ports
        .iter()
        .find(|p| p.iface == "Port-channel1")
        .unwrap();
    assert_eq!(po1.cost, 12);

    // Native VLAN mismatch blocks L2 PC1 -> PC2
    let blocked = simulate_packet(
        &mut net,
        "pc1",
        "10.10.10.20",
        PacketTraceOptions::default(),
    );
    assert!(!blocked.reachable);
    assert!(blocked
        .reason
        .as_deref()
        .unwrap()
        .contains("no Layer 2 connectivity"));

    // Fix native VLAN on SW2 -> PC1 -> PC2 succeeds
    net.devices
        .get_mut("sw2")
        .unwrap()
        .interfaces
        .get_mut("FastEthernet0/1")
        .unwrap()
        .trunk_native_vlan = Some(99);
    net.devices
        .get_mut("sw2")
        .unwrap()
        .interfaces
        .get_mut("FastEthernet0/2")
        .unwrap()
        .trunk_native_vlan = Some(99);
    let ok = simulate_packet(
        &mut net,
        "pc1",
        "10.10.10.20",
        PacketTraceOptions::default(),
    );
    assert!(ok.reachable);
}

#[test]
fn dhcp_exhausted_pool_and_multi_pc_leases() {
    let mut r1 = make_router("r1", "R1", &["Gi0/0"]);
    let sw1 = make_switch("sw1", "SW1", "000c.29aa.0001", &["Fa0/1", "Fa0/2", "Gi0/1"]);
    // /30 subnet (192.168.50.0/30): only 2 host IPs (.1 = router, .2 = first PC, second PC exhausts pool!)
    set_ipv4(
        r1.interfaces.get_mut("GigabitEthernet0/0").unwrap(),
        "192.168.50.1",
        "255.255.255.252",
    );
    r1.dhcp_pools.insert(
        "TINY".to_string(),
        DhcpPoolConfig {
            name: "TINY".to_string(),
            network: Some("192.168.50.0".to_string()),
            mask: Some("255.255.255.252".to_string()),
            default_router: None,
            dns_server: None,
        },
    );
    let dhcp_pc = |mac: &str| PcConfig {
        mode: PcMode::Dhcp,
        ip: None,
        mask: None,
        gateway: None,
        dns: None,
        ipv6: None,
        ipv6_prefix: None,
        ipv6_gateway: None,
        mac: mac.to_string(),
    };
    let pc1 = make_pc("pc1", "PC1", dhcp_pc("00:50:79:66:68:01"));
    let pc2 = make_pc("pc2", "PC2", dhcp_pc("00:50:79:66:68:02"));

    let net = make_network(
        vec![r1, sw1, pc1, pc2],
        vec![
            make_link("l1", "r1", "Gi0/0", "sw1", "Gi0/1"),
            make_link("l2", "sw1", "Fa0/1", "pc1", "eth0"),
            make_link("l3", "sw1", "Fa0/2", "pc2", "eth0"),
        ],
    );
    let derived = recompute_topology(&net);
    assert!(derived.dhcp_leases["pc1"].ok);
    assert_eq!(derived.dhcp_leases["pc1"].ip, "192.168.50.2");
    assert_eq!(
        derived.dhcp_leases["pc1"].gateway.as_deref(),
        Some("192.168.50.1")
    );
    assert!(!derived.dhcp_leases["pc2"].ok);
    assert_eq!(derived.dhcp_leases["pc2"].ip, "169.254.10.20");
    assert!(derived.dhcp_leases["pc2"]
        .reason
        .as_deref()
        .unwrap()
        .contains("exhausted"));
}

#[test]
fn all_38_labs_construct_empty_networks_and_recompute_cleanly() {
    for lab in lab_catalog() {
        let net = create_empty_network(lab);
        assert_eq!(net.devices.len(), lab.devices.len());
        assert_eq!(net.links.len(), lab.links.len());
        let derived = recompute_topology(&net);
        assert_eq!(derived.links.len(), lab.links.len());
        // Sanity check every check variant parses cleanly
        for check in &lab.checks {
            match check {
                FunctionalCheck::Ping { from, .. }
                | FunctionalCheck::PingBlocked { from, .. }
                | FunctionalCheck::NatActive { from, .. } => {
                    assert!(
                        net.devices.contains_key(from),
                        "lab {} missing {from}",
                        lab.id
                    );
                }
                FunctionalCheck::OspfFull { device, .. }
                | FunctionalCheck::Ospfv3Full { device, .. }
                | FunctionalCheck::DhcpLease { device, .. }
                | FunctionalCheck::EtherChannelUp { device, .. }
                | FunctionalCheck::StpRoot { device, .. }
                | FunctionalCheck::Saved { device, .. } => {
                    assert!(
                        net.devices.contains_key(device),
                        "lab {} missing {device}",
                        lab.id
                    );
                }
            }
        }
    }
}

// ---------- 10. Performance Gate ----------

#[test]
fn perf_engine() {
    let labs = lab_catalog();
    let networks: Vec<(&str, NetworkState)> = labs
        .iter()
        .map(|lab| (lab.id.as_str(), create_empty_network(lab)))
        .collect();

    // Warmup
    for (_, net) in &networks {
        let _ = recompute_topology(net);
    }

    let start = Instant::now();
    let mut slowest_lab = "";
    let mut slowest_ms = 0.0f64;
    let mut link_total = 0usize;

    for (id, net) in &networks {
        let t0 = Instant::now();
        let derived = recompute_topology(net);
        let elapsed_ms = t0.elapsed().as_secs_f64() * 1000.0;
        if elapsed_ms > slowest_ms {
            slowest_ms = elapsed_ms;
            slowest_lab = id;
        }
        link_total += derived.links.len();
    }

    let total_ms = start.elapsed().as_secs_f64() * 1000.0;
    println!(
        "perf_engine: 38 labs recompute_topology total = {total_ms:.3} ms (slowest: {slowest_lab} = {slowest_ms:.3} ms, total links = {link_total})"
    );
    assert!(link_total > 0);

    #[cfg(not(debug_assertions))]
    {
        assert!(
            total_ms < 15.0,
            "perf_engine total {total_ms:.3} ms exceeded 15.0 ms budget"
        );
        assert!(
            slowest_ms < 2.0,
            "perf_engine slowest lab {slowest_lab} ({slowest_ms:.3} ms) exceeded 2.0 ms budget"
        );
    }
}
