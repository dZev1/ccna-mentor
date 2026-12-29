use std::path::PathBuf;
use std::time::Instant;

use ccna_core::backup::{
    parse_backup, validate_card_input, validate_question_input, Backup, BackupCounts,
    BackupLabSession, BackupShowSession, BackupSrsCard, BackupUserCard, CardInput,
    LabSessionStatus, PersistedFsrsCard, QuestionInput, UserSource, BACKUP_KIND, BACKUP_VERSION,
};
use ccna_core::content::{
    assert_valid_content, check_content_bundle, hash_content, hash_json_value,
    normalize_option_text, ContentBundle, ContentSource, QuestionOption, QuestionType,
};
use ccna_core::import_tabular::{parse_tabular, ImportFormat, ParseResult};
use ccna_core::ipv4::{
    self, classify_address, format_cidr, format_ipv4, format_mask, format_wildcard, host_range,
    is_broadcast, is_contiguous_mask, is_link_local_ipv4, is_loopback, is_multicast, is_rfc1918,
    is_unspecified, longest_prefix_match, mask_from_prefix, network_address, parse_cidr, parse_hex,
    parse_ipv4, prefix_for_hosts, prefix_from_mask, prefix_from_wildcard, random_private_cidr,
    range_to_cidrs, split_into_equal, summarize, to_binary, to_hex, to_nibble_binary,
    total_addresses, usable_addresses, vlsm, wildcard_from_prefix, AddressClass, HostCountOptions,
    HostRequirement, Ipv4Cidr, Ipv4Error, RouteEntry,
};
use ccna_core::ipv6::{
    self, address_class_name, contains_address as v6_contains_address, eui64_from_mac, format_ipv6,
    format_mac, is_eui64_iid, is_global_unicast, is_link_local, is_multicast as v6_is_multicast,
    is_unique_local, link_local_from_mac, mac_from_eui64, mask_from_prefix as v6_mask_from_prefix,
    network_address as v6_network_address, parse_cidr as v6_parse_cidr, parse_ipv6, parse_mac,
    split_into_64s, subnet_at_index, total_addresses as v6_total_addresses, Ipv6AddressCount,
    Ipv6Cidr,
};
use ccna_core::rng::create_rng;
use serde::Deserialize;

fn golden_path(file: &str) -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../tools/parity/golden")
        .join(file)
}

fn load_golden_str(file: &str) -> String {
    let path = golden_path(file);
    std::fs::read_to_string(&path)
        .unwrap_or_else(|err| panic!("failed to read golden fixture {}: {err}", path.display()))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct FoundationGolden {
    content_hash: String,
    rng: RngGolden,
    ipv4: Ipv4Golden,
    ipv6: Ipv6Golden,
    csv_sample: ParseResult,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RngGolden {
    seed: String,
    ints: Vec<i64>,
    shuffle: Vec<String>,
    sample: Vec<String>,
    non_ascii_seed: String,
}

#[derive(Deserialize)]
struct Ipv4Golden {
    parsed: Vec<Ipv4ParsedGolden>,
    vlsm: VlsmGolden,
    summary: Vec<String>,
}

#[derive(Deserialize)]
struct Ipv4ParsedGolden {
    input: String,
    value: u32,
    formatted: String,
}

#[derive(Deserialize)]
struct VlsmGolden {
    allocations: Vec<VlsmAllocGolden>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct VlsmAllocGolden {
    id: String,
    cidr: String,
    usable_hosts: u64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Ipv6Golden {
    parsed: Vec<Ipv6ParsedGolden>,
    eui64: String,
    link_local: String,
}

#[derive(Deserialize)]
struct Ipv6ParsedGolden {
    input: String,
    hex: String,
    formatted: String,
}

fn load_foundation() -> FoundationGolden {
    serde_json::from_str(&load_golden_str("foundation.json")).expect("valid foundation.json")
}

fn load_content_bundle() -> ContentBundle {
    serde_json::from_str(&load_golden_str("content-bundle.json"))
        .expect("valid content-bundle.json")
}

fn extract_json_float_array(json: &str, key: &str) -> Vec<f64> {
    let needle = format!("\"{key}\": [");
    let start = json
        .find(&needle)
        .unwrap_or_else(|| panic!("missing key {key} in foundation.json"))
        + needle.len();
    let end = json[start..]
        .find(']')
        .unwrap_or_else(|| panic!("unterminated array for {key}"))
        + start;
    json[start..end]
        .split(',')
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|token| {
            token
                .parse::<f64>()
                .unwrap_or_else(|err| panic!("invalid float {token} in {key}: {err}"))
        })
        .collect()
}

#[test]
fn parity_rng_exact_bit_for_bit() {
    let raw = load_golden_str("foundation.json");
    let golden: FoundationGolden = serde_json::from_str(&raw).expect("valid foundation.json");
    let expected_next = extract_json_float_array(&raw, "next");
    let expected_non_ascii_next = extract_json_float_array(&raw, "nonAsciiNext");

    let mut rng = create_rng(&golden.rng.seed);
    let next: Vec<f64> = (0..10).map(|_| rng.next()).collect();
    let ints: Vec<i64> = (0..10).map(|_| rng.int(1, 100)).collect();
    let shuffle: Vec<String> = rng
        .shuffle(&["a", "b", "c", "d", "e", "f", "g"])
        .into_iter()
        .map(str::to_string)
        .collect();
    let sample: Vec<String> = rng
        .sample(&["r1", "r2", "sw1", "sw2", "pc1", "pc2"], 3)
        .unwrap()
        .into_iter()
        .map(str::to_string)
        .collect();

    assert_eq!(next.len(), expected_next.len());
    for (actual, expected) in next.iter().zip(&expected_next) {
        assert_eq!(actual.to_bits(), expected.to_bits());
    }
    assert_eq!(ints, golden.rng.ints);
    assert_eq!(shuffle, golden.rng.shuffle);
    assert_eq!(sample, golden.rng.sample);

    let mut non_ascii = create_rng(&golden.rng.non_ascii_seed);
    let non_ascii_next: Vec<f64> = (0..5).map(|_| non_ascii.next()).collect();
    assert_eq!(non_ascii_next.len(), expected_non_ascii_next.len());
    for (actual, expected) in non_ascii_next.iter().zip(&expected_non_ascii_next) {
        assert_eq!(actual.to_bits(), expected.to_bits());
    }
}

#[test]
fn parity_ipv4_golden_and_edge_cases() {
    let golden = load_foundation();

    for entry in &golden.ipv4.parsed {
        let parsed = parse_ipv4(&entry.input).unwrap();
        assert_eq!(parsed, entry.value);
        assert_eq!(format_ipv4(parsed), entry.formatted);
    }

    let vlsm_res = vlsm(
        parse_cidr("172.16.0.0/22").unwrap(),
        &[
            HostRequirement {
                id: "hq".to_string(),
                hosts: 200,
            },
            HostRequirement {
                id: "branch-a".to_string(),
                hosts: 50,
            },
            HostRequirement {
                id: "branch-b".to_string(),
                hosts: 25,
            },
            HostRequirement {
                id: "wan".to_string(),
                hosts: 2,
            },
        ],
        HostCountOptions::default(),
    )
    .unwrap();

    assert_eq!(
        vlsm_res.allocations.len(),
        golden.ipv4.vlsm.allocations.len()
    );
    for (actual, expected) in vlsm_res
        .allocations
        .iter()
        .zip(&golden.ipv4.vlsm.allocations)
    {
        assert_eq!(actual.id, expected.id);
        assert_eq!(format_cidr(actual.cidr).unwrap(), expected.cidr);
        assert_eq!(
            usable_addresses(actual.cidr, HostCountOptions::default()).unwrap(),
            expected.usable_hosts
        );
    }

    let summary = summarize(&[
        parse_cidr("10.20.0.0/24").unwrap(),
        parse_cidr("10.20.1.0/24").unwrap(),
        parse_cidr("10.20.2.0/24").unwrap(),
        parse_cidr("10.20.3.0/24").unwrap(),
    ])
    .unwrap();
    let summary_str: Vec<String> = summary
        .into_iter()
        .map(|c| format_cidr(c).unwrap())
        .collect();
    assert_eq!(summary_str, golden.ipv4.summary);

    // Leading zeros rejected
    for bad in [
        "192.168.001.1",
        "010.0.0.1",
        "10.0.0",
        "10.0.0.256",
        "10..0.1",
        "",
    ] {
        assert!(matches!(parse_ipv4(bad), Err(Ipv4Error::InvalidAddress(_))));
    }

    // /0 edge case without overflow
    let all = parse_cidr("0.0.0.0/0").unwrap();
    assert_eq!(total_addresses(all).unwrap(), 4_294_967_296);
    assert_eq!(
        usable_addresses(all, HostCountOptions::default()).unwrap(),
        4_294_967_294
    );
    assert_eq!(mask_from_prefix(0).unwrap(), 0);
    assert_eq!(format_mask(0).unwrap(), "0.0.0.0");
    assert_eq!(format_wildcard(0).unwrap(), "255.255.255.255");
    assert_eq!(
        range_to_cidrs(0, u32::MAX)
            .into_iter()
            .map(|c| format_cidr(c).unwrap())
            .collect::<Vec<_>>(),
        vec!["0.0.0.0/0"]
    );
    assert_eq!(
        prefix_for_hosts(4_294_967_294, HostCountOptions::default()).unwrap(),
        0
    );
    assert!(matches!(
        prefix_for_hosts(4_294_967_295, HostCountOptions::default()),
        Err(Ipv4Error::Allocation(_))
    ));

    // /31 RFC 3021 default vs classic
    let p2p = parse_cidr("10.1.1.0/31").unwrap();
    assert_eq!(total_addresses(p2p).unwrap(), 2);
    assert_eq!(
        usable_addresses(p2p, HostCountOptions { rfc3021: true }).unwrap(),
        2
    );
    assert_eq!(
        usable_addresses(p2p, HostCountOptions { rfc3021: false }).unwrap(),
        0
    );
    let rfc_range = host_range(p2p, HostCountOptions { rfc3021: true }).unwrap();
    assert_eq!(format_ipv4(rfc_range.first), "10.1.1.0");
    assert_eq!(format_ipv4(rfc_range.last), "10.1.1.1");
    assert_eq!(rfc_range.count, 2);
    let classic_range = host_range(p2p, HostCountOptions { rfc3021: false }).unwrap();
    assert_eq!(classic_range.count, 0);
    assert_eq!(
        prefix_for_hosts(2, HostCountOptions { rfc3021: true }).unwrap(),
        31
    );
    assert_eq!(
        prefix_for_hosts(2, HostCountOptions { rfc3021: false }).unwrap(),
        30
    );

    // Masks, wildcards, hex, binary, equal splits, LPM, classification, random_private_cidr
    for prefix in 0..=32 {
        assert_eq!(
            prefix_from_mask(mask_from_prefix(prefix).unwrap()).unwrap(),
            prefix
        );
        assert_eq!(
            prefix_from_wildcard(wildcard_from_prefix(prefix).unwrap()).unwrap(),
            prefix
        );
    }
    assert!(!is_contiguous_mask(parse_ipv4("255.0.255.0").unwrap()));
    assert_eq!(to_hex(parse_ipv4("192.168.1.1").unwrap()), "C0A80101");
    assert_eq!(
        parse_hex("0xc0a80101").unwrap(),
        parse_ipv4("192.168.1.1").unwrap()
    );
    assert_eq!(
        to_binary(parse_ipv4("255.255.255.255").unwrap()),
        "11111111.11111111.11111111.11111111"
    );
    assert_eq!(
        to_nibble_binary(parse_ipv4("172.16.0.0").unwrap(), 4),
        "1010 1100.0001 0000.0000 0000.0000 0000"
    );

    let split = split_into_equal(parse_cidr("10.0.5.9/22").unwrap(), 4).unwrap();
    assert_eq!(split.len(), 4);
    assert_eq!(format_cidr(split[0]).unwrap(), "10.0.4.0/24");

    let tie = vlsm(
        parse_cidr("10.0.0.0/22").unwrap(),
        &[
            HostRequirement {
                id: "zeta".to_string(),
                hosts: 10,
            },
            HostRequirement {
                id: "alpha".to_string(),
                hosts: 10,
            },
            HostRequirement {
                id: "mid".to_string(),
                hosts: 100,
            },
        ],
        HostCountOptions::default(),
    )
    .unwrap();
    let tie_ids: Vec<&str> = tie.allocations.iter().map(|a| a.id.as_str()).collect();
    assert_eq!(tie_ids, vec!["mid", "alpha", "zeta"]);

    let routes = vec![
        RouteEntry {
            cidr: parse_cidr("0.0.0.0/0").unwrap(),
            next_hop: Some("default".to_string()),
        },
        RouteEntry {
            cidr: parse_cidr("10.0.0.0/8").unwrap(),
            next_hop: Some("corp".to_string()),
        },
        RouteEntry {
            cidr: parse_cidr("10.1.2.0/24").unwrap(),
            next_hop: Some("floor".to_string()),
        },
    ];
    assert_eq!(
        longest_prefix_match(&routes, parse_ipv4("10.1.2.5").unwrap())
            .unwrap()
            .and_then(|r| r.next_hop.as_deref()),
        Some("floor")
    );

    assert_eq!(classify_address(0), AddressClass::Unspecified);
    assert_eq!(
        classify_address(parse_ipv4("10.0.0.1").unwrap()),
        AddressClass::A
    );
    assert!(is_rfc1918(parse_ipv4("172.16.5.1").unwrap()));
    assert!(is_loopback(parse_ipv4("127.0.0.1").unwrap()));
    assert!(is_link_local_ipv4(parse_ipv4("169.254.1.2").unwrap()));
    assert!(is_multicast(parse_ipv4("224.0.0.5").unwrap()));
    assert!(is_unspecified(0));
    assert!(is_broadcast(u32::MAX));

    let mut rng = create_rng("priv-cidr");
    let priv_net = random_private_cidr(&mut rng, 24).unwrap();
    assert!(is_rfc1918(priv_net.network));
    assert_eq!(
        network_address(Ipv4Cidr {
            address: priv_net.network,
            prefix: 24
        })
        .unwrap()
        .address,
        priv_net.network
    );
    assert!(ipv4::contains_address(parse_cidr(&priv_net.cidr).unwrap(), priv_net.network).unwrap());
}

#[test]
fn parity_ipv6_golden_and_edge_cases() {
    let golden = load_foundation();

    for entry in &golden.ipv6.parsed {
        let parsed = parse_ipv6(&entry.input).unwrap();
        assert_eq!(format!("{parsed:032x}"), entry.hex);
        assert_eq!(format_ipv6(parsed), entry.formatted);
    }

    let iid = eui64_from_mac("00:50:79:66:68:0b").unwrap();
    assert_eq!(format!("{iid:016x}"), golden.ipv6.eui64);
    assert_eq!(
        link_local_from_mac("00:50:79:66:68:0b").unwrap(),
        golden.ipv6.link_local
    );
    assert_eq!(mac_from_eui64(iid).unwrap(), "00:50:79:66:68:0b");
    assert!(is_eui64_iid(iid));
    assert_eq!(
        format_mac(parse_mac("00-50-79-66-68-0B").unwrap()),
        "00:50:79:66:68:0b"
    );

    // Subnetting and classification
    let parsed_cidr = v6_parse_cidr("2001:db8:1234:5678::9/64").unwrap();
    assert_eq!(
        format_ipv6(v6_network_address(parsed_cidr).unwrap().address),
        "2001:db8:1234:5678::"
    );
    assert_eq!(
        v6_total_addresses(Ipv6Cidr {
            address: 0,
            prefix: 0
        })
        .unwrap(),
        Ipv6AddressCount::All128Bits
    );
    assert_eq!(
        v6_total_addresses(Ipv6Cidr {
            address: 0,
            prefix: 64
        })
        .unwrap(),
        Ipv6AddressCount::Exact(1u128 << 64)
    );
    assert!(v6_mask_from_prefix(129).is_err());

    let blocks_60 = split_into_64s(Ipv6Cidr {
        address: parse_ipv6("2001:db8::").unwrap(),
        prefix: 60,
    })
    .unwrap();
    assert_eq!(blocks_60.len(), 16);
    assert_eq!(format_ipv6(blocks_60[15].address), "2001:db8:0:f::");
    assert_eq!(
        subnet_at_index(
            Ipv6Cidr {
                address: parse_ipv6("2001:db8::").unwrap(),
                prefix: 60,
            },
            15
        )
        .unwrap(),
        blocks_60[15]
    );
    assert!(split_into_64s(Ipv6Cidr {
        address: 0,
        prefix: 0
    })
    .is_err());

    assert!(v6_contains_address(
        Ipv6Cidr {
            address: parse_ipv6("2001:db8:1::").unwrap(),
            prefix: 48
        },
        parse_ipv6("2001:db8:1:2::3").unwrap()
    )
    .unwrap());

    assert!(is_link_local(parse_ipv6("fe80::1").unwrap()));
    assert!(is_unique_local(parse_ipv6("fd00::1").unwrap()));
    assert!(v6_is_multicast(parse_ipv6("ff02::1").unwrap()));
    assert!(is_global_unicast(parse_ipv6("2001:db8::1").unwrap()));
    assert_eq!(
        address_class_name(parse_ipv6("fe80::1").unwrap()),
        "link local (fe80::/10)"
    );
    assert_eq!(address_class_name(0), "unspecified");
    assert_eq!(
        ipv6::format_cidr(Ipv6Cidr {
            address: parse_ipv6("fe80::1").unwrap(),
            prefix: 64
        })
        .unwrap(),
        "fe80::1/64"
    );
}

#[test]
fn parity_content_hash_and_validation() {
    let golden = load_foundation();
    let bundle = load_content_bundle();

    let digest = hash_content(&bundle);
    assert_eq!(
        digest,
        "2021c1ac3a37b3028cbe57655b9da079752d0d28974fe0db7ea782fc672e052e"
    );
    assert_eq!(digest, golden.content_hash);

    // Cross-check streaming canonical serializer against generic Value canonicalizer
    let as_value = serde_json::to_value(&bundle).unwrap();
    assert_eq!(hash_json_value(&as_value), digest);

    // Golden bundle must validate with zero issues
    let issues = check_content_bundle(&bundle);
    assert!(
        issues.is_empty(),
        "unexpected validation issues: {issues:?}"
    );
    assert_valid_content(&bundle).unwrap();

    // Negative validation checks
    assert_eq!(normalize_option_text("  Spanning   Tree "), "spanning tree");

    let mut broken = bundle.clone();
    broken.domains[0].weight = 10;
    broken.questions[0].source = ContentSource::Imported;
    broken.questions[0].options[1].text =
        format!("  {}  ", broken.questions[0].options[0].text.to_uppercase());
    let broken_issues = check_content_bundle(&broken);
    assert!(broken_issues
        .iter()
        .any(|i| i.message.contains("add up to 100")));
    assert!(broken_issues.iter().any(|i| i.path.ends_with(".source")));
    assert!(broken_issues
        .iter()
        .any(|i| i.message.contains("duplicate option text")));
    assert!(assert_valid_content(&broken).is_err());
}

#[test]
fn parity_import_tabular_csv_sample() {
    let golden = load_foundation();
    let sample_csv = "front,back,hint,topic\n\"OSPF AD\",\"110\",\"Internal\",\"d3-ospf\"\n\"Static \"\"default\"\"\",\"0.0.0.0/0\",,d3-static-routing\n";
    let parsed = parse_tabular(sample_csv, ImportFormat::Csv).unwrap();
    assert_eq!(parsed, golden.csv_sample);
}

#[test]
fn parity_backup_round_trip_and_validation() {
    let valid_fsrs = r#"{"due":1767226200000,"stability":2.3065,"difficulty":2.11810397,"elapsed_days":0,"scheduled_days":0,"learning_steps":1,"reps":1,"lapses":0,"state":1,"last_review":1767225600000}"#;
    let parsed_fsrs = PersistedFsrsCard::parse_and_validate(valid_fsrs).unwrap();
    assert!(parsed_fsrs.validate());

    // Minimal v1 backup without optional session arrays defaults them to []
    let minimal_json = format!(
        r#"{{
            "kind": "{BACKUP_KIND}",
            "version": {BACKUP_VERSION},
            "exportedAt": "2026-01-01T00:00:00.000Z",
            "contentHash": "2021c1ac3a37b3028cbe57655b9da079752d0d28974fe0db7ea782fc672e052e",
            "settings": {{"exam_date": "2026-03-01"}},
            "imports": [],
            "cards": [{{
                "id": "mi-deck-0",
                "topicId": "d1-osi-tcpip",
                "front": "F",
                "back": "B",
                "hint": null,
                "source": "imported"
            }}],
            "questions": [],
            "srsCards": [{{
                "cardId": "mi-deck-0",
                "fsrsState": {},
                "due": "2026-01-01T00:00:00.000Z",
                "stability": 2.3065,
                "difficulty": 2.11810397,
                "reps": 1,
                "lapses": 0,
                "source": "fsrs-6"
            }}],
            "reviewLog": [],
            "attempts": [],
            "attemptItems": []
        }}"#,
        serde_json::to_string(valid_fsrs).unwrap()
    );

    let mut backup = parse_backup(&minimal_json).unwrap();
    assert!(backup.subnet_sessions.is_empty());
    assert!(backup.show_sessions.is_empty());
    assert!(backup.lab_sessions.is_empty());

    backup.show_sessions.push(BackupShowSession {
        id: "show-1".to_string(),
        ts: "2026-01-01T00:00:00.000Z".to_string(),
        kind: "ip-route".to_string(),
        difficulty: 2,
        seed: "seed-1".to_string(),
        score: 1,
        duration_ms: 2500,
    });
    backup.lab_sessions.push(BackupLabSession {
        id: "lab-sess-1".to_string(),
        lab_id: "lab-01".to_string(),
        status: LabSessionStatus::InProgress,
        started_at: "2026-01-01T00:00:00.000Z".to_string(),
        updated_at: "2026-01-01T00:05:00.000Z".to_string(),
    });

    // Round-trip serialize -> parse_backup
    let serialized = serde_json::to_string(&backup).unwrap();
    let round_tripped: Backup = parse_backup(&serialized).unwrap();
    assert_eq!(round_tripped, backup);
    assert_eq!(
        round_tripped.counts(),
        BackupCounts {
            settings: 1,
            imports: 0,
            cards: 1,
            questions: 0,
            srs_cards: 1,
            review_log: 0,
            attempts: 0,
            attempt_items: 0,
            subnet_sessions: 0,
            show_sessions: 1,
            lab_sessions: 1,
        }
    );

    // Reject corrupt FSRS state payloads
    for bad_state in ["{}", "not-json", r#"{"due":123}"#] {
        let mut bad = backup.clone();
        bad.srs_cards = vec![BackupSrsCard {
            card_id: "mi-deck-0".to_string(),
            fsrs_state: bad_state.to_string(),
            due: "2026-01-01T00:00:00.000Z".to_string(),
            stability: 1.0,
            difficulty: 5.0,
            reps: 0,
            lapses: 0,
            source: "fsrs-6".to_string(),
        }];
        assert!(bad.validate().is_err(), "expected failure for {bad_state}");
    }

    // Reject wrong kind, wrong version, and shipped `original` card source
    let mut wrong_kind = backup.clone();
    wrong_kind.kind = "other".to_string();
    assert!(wrong_kind.validate().is_err());

    let mut wrong_version = backup.clone();
    wrong_version.version = 2;
    assert!(wrong_version.validate().is_err());

    let shipped_card_json = serialized.replace(r#""source":"imported""#, r#""source":"original""#);
    assert!(parse_backup(&shipped_card_json).is_err());

    let mut empty_front = backup.clone();
    empty_front.cards = vec![BackupUserCard {
        id: "mi-deck-0".to_string(),
        topic_id: "d1-osi-tcpip".to_string(),
        front: String::new(),
        back: "B".to_string(),
        hint: None,
        source: UserSource::Custom,
    }];
    assert!(empty_front.validate().is_err());

    // Validate CardInput and QuestionInput helpers
    let card_in = validate_card_input(&CardInput {
        topic_id: "d1-osi-tcpip".to_string(),
        front: "  ¿Qué es OSI? ".to_string(),
        back: " Modelo de 7 capas ".to_string(),
        hint: Some(" 7 capas ".to_string()),
    })
    .unwrap();
    assert_eq!(card_in.front, "¿Qué es OSI?");
    assert_eq!(card_in.hint.as_deref(), Some("7 capas"));

    let q_in = validate_question_input(&QuestionInput {
        topic_id: "d1-osi-tcpip".to_string(),
        kind: QuestionType::Single,
        stem: "¿Qué es OSI?".to_string(),
        options: vec![
            QuestionOption {
                id: "a".to_string(),
                text: "Un modelo".to_string(),
            },
            QuestionOption {
                id: "b".to_string(),
                text: "Un protocolo".to_string(),
            },
        ],
        correct: vec!["a".to_string()],
        explanation: String::new(),
        difficulty: 2,
        tags: Vec::new(),
    })
    .unwrap();
    assert_eq!(q_in.difficulty, 2);
}

#[test]
fn perf_hash() {
    let bundle = load_content_bundle();
    const RUNS: u32 = 100;

    // Warm-up run
    let expected = hash_content(&bundle);
    assert_eq!(
        expected,
        "2021c1ac3a37b3028cbe57655b9da079752d0d28974fe0db7ea782fc672e052e"
    );

    let start = Instant::now();
    for _ in 0..RUNS {
        let digest = std::hint::black_box(hash_content(std::hint::black_box(&bundle)));
        debug_assert_eq!(digest, expected);
    }
    let elapsed = start.elapsed();
    let avg_ms = (elapsed.as_secs_f64() * 1000.0) / f64::from(RUNS);
    println!("perf_hash: {RUNS} runs in {elapsed:?} (avg = {avg_ms:.4} ms/run)");

    #[cfg(not(debug_assertions))]
    assert!(
        avg_ms < 0.50,
        "hash_content average latency {avg_ms:.4} ms exceeded 0.50 ms release budget"
    );
}
