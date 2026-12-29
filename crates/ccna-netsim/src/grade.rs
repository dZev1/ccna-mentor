use std::collections::HashSet;

use crate::cli::{apply_script, ApplyScriptOptions};
use crate::engine::{recompute_topology, simulate_packet, PacketTraceOptions};
use crate::render::render_running_config;
use crate::state::{clone_network, create_empty_network, extract_semantic_config};
use crate::types::{
    CliMode, DerivedNetwork, DeviceGradeReport, DeviceRole, EtherChannelMemberFlag,
    EtherChannelProtocol, FunctionalCheck, FunctionalCheckResult, LabGradeReport, LabKind,
    NetSimLabSpec, NetworkState, OspfNeighborState, PacketProtocol,
};

/// Builds the starting network state for a lab with all initial configs applied.
pub fn boot_lab_network(spec: &NetSimLabSpec) -> NetworkState {
    let mut network = create_empty_network(spec);
    let opts = ApplyScriptOptions {
        strict: true,
        reset_mode: Some(CliMode::UserExec),
    };
    for dev_template in &spec.devices {
        if dev_template.role == DeviceRole::Pc {
            continue;
        }
        if let Some(cmds) = &dev_template.initial_config {
            if !cmds.is_empty() {
                apply_script(&mut network, &dev_template.id, cmds, opts)
                    .expect("lab initialConfig must be valid IOS CLI");
            }
        }
    }
    network
}

fn apply_solution_onto(network: &mut NetworkState, spec: &NetSimLabSpec) {
    let opts = ApplyScriptOptions {
        strict: true,
        reset_mode: Some(CliMode::UserExec),
    };
    for (device_id, cmds) in &spec.solution {
        if !network.devices.contains_key(device_id) || cmds.is_empty() {
            continue;
        }
        apply_script(network, device_id, cmds, opts).expect("lab solution must be valid IOS CLI");
    }
}

/// Applies the reference solution on top of the initial state to obtain the gold state.
pub fn build_expected_network(spec: &NetSimLabSpec) -> NetworkState {
    let mut expected = boot_lab_network(spec);
    apply_solution_onto(&mut expected, spec);
    expected
}

fn ospf_state_raw(state: OspfNeighborState) -> &'static str {
    match state {
        OspfNeighborState::Full => "FULL",
        OspfNeighborState::Exstart => "EXSTART",
        OspfNeighborState::Init => "INIT",
        OspfNeighborState::Down => "DOWN",
    }
}

fn etherchannel_protocol_str(proto: EtherChannelProtocol) -> &'static str {
    match proto {
        EtherChannelProtocol::Lacp => "LACP",
        EtherChannelProtocol::Pagp => "PAgP",
        EtherChannelProtocol::On => "On",
    }
}

fn run_functional_check(
    network: &NetworkState,
    cached_derived: &mut Option<DerivedNetwork>,
    check: &FunctionalCheck,
) -> FunctionalCheckResult {
    match check {
        FunctionalCheck::Ping { from, to, label } => {
            let mut probe = clone_network(network);
            let res = simulate_packet(&mut probe, from, to, PacketTraceOptions::default());
            FunctionalCheckResult {
                label: label.clone(),
                passed: res.reachable,
                detail: if res.reachable {
                    format!("Reachable ({})", res.hops.join(" -> "))
                } else {
                    res.reason.unwrap_or_else(|| "No response".to_string())
                },
            }
        }
        FunctionalCheck::PingBlocked {
            from,
            to,
            protocol,
            dst_port,
            label,
        } => {
            let mut probe = clone_network(network);
            let res = simulate_packet(
                &mut probe,
                from,
                to,
                PacketTraceOptions {
                    protocol: protocol.unwrap_or(PacketProtocol::Icmp),
                    dst_port: *dst_port,
                },
            );
            FunctionalCheckResult {
                label: label.clone(),
                passed: !res.reachable,
                detail: if !res.reachable {
                    format!(
                        "Correctly blocked ({})",
                        res.reason.as_deref().unwrap_or("denied")
                    )
                } else {
                    "Traffic was permitted but should be blocked".to_string()
                },
            }
        }
        FunctionalCheck::OspfFull {
            device,
            neighbor,
            label,
        } => {
            let derived = cached_derived.get_or_insert_with(|| recompute_topology(network));
            let neighbors = derived
                .ospf_neighbors
                .get(device)
                .map(Vec::as_slice)
                .unwrap_or(&[]);
            let full_match = neighbors
                .iter()
                .find(|n| n.neighbor_device_id == *neighbor && n.state == OspfNeighborState::Full);
            let other = neighbors.iter().find(|n| n.neighbor_device_id == *neighbor);
            FunctionalCheckResult {
                label: label.clone(),
                passed: full_match.is_some(),
                detail: match (full_match, other) {
                    (Some(m), _) => format!(
                        "FULL adjacency with {} on {}",
                        m.neighbor_router_id, m.local_interface
                    ),
                    (None, Some(o)) => {
                        let reason_suffix = o
                            .reason
                            .as_deref()
                            .filter(|r| !r.is_empty())
                            .map(|r| format!(" ({r})"))
                            .unwrap_or_default();
                        format!("Current state: {}{reason_suffix}", ospf_state_raw(o.state))
                    }
                    (None, None) => "No OSPF adjacency formed".to_string(),
                },
            }
        }
        FunctionalCheck::Ospfv3Full {
            device,
            neighbor,
            label,
        } => {
            let derived = cached_derived.get_or_insert_with(|| recompute_topology(network));
            let neighbors = derived
                .ospfv3_neighbors
                .get(device)
                .map(Vec::as_slice)
                .unwrap_or(&[]);
            let full_match = neighbors
                .iter()
                .find(|n| n.neighbor_device_id == *neighbor && n.state == OspfNeighborState::Full);
            let other = neighbors.iter().find(|n| n.neighbor_device_id == *neighbor);
            FunctionalCheckResult {
                label: label.clone(),
                passed: full_match.is_some(),
                detail: match (full_match, other) {
                    (Some(m), _) => format!(
                        "OSPFv3 FULL adjacency with {} on {}",
                        m.neighbor_router_id, m.local_interface
                    ),
                    (None, Some(o)) => {
                        let reason_suffix = o
                            .reason
                            .as_deref()
                            .filter(|r| !r.is_empty())
                            .map(|r| format!(" ({r})"))
                            .unwrap_or_default();
                        format!("Current state: {}{reason_suffix}", ospf_state_raw(o.state))
                    }
                    (None, None) => "No OSPFv3 adjacency formed".to_string(),
                },
            }
        }
        FunctionalCheck::DhcpLease { device, label } => {
            let derived = cached_derived.get_or_insert_with(|| recompute_topology(network));
            let lease = derived.dhcp_leases.get(device);
            let passed = lease.is_some_and(|l| l.ok);
            let detail = match lease {
                Some(l) if l.ok => format!(
                    "IP {} / {} (gw {})",
                    l.ip,
                    l.mask,
                    l.gateway.as_deref().unwrap_or("-")
                ),
                Some(l) => l
                    .reason
                    .clone()
                    .unwrap_or_else(|| "No DHCP lease (APIPA)".to_string()),
                None => "No DHCP lease (APIPA)".to_string(),
            };
            FunctionalCheckResult {
                label: label.clone(),
                passed,
                detail,
            }
        }
        FunctionalCheck::EtherChannelUp {
            device,
            group,
            label,
        } => {
            let derived = cached_derived.get_or_insert_with(|| recompute_topology(network));
            let ch = derived
                .ether_channels
                .get(device)
                .and_then(|chs| chs.iter().find(|c| c.group_id == *group));
            let all_bundled = ch.is_some_and(|c| {
                c.up && c
                    .members
                    .iter()
                    .all(|m| m.flag == EtherChannelMemberFlag::P)
            });
            let detail = if all_bundled {
                let c = ch.expect("checked Some");
                format!(
                    "Po{}(SU) {} with {} active ports",
                    c.group_id,
                    etherchannel_protocol_str(c.protocol),
                    c.members.len()
                )
            } else {
                ch.and_then(|c| c.reason.clone())
                    .unwrap_or_else(|| format!("Port-channel {group} down or incomplete"))
            };
            FunctionalCheckResult {
                label: label.clone(),
                passed: all_bundled,
                detail,
            }
        }
        FunctionalCheck::StpRoot {
            device,
            vlan,
            label,
        } => {
            let derived = cached_derived.get_or_insert_with(|| recompute_topology(network));
            let entry = derived
                .stp
                .get(device)
                .and_then(|summaries| summaries.iter().find(|s| s.vlan == *vlan));
            let passed = entry.is_some_and(|e| e.is_root);
            let detail = match entry {
                Some(e) if e.is_root => {
                    format!("Root Bridge for VLAN {vlan} (priority {})", e.priority)
                }
                _ => format!(
                    "Current root for VLAN {vlan}: {}",
                    entry
                        .map(|e| e.root_bridge_id.as_str())
                        .unwrap_or("unknown")
                ),
            };
            FunctionalCheckResult {
                label: label.clone(),
                passed,
                detail,
            }
        }
        FunctionalCheck::NatActive {
            device: _,
            from,
            to,
            label,
        } => {
            let mut probe = clone_network(network);
            let res = simulate_packet(&mut probe, from, to, PacketTraceOptions::default());
            let ok = res.reachable && res.nat_translated == Some(true);
            let detail = if ok {
                "Traffic translated with PAT (inside -> outside)".to_string()
            } else if !res.reachable {
                res.reason
                    .unwrap_or_else(|| "Destination unreachable".to_string())
            } else {
                "Traffic arrived without NAT overload translation (check inside/outside)"
                    .to_string()
            };
            FunctionalCheckResult {
                label: label.clone(),
                passed: ok,
                detail,
            }
        }
        FunctionalCheck::Saved { device, label } => {
            let dev = network.devices.get(device);
            let current = dev
                .map(|d| render_running_config(d).join("\n"))
                .unwrap_or_default();
            let ok = dev
                .and_then(|d| d.saved_config.as_deref())
                .is_some_and(|saved| saved == current);
            FunctionalCheckResult {
                label: label.clone(),
                passed: ok,
                detail: if ok {
                    "running-config matches startup-config".to_string()
                } else {
                    "Configuration not saved (copy running-config startup-config)".to_string()
                },
            }
        }
    }
}

fn dedup_preserve_order(lines: Vec<String>) -> Vec<String> {
    let mut seen = HashSet::with_capacity(lines.len());
    let mut out = Vec::with_capacity(lines.len());
    for line in lines {
        if seen.insert(line.clone()) {
            out.push(line);
        }
    }
    out
}

/// Boson NetSim-style semantic grader:
/// compares each device's canonical running-config against the initial and
/// expected states so abbreviations, command order, and `show` commands are
/// ignored while missing, wrong, and extra configurations are reported clearly.
pub fn grade_lab(spec: &NetSimLabSpec, actual: &NetworkState) -> LabGradeReport {
    let mut cached_derived: Option<DerivedNetwork> = None;
    let check_results: Vec<FunctionalCheckResult> = spec
        .checks
        .iter()
        .map(|check| run_functional_check(actual, &mut cached_derived, check))
        .collect();

    if spec.kind == LabKind::Ctf {
        let passed_checks = check_results.iter().filter(|c| c.passed).count();
        let total_checks = check_results.len();
        let all_checks_passed = check_results.iter().all(|c| c.passed);
        let score = if total_checks == 0 {
            100
        } else {
            ((passed_checks as f64 / total_checks as f64) * 100.0).round() as u8
        };
        return LabGradeReport {
            passed: all_checks_passed,
            score,
            checks: check_results,
            devices: Vec::new(),
            captured_flag: if all_checks_passed {
                spec.ctf.as_ref().map(|c| c.flag.clone())
            } else {
                None
            },
        };
    }

    let initial = boot_lab_network(spec);
    let mut expected = clone_network(&initial);
    apply_solution_onto(&mut expected, spec);

    let mut device_reports: Vec<DeviceGradeReport> = Vec::new();
    let mut total_requirements = check_results.len();
    let mut total_met = check_results.iter().filter(|c| c.passed).count();
    let mut extra_penalty: i32 = 0;

    for dev_template in &spec.devices {
        if dev_template.role == DeviceRole::Pc {
            continue;
        }
        let init_dev = &initial.devices[&dev_template.id];
        let exp_dev = &expected.devices[&dev_template.id];
        let act_dev = &actual.devices[&dev_template.id];

        let init_lines = dedup_preserve_order(extract_semantic_config(init_dev));
        let exp_lines = dedup_preserve_order(extract_semantic_config(exp_dev));
        let act_lines = dedup_preserve_order(extract_semantic_config(act_dev));

        let init_set: HashSet<&str> = init_lines.iter().map(String::as_str).collect();
        let exp_set: HashSet<&str> = exp_lines.iter().map(String::as_str).collect();
        let act_set: HashSet<&str> = act_lines.iter().map(String::as_str).collect();

        let mut matched: Vec<String> = Vec::new();
        let mut missing: Vec<String> = Vec::new();
        let mut extra: Vec<String> = Vec::new();

        // 1. Lines the solution adds or changes relative to initial
        for line in &exp_lines {
            if !init_set.contains(line.as_str()) {
                total_requirements += 1;
                if act_set.contains(line.as_str()) {
                    matched.push(line.clone());
                    total_met += 1;
                } else {
                    missing.push(line.clone());
                }
            }
        }

        // 2. Broken lines in initial that the solution removes
        for line in &init_lines {
            if !exp_set.contains(line.as_str()) {
                total_requirements += 1;
                if !act_set.contains(line.as_str()) {
                    matched.push(format!("no {line}"));
                    total_met += 1;
                } else {
                    missing.push(format!("Remove: {line}"));
                }
            }
        }

        // 3. Baseline lines that both initial and expected keep, accidentally removed by user
        for line in &init_lines {
            if exp_set.contains(line.as_str()) && !act_set.contains(line.as_str()) {
                missing.push(format!("Restore: {line}"));
                total_requirements += 1;
            }
        }

        // 4. Extra lines added by the user that are NOT in expected
        for line in &act_lines {
            if !exp_set.contains(line.as_str()) && !init_set.contains(line.as_str()) {
                extra.push(line.clone());
                extra_penalty += 1;
            }
        }

        if !matched.is_empty() || !missing.is_empty() || !extra.is_empty() {
            device_reports.push(DeviceGradeReport {
                device_id: dev_template.id.clone(),
                hostname: act_dev.hostname.clone(),
                matched,
                missing,
                extra,
            });
        }
    }

    let all_checks_passed = check_results.iter().all(|c| c.passed);
    let no_missing = device_reports.iter().all(|d| d.missing.is_empty());
    let no_extra = device_reports.iter().all(|d| d.extra.is_empty());

    let base_score: i32 = if total_requirements == 0 {
        100
    } else {
        ((total_met as f64 / total_requirements as f64) * 100.0).round() as i32
    };
    let score = (base_score - extra_penalty * 5).clamp(0, 100) as u8;
    let passed = all_checks_passed && no_missing && no_extra;

    LabGradeReport {
        passed,
        score: if passed { 100 } else { score.min(95) },
        checks: check_results,
        devices: device_reports,
        captured_flag: None,
    }
}
