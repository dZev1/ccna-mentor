pub mod config_acl;
pub mod config_global;
pub mod config_interface;
pub mod config_routing;
pub mod pc;
pub mod shared;
pub mod show;
pub mod trees;

use thiserror::Error;

use crate::cli::config_acl::run_named_acl_config;
use crate::cli::config_global::{
    run_dhcp_pool_config, run_global_config, run_line_config, run_vlan_config,
};
use crate::cli::config_interface::run_interface_config;
use crate::cli::config_routing::{run_router_ospf_config, run_router_ospfv3_config};
use crate::cli::pc::execute_pc_command;
use crate::cli::shared::{
    apply_pipe, invalid_at, match_keyword, split_pipe, IosExecOutput, KeywordMatch,
};
use crate::cli::show::run_show_command;
use crate::engine::{simulate_packet, PacketTraceOptions};
use crate::ios_names::{is_valid_ipv4, is_valid_ipv6};
use crate::render::render_running_config;
use crate::types::{CliMode, CliResult, DeviceRole, NetworkState};

pub use crate::cli::shared::get_prompt;
pub use crate::cli::trees::{autocomplete_command, render_help, AutocompleteResult};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ApplyScriptOptions {
    pub strict: bool,
    pub reset_mode: Option<CliMode>,
}

impl Default for ApplyScriptOptions {
    fn default() -> Self {
        Self {
            strict: true,
            reset_mode: None,
        }
    }
}

#[derive(Debug, Error, Clone, PartialEq, Eq)]
pub enum CliScriptError {
    #[error("CLI script error on {device_id} running \"{line}\": {output}")]
    CommandFailed {
        device_id: String,
        line: String,
        output: String,
    },
}

pub fn execute_command(network: &mut NetworkState, device_id: &str, raw_input: &str) -> CliResult {
    let Some(role) = network.devices.get(device_id).map(|d| d.role) else {
        return CliResult {
            output: vec!["% Device not found".to_string()],
            prompt: "> ".to_string(),
            clear: None,
        };
    };

    let trimmed = raw_input.trim();
    if trimmed.is_empty() {
        return CliResult {
            output: Vec::new(),
            prompt: get_prompt(&network.devices[device_id]),
            clear: None,
        };
    }

    if role == DeviceRole::Pc {
        return execute_pc_command(network, device_id, trimmed);
    }

    // Handle Ctrl-Z / end shortcut
    if trimmed == "\x1a" {
        let device = network.devices.get_mut(device_id).expect("checked exists");
        if device.cli_mode != CliMode::UserExec {
            device.cli_mode = CliMode::PrivExec;
            device.cli_context = None;
        }
        return CliResult {
            output: Vec::new(),
            prompt: get_prompt(device),
            clear: None,
        };
    }

    // Context-sensitive `?` help (preserve trailing space before `?`!)
    if let Some(before_question) = trimmed.strip_suffix('?') {
        let device = &network.devices[device_id];
        return CliResult {
            output: render_help(device, before_question),
            prompt: get_prompt(device),
            clear: None,
        };
    }

    let (cmd, pipe) = split_pipe(trimmed);
    if cmd.is_empty() {
        return CliResult {
            output: Vec::new(),
            prompt: get_prompt(&network.devices[device_id]),
            clear: None,
        };
    }

    let tokens: Vec<&str> = cmd.split_whitespace().collect();
    match run_ios_tokens(network, device_id, &tokens, &cmd) {
        IosExecOutput::Clear => CliResult {
            output: Vec::new(),
            prompt: get_prompt(&network.devices[device_id]),
            clear: Some(true),
        },
        IosExecOutput::Lines(lines) => CliResult {
            output: apply_pipe(lines, pipe.as_ref()),
            prompt: get_prompt(&network.devices[device_id]),
            clear: None,
        },
    }
}

fn run_ios_tokens(
    network: &mut NetworkState,
    device_id: &str,
    tokens: &[&str],
    raw: &str,
) -> IosExecOutput {
    let first = tokens[0];
    let mode = network.devices[device_id].cli_mode;

    // `do <exec-cmd>` works from any config mode
    if mode != CliMode::UserExec && mode != CliMode::PrivExec && first.eq_ignore_ascii_case("do") {
        if tokens.len() < 2 {
            return IosExecOutput::Lines(vec!["% Incomplete command.".to_string()]);
        }
        let rest_raw = raw[first.len()..].trim();
        return run_exec_command(network, device_id, &tokens[1..], rest_raw, true);
    }

    if mode == CliMode::UserExec || mode == CliMode::PrivExec {
        return run_exec_command(network, device_id, tokens, raw, mode == CliMode::PrivExec);
    }

    let device = network.devices.get_mut(device_id).expect("checked exists");

    // Common config navigation
    if first.eq_ignore_ascii_case("end") {
        device.cli_mode = CliMode::PrivExec;
        device.cli_context = None;
        return IosExecOutput::Lines(Vec::new());
    }
    if first.eq_ignore_ascii_case("exit")
        || first.eq_ignore_ascii_case("exi")
        || first.eq_ignore_ascii_case("ex")
    {
        if device.cli_mode == CliMode::GlobalConfig {
            device.cli_mode = CliMode::PrivExec;
            device.cli_context = None;
        } else {
            device.cli_mode = CliMode::GlobalConfig;
            device.cli_context = None;
        }
        return IosExecOutput::Lines(Vec::new());
    }

    // Real Cisco IOS allows jumping directly from one config submode to another
    // (e.g. `interface g0/1`, `router ospf 1`, `vlan 20`, `line vty 0 4`) without
    // typing `exit` first.
    if device.cli_mode != CliMode::GlobalConfig && is_direct_submode_switch(device.cli_mode, tokens)
    {
        device.cli_mode = CliMode::GlobalConfig;
        device.cli_context = None;
        return IosExecOutput::Lines(run_global_config(device, tokens, raw));
    }

    let lines = match device.cli_mode {
        CliMode::GlobalConfig => run_global_config(device, tokens, raw),
        CliMode::IfConfig | CliMode::SubifConfig => run_interface_config(device, tokens, raw),
        CliMode::RouterOspf => run_router_ospf_config(device, tokens, raw),
        CliMode::RouterOspfv3 => run_router_ospfv3_config(device, tokens, raw),
        CliMode::VlanConfig => run_vlan_config(device, tokens, raw),
        CliMode::LineConfig => run_line_config(device, tokens, raw),
        CliMode::StdNacl | CliMode::ExtNacl => run_named_acl_config(device, tokens, raw),
        CliMode::DhcpConfig => run_dhcp_pool_config(device, tokens, raw),
        CliMode::UserExec | CliMode::PrivExec => unreachable!("handled above"),
    };
    IosExecOutput::Lines(lines)
}

fn is_direct_submode_switch(mode: CliMode, tokens: &[&str]) -> bool {
    let Some(first) = tokens.first().map(|s| s.to_ascii_lowercase()) else {
        return false;
    };
    if first == "no" {
        return false;
    }
    if "interface".starts_with(&first) && first.len() >= 2 {
        return true;
    }
    if "vlan".starts_with(&first) && first.len() >= 2 {
        return true;
    }
    if "line".starts_with(&first) && first.len() >= 2 {
        return true;
    }
    if "router".starts_with(&first) && first.len() >= 2 {
        if mode != CliMode::RouterOspf {
            return true;
        }
        return tokens
            .get(1)
            .map(|s| s.to_ascii_lowercase())
            .is_some_and(|second| "ospf".starts_with(&second));
    }
    if first == "ip" {
        if let Some(second) = tokens.get(1).map(|s| s.to_ascii_lowercase()) {
            if second.starts_with("access-l") || second.starts_with("dhcp") {
                return true;
            }
        }
    }
    if first == "ipv6" {
        if let Some(second) = tokens.get(1).map(|s| s.to_ascii_lowercase()) {
            if "router".starts_with(&second) && second.len() >= 2 {
                return true;
            }
        }
    }
    false
}

fn run_exec_command(
    network: &mut NetworkState,
    device_id: &str,
    tokens: &[&str],
    raw: &str,
    is_privileged: bool,
) -> IosExecOutput {
    let priv_candidates = [
        "enable",
        "configure",
        "show",
        "copy",
        "write",
        "ping",
        "traceroute",
        "disable",
        "exit",
        "clear",
    ];
    let user_candidates = ["enable", "show", "ping", "traceroute", "exit", "clear"];
    let candidates: &[&str] = if is_privileged {
        &priv_candidates
    } else {
        &user_candidates
    };

    let matched = match match_keyword(tokens[0], candidates) {
        KeywordMatch::Ok(v) => v,
        KeywordMatch::Ambiguous(_) => {
            return IosExecOutput::Lines(vec![format!("% Ambiguous command: \"{raw}\"")])
        }
        KeywordMatch::None => return IosExecOutput::Lines(invalid_at(raw, 0)),
    };

    match matched {
        "clear" => IosExecOutput::Clear,
        "enable" => {
            network.devices.get_mut(device_id).unwrap().cli_mode = CliMode::PrivExec;
            IosExecOutput::Lines(Vec::new())
        }
        "disable" => {
            network.devices.get_mut(device_id).unwrap().cli_mode = CliMode::UserExec;
            IosExecOutput::Lines(Vec::new())
        }
        "exit" => {
            let dev = network.devices.get_mut(device_id).unwrap();
            if dev.cli_mode == CliMode::PrivExec {
                dev.cli_mode = CliMode::UserExec;
            }
            IosExecOutput::Lines(Vec::new())
        }
        "configure" => {
            if tokens.len() < 2 {
                return IosExecOutput::Lines(vec!["% Incomplete command.".to_string()]);
            }
            if !matches!(match_keyword(tokens[1], &["terminal"]), KeywordMatch::Ok(_)) {
                return IosExecOutput::Lines(invalid_at(raw, 1));
            }
            let dev = network.devices.get_mut(device_id).unwrap();
            dev.cli_mode = CliMode::GlobalConfig;
            dev.cli_context = None;
            IosExecOutput::Lines(vec![
                "Enter configuration commands, one per line.  End with CNTL/Z.".to_string(),
            ])
        }
        "write" => {
            if let Some(&sub) = tokens.get(1) {
                if !matches!(match_keyword(sub, &["memory"]), KeywordMatch::Ok(_)) {
                    return IosExecOutput::Lines(invalid_at(raw, 1));
                }
            }
            let dev = network.devices.get_mut(device_id).unwrap();
            dev.saved_config = Some(render_running_config(dev).join("\n"));
            IosExecOutput::Lines(vec![
                "Building configuration...".to_string(),
                "[OK]".to_string(),
            ])
        }
        "copy" => {
            if tokens.len() < 3 {
                return IosExecOutput::Lines(vec!["% Incomplete command.".to_string()]);
            }
            if !matches!(
                match_keyword(tokens[1], &["running-config"]),
                KeywordMatch::Ok(_)
            ) {
                return IosExecOutput::Lines(invalid_at(raw, 1));
            }
            if !matches!(
                match_keyword(tokens[2], &["startup-config"]),
                KeywordMatch::Ok(_)
            ) {
                return IosExecOutput::Lines(invalid_at(raw, 2));
            }
            let dev = network.devices.get_mut(device_id).unwrap();
            dev.saved_config = Some(render_running_config(dev).join("\n"));
            IosExecOutput::Lines(vec![
                "Destination filename [startup-config]? ".to_string(),
                "Building configuration...".to_string(),
                "[OK]".to_string(),
            ])
        }
        "ping" => {
            let Some(&target) = tokens.get(1) else {
                return IosExecOutput::Lines(vec!["% Incomplete command.".to_string()]);
            };
            if !is_valid_ipv4(target) && !is_valid_ipv6(target) {
                return IosExecOutput::Lines(invalid_at(raw, 1));
            }
            let res = simulate_packet(network, device_id, target, PacketTraceOptions::default());
            if res.reachable {
                IosExecOutput::Lines(vec![
                    "Type escape sequence to abort.".to_string(),
                    format!("Sending 5, 100-byte ICMP Echos to {target}, timeout is 2 seconds:"),
                    "!!!!!".to_string(),
                    "Success rate is 100 percent (5/5), round-trip min/avg/max = 1/2/4 ms"
                        .to_string(),
                ])
            } else {
                let mut out = vec![
                    "Type escape sequence to abort.".to_string(),
                    format!("Sending 5, 100-byte ICMP Echos to {target}, timeout is 2 seconds:"),
                    ".....".to_string(),
                ];
                if let Some(reason) = res.reason {
                    if !reason.is_empty() {
                        out.push(format!("! {reason}"));
                    }
                }
                out.push("Success rate is 0 percent (0/5)".to_string());
                IosExecOutput::Lines(out)
            }
        }
        "traceroute" => {
            let Some(&target) = tokens.get(1) else {
                return IosExecOutput::Lines(vec!["% Incomplete command.".to_string()]);
            };
            if !is_valid_ipv4(target) && !is_valid_ipv6(target) {
                return IosExecOutput::Lines(invalid_at(raw, 1));
            }
            let res = simulate_packet(network, device_id, target, PacketTraceOptions::default());
            let mut out = vec![
                "Type escape sequence to abort.".to_string(),
                format!("Tracing the route to {target}"),
            ];
            for (idx, hop) in res.hops.iter().enumerate() {
                out.push(format!("  {} {hop} 2 msec 1 msec 1 msec", idx + 1));
            }
            if !res.reachable {
                out.push(format!("  {}  *  *  *", res.hops.len() + 1));
                if let Some(reason) = res.reason {
                    if !reason.is_empty() {
                        out.push(format!("! {reason}"));
                    }
                }
            }
            IosExecOutput::Lines(out)
        }
        "show" => IosExecOutput::Lines(run_show_command(
            network,
            device_id,
            &tokens[1..],
            raw,
            is_privileged,
        )),
        _ => IosExecOutput::Lines(invalid_at(raw, 0)),
    }
}

/// Runs a sequence of CLI commands against a device and optionally resets it
/// back to a target CLI mode. Returns an error in `strict` mode if any command
/// produces a `% ` CLI error so lab definitions are self-verifying in tests.
pub fn apply_script<S: AsRef<str>>(
    network: &mut NetworkState,
    device_id: &str,
    commands: &[S],
    options: ApplyScriptOptions,
) -> Result<(), CliScriptError> {
    for line_ref in commands {
        let line = line_ref.as_ref();
        let res = execute_command(network, device_id, line);
        if options.strict && res.output.iter().any(|l| l.starts_with("% ")) {
            return Err(CliScriptError::CommandFailed {
                device_id: device_id.to_string(),
                line: line.to_string(),
                output: res.output.join(" "),
            });
        }
    }
    if let (Some(reset_mode), Some(dev)) = (options.reset_mode, network.devices.get_mut(device_id))
    {
        dev.cli_mode = reset_mode;
        dev.cli_context = None;
    }
    Ok(())
}
