use std::time::Instant;

use ccna_netsim::{
    apply_script, autocomplete_command, boot_lab_network, build_expected_network, execute_command,
    find_lab, get_prompt, grade_lab, lab_catalog, recompute_topology, render_help, simulate_packet,
    ApplyScriptOptions, CliMode, LabKind, PacketProtocol, PacketTraceOptions,
};
use serde::Deserialize;

const NETSIM_GOLDEN_JSON: &str = include_str!("../../../tools/parity/golden/netsim.json");

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct GoldenCheck {
    label: String,
    passed: bool,
    detail: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct GoldenLab {
    id: String,
    kind: LabKind,
    initial_passed: bool,
    initial_score: u8,
    initial_checks: Vec<GoldenCheck>,
    expected_passed: bool,
    expected_score: u8,
    expected_checks: Vec<GoldenCheck>,
    captured_flag: Option<String>,
}

#[derive(Debug, Deserialize)]
struct GoldenNetsim {
    count: usize,
    labs: Vec<GoldenLab>,
}

#[test]
fn golden_parity_all_38_labs_initial_and_expected() {
    let golden: GoldenNetsim = serde_json::from_str(NETSIM_GOLDEN_JSON).expect("valid netsim.json");
    let catalog = lab_catalog();
    assert_eq!(golden.count, 38);
    assert_eq!(golden.labs.len(), 38);
    assert_eq!(catalog.len(), 38);

    let mut non_sandbox_passed = 0usize;
    let mut ctf_flags_captured = 0usize;

    for g in &golden.labs {
        let lab = find_lab(&g.id).unwrap_or_else(|| panic!("missing lab {}", g.id));
        assert_eq!(lab.kind, g.kind, "lab {} kind mismatch", g.id);

        // Initial state
        let initial = boot_lab_network(lab);
        let initial_derived = recompute_topology(&initial);
        assert_eq!(
            initial_derived.links.len(),
            lab.links.len(),
            "lab {} derived link count mismatch",
            g.id
        );
        let init_report = grade_lab(lab, &initial);
        assert_eq!(
            init_report.passed, g.initial_passed,
            "lab {} initialPassed mismatch: report={init_report:#?}",
            g.id
        );
        assert_eq!(
            init_report.score, g.initial_score,
            "lab {} initialScore mismatch: report={init_report:#?}",
            g.id
        );
        assert_eq!(
            init_report.checks.len(),
            g.initial_checks.len(),
            "lab {} initialChecks length mismatch",
            g.id
        );
        for (actual_chk, golden_chk) in init_report.checks.iter().zip(&g.initial_checks) {
            assert_eq!(
                actual_chk.label, golden_chk.label,
                "lab {} init check label",
                g.id
            );
            assert_eq!(
                actual_chk.passed, golden_chk.passed,
                "lab {} init check '{}' passed mismatch (actual detail: {}, golden detail: {})",
                g.id, golden_chk.label, actual_chk.detail, golden_chk.detail
            );
            assert_eq!(
                actual_chk.detail, golden_chk.detail,
                "lab {} init check '{}' detail mismatch",
                g.id, golden_chk.label
            );
        }
        assert_eq!(
            init_report.captured_flag, None,
            "lab {} should not capture flag on initial state",
            g.id
        );

        // Expected state
        let expected = build_expected_network(lab);
        let expected_derived = recompute_topology(&expected);
        assert_eq!(expected_derived.links.len(), lab.links.len());
        let exp_report = grade_lab(lab, &expected);
        assert_eq!(
            exp_report.passed, g.expected_passed,
            "lab {} expectedPassed mismatch: report={exp_report:#?}",
            g.id
        );
        assert_eq!(
            exp_report.score, g.expected_score,
            "lab {} expectedScore mismatch: report={exp_report:#?}",
            g.id
        );
        assert_eq!(
            exp_report.checks.len(),
            g.expected_checks.len(),
            "lab {} expectedChecks length mismatch",
            g.id
        );
        for (actual_chk, golden_chk) in exp_report.checks.iter().zip(&g.expected_checks) {
            assert_eq!(
                actual_chk.label, golden_chk.label,
                "lab {} exp check label",
                g.id
            );
            assert_eq!(
                actual_chk.passed, golden_chk.passed,
                "lab {} exp check '{}' passed mismatch (actual detail: {}, golden detail: {})",
                g.id, golden_chk.label, actual_chk.detail, golden_chk.detail
            );
            assert_eq!(
                actual_chk.detail, golden_chk.detail,
                "lab {} exp check '{}' detail mismatch",
                g.id, golden_chk.label
            );
        }
        assert_eq!(
            exp_report.captured_flag, g.captured_flag,
            "lab {} capturedFlag mismatch",
            g.id
        );

        if lab.kind != LabKind::Sandbox {
            assert!(exp_report.passed, "non-sandbox lab {} must pass", g.id);
            assert_eq!(
                exp_report.score, 100,
                "non-sandbox lab {} must score 100",
                g.id
            );
            for dev in &exp_report.devices {
                assert!(
                    dev.missing.is_empty(),
                    "lab {} dev {} missing: {:?}",
                    g.id,
                    dev.device_id,
                    dev.missing
                );
                assert!(
                    dev.extra.is_empty(),
                    "lab {} dev {} extra: {:?}",
                    g.id,
                    dev.device_id,
                    dev.extra
                );
            }
            non_sandbox_passed += 1;
        }
        if lab.kind == LabKind::Ctf {
            assert!(
                exp_report.devices.is_empty(),
                "CTF lab {} must omit device diff",
                g.id
            );
            assert!(
                exp_report.captured_flag.is_some(),
                "CTF lab {} must capture flag",
                g.id
            );
            ctf_flags_captured += 1;
        }
    }

    assert_eq!(non_sandbox_passed, 35);
    assert_eq!(ctf_flags_captured, 5);
}

#[test]
fn cli_modes_abbreviations_direct_submode_and_ctrl_z() {
    let lab = find_lab("d1-basic-router-setup").unwrap();
    let mut net = boot_lab_network(lab);

    assert_eq!(get_prompt(&net.devices["r1"]), "R1>");
    assert_eq!(execute_command(&mut net, "r1", "en").prompt, "R1#");
    assert_eq!(
        execute_command(&mut net, "r1", "conf t").prompt,
        "R1(config)#"
    );
    assert_eq!(
        execute_command(&mut net, "r1", "int g0/0").prompt,
        "R1(config-if)#"
    );
    // Direct submode jump without typing `exit`
    assert_eq!(
        execute_command(&mut net, "r1", "int lo0").prompt,
        "R1(config-if)#"
    );
    assert_eq!(net.devices["r1"].cli_context.as_deref(), Some("Loopback0"));
    // Ctrl-Z jumps straight to privileged EXEC
    assert_eq!(execute_command(&mut net, "r1", "\x1a").prompt, "R1#");
    assert_eq!(net.devices["r1"].cli_mode, CliMode::PrivExec);
    assert_eq!(net.devices["r1"].cli_context, None);

    // Clear returns clear=Some(true)
    assert_eq!(execute_command(&mut net, "r1", "clear").clear, Some(true));

    // Disable and exit return to user-exec
    assert_eq!(execute_command(&mut net, "r1", "disable").prompt, "R1>");
    assert_eq!(execute_command(&mut net, "r1", "en").prompt, "R1#");
    assert_eq!(execute_command(&mut net, "r1", "exit").prompt, "R1>");
}

#[test]
fn cli_reports_ambiguous_incomplete_and_invalid_with_caret() {
    let lab = find_lab("d1-basic-router-setup").unwrap();
    let mut net = boot_lab_network(lab);
    execute_command(&mut net, "r1", "enable");

    let amb = execute_command(&mut net, "r1", "c");
    assert!(amb.output[0].contains("% Ambiguous command"));

    let inc = execute_command(&mut net, "r1", "configure");
    assert_eq!(inc.output[0], "% Incomplete command.");

    let inv = execute_command(&mut net, "r1", "boguscmd");
    assert_eq!(inv.output[0], "^");
    assert_eq!(inv.output[1], "% Invalid input detected at '^' marker.");

    let inv_second = execute_command(&mut net, "r1", "configure bogus");
    assert_eq!(inv_second.output[0], "          ^");
    assert_eq!(
        inv_second.output[1],
        "% Invalid input detected at '^' marker."
    );
}

#[test]
fn cli_contextual_help_tab_completion_do_and_pipes() {
    let lab = find_lab("d1-basic-router-setup").unwrap();
    let mut net = boot_lab_network(lab);
    execute_command(&mut net, "r1", "enable");

    // Root `?` help
    let help = execute_command(&mut net, "r1", "?");
    assert!(help.output.iter().any(|l| l.contains("configure")));

    // Tab completion
    let auto = autocomplete_command(&net, "r1", "conf");
    assert_eq!(auto.completed, "configure ");
    assert!(auto.suggestions.is_empty());

    let amb_tab = autocomplete_command(&net, "r1", "c");
    assert_eq!(amb_tab.completed, "c");
    assert!(amb_tab.suggestions.contains(&"configure".to_string()));
    assert!(amb_tab.suggestions.contains(&"copy".to_string()));

    // `do show running-config | include|exclude|begin|section`
    execute_command(&mut net, "r1", "conf t");
    execute_command(&mut net, "r1", "hostname CORE-R1");
    execute_command(&mut net, "r1", "int lo0");
    execute_command(&mut net, "r1", "ip add 1.1.1.1 255.255.255.255");

    let do_inc = execute_command(&mut net, "r1", "do show running-config | include hostname");
    assert_eq!(do_inc.output, vec!["hostname CORE-R1"]);

    let do_sec = execute_command(&mut net, "r1", "do sh run | sec Loopback0");
    assert_eq!(
        do_sec.output,
        vec![
            "interface Loopback0",
            " ip address 1.1.1.1 255.255.255.255",
            "!",
        ]
    );

    let do_beg = execute_command(&mut net, "r1", "do sh run | begin Loopback0");
    assert_eq!(do_beg.output[0], "interface Loopback0");
    assert_eq!(do_beg.output.last().map(String::as_str), Some("end"));

    let do_exc = execute_command(&mut net, "r1", "do sh run | exclude !");
    assert!(do_exc.output.iter().all(|l| !l.contains('!')));

    // Deep contextual `?` help & multi-word Tab completion
    execute_command(&mut net, "r1", "int g0/0");
    assert!(execute_command(&mut net, "r1", "ip ?")
        .output
        .iter()
        .any(|l| l.contains("address")));
    assert!(execute_command(&mut net, "r1", "ip address ?")
        .output
        .iter()
        .any(|l| l.contains("A.B.C.D")));
    assert!(execute_command(&mut net, "r1", "ip address 192.168.10.1 ?")
        .output
        .iter()
        .any(|l| l.contains("IP subnet mask")));
    assert_eq!(
        execute_command(&mut net, "r1", "ip address 192.168.10.1 255.255.255.0 ?").output,
        vec!["  <cr>"]
    );
    assert_eq!(
        autocomplete_command(&net, "r1", "ip add").completed,
        "ip address "
    );

    // Direct `render_help` check for `do show ip `
    let do_help = render_help(&net.devices["r1"], "do show ip ");
    assert!(do_help.iter().any(|l| l.contains("route")));
    assert!(do_help.iter().any(|l| l.contains("ospf")));
}

#[test]
fn cli_copy_and_write_memory_save_startup_config() {
    let lab = find_lab("d1-basic-router-setup").unwrap();
    let mut net = boot_lab_network(lab);
    execute_command(&mut net, "r1", "enable");

    let before = execute_command(&mut net, "r1", "show startup-config");
    assert_eq!(before.output, vec!["startup-config is not present"]);

    let copy_res = execute_command(&mut net, "r1", "copy running-config startup-config");
    assert!(copy_res.output.iter().any(|l| l == "[OK]"));

    let after = execute_command(&mut net, "r1", "show startup-config");
    assert!(after.output.iter().any(|l| l == "hostname R1"));

    // Modify config and save via `wr`
    execute_command(&mut net, "r1", "conf t");
    execute_command(&mut net, "r1", "hostname R1-NEW");
    execute_command(&mut net, "r1", "end");
    let wr_res = execute_command(&mut net, "r1", "wr");
    assert_eq!(wr_res.output, vec!["Building configuration...", "[OK]"]);
    let after_wr = execute_command(&mut net, "r1", "show startup-config");
    assert!(after_wr.output.iter().any(|l| l == "hostname R1-NEW"));
}

#[test]
fn pc_commands_ipconfig_renew_ping_tracert_arp_and_help() {
    let lab = find_lab("d4-dhcp-server-setup").unwrap();
    let mut net = boot_lab_network(lab);

    let help = execute_command(&mut net, "pc1", "help");
    assert!(help.output.iter().any(|l| l.contains("ipconfig /renew")));
    assert_eq!(
        autocomplete_command(&net, "pc1", "ipc").completed,
        "ipconfig "
    );

    let before = execute_command(&mut net, "pc1", "ipconfig /renew");
    assert!(before.output.join("\n").contains("DHCP request failed"));

    apply_script(
        &mut net,
        "r1",
        &lab.solution["r1"],
        ApplyScriptOptions::default(),
    )
    .unwrap();

    let after = execute_command(&mut net, "pc1", "ipconfig /renew");
    assert!(after.output.join("\n").contains("192.168.10.11"));

    let ping = execute_command(&mut net, "pc1", "ping 1.1.1.1");
    assert!(ping.output.join("\n").contains("0% loss"));

    let trace = execute_command(&mut net, "pc1", "tracert 1.1.1.1");
    assert!(trace.output.join("\n").contains("Trace complete."));

    let arp = execute_command(&mut net, "pc1", "arp -a");
    assert!(arp.output.join("\n").contains("192.168.10.1"));
}

#[test]
fn show_renderers_cover_ipv4_ipv6_switching_security_nat_and_ospfv3() {
    // IPv6 & OSPFv3 show commands
    let v6_lab = find_lab("d3-ospfv3-single-area").unwrap();
    let mut v6_net = build_expected_network(v6_lab);
    execute_command(&mut v6_net, "r1", "enable");
    execute_command(&mut v6_net, "r2", "enable");

    assert!(
        execute_command(&mut v6_net, "r1", "show ipv6 interface brief")
            .output
            .join("\n")
            .contains("2001:db8:1::1/128")
    );
    assert!(execute_command(&mut v6_net, "r2", "show ipv6 route")
        .output
        .join("\n")
        .contains("O   2001:db8:1::1/128"));
    let nbr_out = execute_command(&mut v6_net, "r1", "show ipv6 ospf neighbor")
        .output
        .join("\n");
    assert!(nbr_out.contains("2.2.2.2") && nbr_out.contains("FULL/DR"));
    assert!(
        execute_command(&mut v6_net, "r1", "show ipv6 ospf interface")
            .output
            .join("\n")
            .contains("Area 0")
    );
    assert!(execute_command(&mut v6_net, "r1", "show ipv6 protocols")
        .output
        .join("\n")
        .contains("ospfv3 1"));
    assert!(execute_command(&mut v6_net, "pc1", "ipconfig")
        .output
        .join("\n")
        .contains("2001:db8:30::10/64"));
    assert!(execute_command(&mut v6_net, "pc1", "ping 2001:db8:1::1")
        .output
        .join("\n")
        .contains("0% loss"));

    // EtherChannel + STP + VLAN + Trunk
    let ec_lab = find_lab("d2-etherchannel-lacp").unwrap();
    let mut ec_net = build_expected_network(ec_lab);
    assert!(
        execute_command(&mut ec_net, "sw1", "show etherchannel summary")
            .output
            .join("\n")
            .contains("Po1(SU)")
    );
    assert!(execute_command(&mut ec_net, "sw1", "show spanning-tree")
        .output
        .join("\n")
        .contains("VLAN0001"));
    assert!(execute_command(&mut ec_net, "sw1", "show vlan brief")
        .output
        .join("\n")
        .contains("default"));

    let tr_lab = find_lab("d2-trunk-and-native-vlan").unwrap();
    let mut tr_net = build_expected_network(tr_lab);
    assert!(execute_command(&mut tr_net, "sw1", "show interfaces trunk")
        .output
        .join("\n")
        .contains("802.1q"));

    // Port-security
    let ps_lab = find_lab("d5-port-security").unwrap();
    let mut ps_net = build_expected_network(ps_lab);
    assert!(execute_command(&mut ps_net, "sw1", "show port-security")
        .output
        .join("\n")
        .contains("sticky"));

    // NAT & ACL & DHCP & OSPF & SSH & version
    let nat_lab = find_lab("d4-nat-overload-pat").unwrap();
    let mut nat_net = build_expected_network(nat_lab);
    execute_command(&mut nat_net, "pc1", "ping 203.0.113.1");
    assert!(
        execute_command(&mut nat_net, "edge", "show ip nat translations")
            .output
            .join("\n")
            .contains("icmp")
    );
    assert!(execute_command(&mut nat_net, "edge", "show access-lists")
        .output
        .join("\n")
        .contains("Standard IP access list"));

    let dhcp_lab = find_lab("d4-dhcp-server-setup").unwrap();
    let mut dhcp_net = build_expected_network(dhcp_lab);
    assert!(execute_command(&mut dhcp_net, "r1", "show ip dhcp")
        .output
        .join("\n")
        .contains("Pool "));

    let ospf_lab = find_lab("d3-ospf-single-area").unwrap();
    let mut ospf_net = build_expected_network(ospf_lab);
    assert!(
        execute_command(&mut ospf_net, "r1", "show ip ospf neighbor")
            .output
            .join("\n")
            .contains("FULL/DR")
    );
    assert!(
        execute_command(&mut ospf_net, "r1", "show ip ospf interface")
            .output
            .join("\n")
            .contains("Process ID")
    );
    assert!(execute_command(&mut ospf_net, "r1", "show ip protocols")
        .output
        .join("\n")
        .contains("ospf 1"));
    assert!(execute_command(&mut ospf_net, "r1", "show ip route")
        .output
        .join("\n")
        .contains("O "));
    assert!(
        execute_command(&mut ospf_net, "r1", "show ip interface brief")
            .output
            .join("\n")
            .contains("GigabitEthernet0/0")
    );
    assert!(
        execute_command(&mut ospf_net, "r1", "show interfaces status")
            .output
            .join("\n")
            .contains("GigabitEthernet0/0")
    );

    let ssh_lab = find_lab("d5-ssh-hardening").unwrap();
    let mut ssh_net = build_expected_network(ssh_lab);
    assert!(execute_command(&mut ssh_net, "r1", "show ip ssh")
        .output
        .join("\n")
        .contains("Enabled - version 2.0"));
    assert!(execute_command(&mut ssh_net, "r1", "show version")
        .output
        .join("\n")
        .contains("Cisco IOS Software"));
}

#[test]
fn semantic_grader_handles_order_abbreviations_missing_extra_and_named_ports() {
    // 1. Reverse order + abbreviations + show commands -> 100% pass
    let lab = find_lab("d1-basic-router-setup").unwrap();
    let mut net = boot_lab_network(lab);
    apply_script(
        &mut net,
        "r1",
        &[
            "en",
            "sh ip int br",
            "conf t",
            "int lo0",
            "ip add 1.1.1.1 255.255.255.255",
            "int g0/0",
            "no sh",
            "ip add 192.168.10.1 255.255.255.0",
            "end",
            "sh run",
            "wr",
        ],
        ApplyScriptOptions::default(),
    )
    .unwrap();
    let ok_report = grade_lab(lab, &net);
    assert!(ok_report.passed);
    assert_eq!(ok_report.score, 100);
    assert!(ok_report.devices[0].missing.is_empty());
    assert!(ok_report.devices[0].extra.is_empty());

    // 2. Broken / extra config fails with expected `extra` and score penalty (capped <= 95)
    apply_script(
        &mut net,
        "r1",
        &[
            "en",
            "conf t",
            "int lo99",
            "ip add 9.9.9.9 255.255.255.255",
            "end",
            "wr",
        ],
        ApplyScriptOptions::default(),
    )
    .unwrap();
    let with_extra = grade_lab(lab, &net);
    assert!(!with_extra.passed);
    assert!(with_extra.score <= 95);
    assert!(with_extra.devices[0].missing.is_empty());
    assert!(with_extra.devices[0]
        .extra
        .contains(&"interface Loopback99 > ip address 9.9.9.9 255.255.255.255".to_string()));

    // 3. Remove one required item -> reported in `missing`
    apply_script(
        &mut net,
        "r1",
        &[
            "conf t",
            "no interface Loopback99",
            "no interface Loopback0",
            "end",
            "wr",
        ],
        ApplyScriptOptions::default(),
    )
    .unwrap();
    let with_missing = grade_lab(lab, &net);
    assert!(!with_missing.passed);
    assert!(with_missing.devices[0]
        .missing
        .contains(&"interface Loopback0 > ip address 1.1.1.1 255.255.255.255".to_string()));
    assert!(with_missing.devices[0].extra.is_empty());

    // 4. Named well-known port "telnet" == "23"
    let acl_lab = find_lab("d5-acl-extended-web").unwrap();
    let mut acl_net = boot_lab_network(acl_lab);
    apply_script(
        &mut acl_net,
        "r2",
        &[
            "en",
            "conf t",
            "ip access-list extended BLOCK_TELNET",
            "deny tcp 192.168.10.0 0.0.0.255 host 10.1.1.1 eq telnet",
            "permit ip any any",
            "int g0/1",
            "ip access-group BLOCK_TELNET in",
            "end",
        ],
        ApplyScriptOptions::default(),
    )
    .unwrap();
    let acl_report = grade_lab(acl_lab, &acl_net);
    assert!(acl_report.passed);
    assert_eq!(acl_report.score, 100);
    let telnet_probe = simulate_packet(
        &mut acl_net,
        "pc1",
        "10.1.1.1",
        PacketTraceOptions {
            protocol: PacketProtocol::Tcp,
            dst_port: Some(23),
        },
    );
    assert!(!telnet_probe.reachable);

    // 5. CTF blind mode accepts alternative valid fix without exact config diff
    let ctf_lab = find_lab("ctf-sq01-silent-branch").unwrap();
    let mut ctf_net = boot_lab_network(ctf_lab);
    apply_script(
        &mut ctf_net,
        "sw1",
        &[
            "en",
            "conf t",
            "int g0/1",
            "description Uplink-to-Branch",
            "sw trunk allowed vlan add 20",
            "end",
        ],
        ApplyScriptOptions::default(),
    )
    .unwrap();
    apply_script(
        &mut ctf_net,
        "branch",
        &[
            "en",
            "conf t",
            "int g0/1.10",
            "encapsulation dot1q 10",
            "description VLAN10-GW",
            "end",
        ],
        ApplyScriptOptions::default(),
    )
    .unwrap();
    apply_script(
        &mut ctf_net,
        "hq",
        &[
            "en",
            "conf t",
            "ip route 192.168.0.0 255.255.0.0 10.10.0.2",
            "end",
        ],
        ApplyScriptOptions::default(),
    )
    .unwrap();
    let ctf_report = grade_lab(ctf_lab, &ctf_net);
    assert!(ctf_report.passed);
    assert_eq!(ctf_report.score, 100);
    assert!(ctf_report.devices.is_empty());
    assert_eq!(
        ctf_report.captured_flag,
        ctf_lab.ctf.as_ref().map(|c| c.flag.clone())
    );
}

#[test]
fn cli_validation_rejects_reserved_keys_malformed_acls_and_bad_link_local_routes() {
    let lab = find_lab("d1-basic-router-setup").unwrap();
    let mut net = boot_lab_network(lab);
    execute_command(&mut net, "r1", "enable");
    execute_command(&mut net, "r1", "conf t");

    assert!(execute_command(&mut net, "r1", "ip dhcp pool __proto__")
        .output
        .join("\n")
        .contains("Invalid input"));
    assert!(
        execute_command(&mut net, "r1", "username __proto__ secret hacked")
            .output
            .join("\n")
            .contains("Invalid input")
    );
    assert!(execute_command(&mut net, "r1", "ip dhcp pool constructor")
        .output
        .join("\n")
        .contains("Invalid input"));
    assert!(
        execute_command(&mut net, "r1", "ip access-list extended prototype")
            .output
            .join("\n")
            .contains("Invalid input")
    );

    // toString works fine
    execute_command(&mut net, "r1", "ip access-list extended toString");
    execute_command(&mut net, "r1", "permit ip any any");
    assert_eq!(net.devices["r1"].acls["toString"].entries.len(), 1);

    // ACL kind collision & trailing tokens
    execute_command(&mut net, "r1", "exit");
    assert!(
        execute_command(&mut net, "r1", "ip access-list standard toString")
            .output
            .join("\n")
            .contains("already exists as extended")
    );
    assert!(
        execute_command(&mut net, "r1", "access-list 10 permit 192.168.10.5 bogus")
            .output
            .join("\n")
            .contains("Invalid input")
    );

    // Link-local IPv6 static route without exit interface rejected
    assert!(execute_command(&mut net, "r1", "ipv6 route ::/0 fe80::1")
        .output
        .join("\n")
        .contains("% Interface required"));

    // Strict apply_script returns Err on CLI error
    let err = apply_script(
        &mut net,
        "r1",
        &["definitely-not-a-command"],
        ApplyScriptOptions::default(),
    );
    assert!(err.is_err());
}

#[test]
fn perf_all_38_labs() {
    let labs = lab_catalog();
    assert_eq!(labs.len(), 38);

    // Warm up allocator / caches once (doesn't cache results)
    {
        let warm = build_expected_network(&labs[0]);
        let _ = recompute_topology(&warm);
        let _ = grade_lab(&labs[0], &warm);
    }

    let total_start = Instant::now();
    let mut slowest_ms = 0.0f64;
    let mut slowest_id = "";

    for lab in labs {
        let lab_start = Instant::now();
        let mut net = boot_lab_network(lab);
        for (device_id, cmds) in &lab.solution {
            if !net.devices.contains_key(device_id) || cmds.is_empty() {
                continue;
            }
            apply_script(
                &mut net,
                device_id,
                cmds,
                ApplyScriptOptions {
                    strict: true,
                    reset_mode: Some(CliMode::UserExec),
                },
            )
            .unwrap();
        }
        let _derived = recompute_topology(&net);
        let report = grade_lab(lab, &net);
        if lab.kind != LabKind::Sandbox {
            assert!(report.passed, "lab {} failed in perf run", lab.id);
        }
        let elapsed_ms = lab_start.elapsed().as_secs_f64() * 1000.0;
        if elapsed_ms > slowest_ms {
            slowest_ms = elapsed_ms;
            slowest_id = &lab.id;
        }
    }

    let total_ms = total_start.elapsed().as_secs_f64() * 1000.0;
    println!(
        "perf_all_38_labs: total = {total_ms:.3} ms, slowest = {slowest_ms:.3} ms ({slowest_id})"
    );

    #[cfg(not(debug_assertions))]
    {
        assert!(
            total_ms < 25.0,
            "expected total < 25.0 ms across all 38 labs in release mode, measured {total_ms:.3} ms"
        );
        assert!(
            slowest_ms < 3.0,
            "expected slowest single lab < 3.0 ms in release mode, measured {slowest_ms:.3} ms ({slowest_id})"
        );
    }
}
