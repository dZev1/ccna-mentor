use crate::cli::shared::get_prompt;
use crate::engine::{recompute_topology, simulate_packet, PacketTraceOptions};
use crate::ios_names::{is_valid_ipv4, is_valid_ipv6, normalize_ipv6};
use crate::types::{CliResult, NetworkState, PcMode};

pub fn execute_pc_command(network: &mut NetworkState, device_id: &str, trimmed: &str) -> CliResult {
    let tokens: Vec<&str> = trimmed.split_whitespace().collect();
    let cmd = tokens[0].to_ascii_lowercase();

    let prompt = network
        .devices
        .get(device_id)
        .map(get_prompt)
        .unwrap_or_else(|| "> ".to_string());

    if cmd == "clear" || cmd == "cls" {
        return CliResult {
            output: Vec::new(),
            prompt,
            clear: Some(true),
        };
    }

    if cmd == "help" || cmd == "?" {
        return CliResult {
            output: vec![
                "Available PC commands:".to_string(),
                "  ipconfig            Display IP address, subnet mask, and default gateway"
                    .to_string(),
                "  ipconfig /renew     Request an IP address via DHCP".to_string(),
                "  ping <ip>           Send ICMP echo requests to a destination".to_string(),
                "  tracert <ip>        Trace hops to a destination".to_string(),
                "  arp -a              Display basic ARP table".to_string(),
                "  clear               Clear the screen".to_string(),
            ],
            prompt,
            clear: None,
        };
    }

    if cmd == "ipconfig" {
        if tokens
            .get(1)
            .is_some_and(|t| t.eq_ignore_ascii_case("/renew"))
        {
            if let Some(dev) = network.devices.get_mut(device_id) {
                if let Some(pc) = &mut dev.pc {
                    pc.mode = PcMode::Dhcp;
                }
            }
            let refreshed = recompute_topology(network).dhcp_leases.remove(device_id);
            let is_ok = refreshed.as_ref().is_some_and(|l| l.ok);
            if !is_ok {
                let mut output = vec![
                    "DHCP request failed (DORA timeout).".to_string(),
                    format!(
                        "Autoconfiguration IPv4 Address : {}",
                        refreshed
                            .as_ref()
                            .map(|l| l.ip.as_str())
                            .unwrap_or("169.254.10.20")
                    ),
                    format!(
                        "Subnet Mask                    : {}",
                        refreshed
                            .as_ref()
                            .map(|l| l.mask.as_str())
                            .unwrap_or("255.255.0.0")
                    ),
                ];
                if let Some(reason) = refreshed.as_ref().and_then(|l| l.reason.as_deref()) {
                    if !reason.is_empty() {
                        output.push(format!("Diagnostics                    : {reason}"));
                    }
                }
                return CliResult {
                    output,
                    prompt,
                    clear: None,
                };
            }
            let lease = refreshed.expect("checked ok");
            let mut output = vec![
                format!(
                    "DHCP lease obtained from pool \"{}\":",
                    lease.pool_name.as_deref().unwrap_or("LAN")
                ),
                format!("IPv4 Address    : {}", lease.ip),
                format!("Subnet Mask     : {}", lease.mask),
                format!(
                    "Default Gateway : {}",
                    lease.gateway.as_deref().unwrap_or("(none)")
                ),
            ];
            if let Some(dns) = &lease.dns {
                if !dns.is_empty() {
                    output.push(format!("DNS Server      : {dns}"));
                }
            }
            return CliResult {
                output,
                prompt,
                clear: None,
            };
        }

        let derived = recompute_topology(network);
        let lease = derived.dhcp_leases.get(device_id);
        let device = &network.devices[device_id];
        let pc = device.pc.as_ref();
        let has_ipv6 = pc
            .and_then(|p| p.ipv6.as_deref())
            .is_some_and(|s| !s.is_empty());

        let mut output = vec![
            format!("Ethernet adapter {}:", device.hostname),
            format!(
                "   Physical Address. . . . : {}",
                pc.map(|p| p.mac.as_str()).unwrap_or("00:50:79:66:68:01")
            ),
            format!(
                "   DHCP Enabled. . . . . . : {}",
                if pc.is_some_and(|p| p.mode == PcMode::Dhcp) {
                    "Yes"
                } else {
                    "No"
                }
            ),
            format!(
                "   IPv4 Address. . . . . . : {}{}",
                lease.map(|l| l.ip.as_str()).unwrap_or("0.0.0.0"),
                if lease.is_some_and(|l| l.ok) {
                    ""
                } else {
                    " (APIPA / no lease)"
                }
            ),
            format!(
                "   Subnet Mask . . . . . . : {}",
                lease.map(|l| l.mask.as_str()).unwrap_or("0.0.0.0")
            ),
            format!(
                "   Default Gateway . . . . : {}",
                lease.and_then(|l| l.gateway.as_deref()).unwrap_or("(none)")
            ),
        ];

        if let Some(pc_cfg) = pc {
            if let Some(v6) = &pc_cfg.ipv6 {
                if !v6.is_empty() {
                    let norm_v6 = normalize_ipv6(v6).unwrap_or_else(|_| v6.clone());
                    let pfx = pc_cfg.ipv6_prefix.unwrap_or(64);
                    output.push(format!("   IPv6 Address. . . . . . : {norm_v6}/{pfx}"));
                    let gw_str = pc_cfg
                        .ipv6_gateway
                        .as_deref()
                        .filter(|s| !s.is_empty())
                        .map(|gw| normalize_ipv6(gw).unwrap_or_else(|_| gw.to_string()))
                        .unwrap_or_else(|| "(none)".to_string());
                    output.push(format!("   IPv6 Default Gateway. . : {gw_str}"));
                }
            }
        }

        if let Some(dns) = lease.and_then(|l| l.dns.as_deref()) {
            if !dns.is_empty() {
                output.push(format!("   DNS Servers . . . . . . : {dns}"));
            }
        }
        if !has_ipv6 {
            if let Some(reason) = lease.and_then(|l| l.reason.as_deref()) {
                if !reason.is_empty() {
                    output.push(format!("   [!] {reason}"));
                }
            }
        }

        return CliResult {
            output,
            prompt,
            clear: None,
        };
    }

    if cmd == "ping" {
        let Some(&target) = tokens.get(1) else {
            return CliResult {
                output: vec!["Usage: ping <ip-address>".to_string()],
                prompt,
                clear: None,
            };
        };
        if !is_valid_ipv4(target) && !is_valid_ipv6(target) {
            return CliResult {
                output: vec!["Usage: ping <ip-address>".to_string()],
                prompt,
                clear: None,
            };
        }
        let res = simulate_packet(network, device_id, target, PacketTraceOptions::default());
        if res.reachable {
            return CliResult {
                output: vec![
                    format!("Pinging {target} with 32 bytes of data:"),
                    format!("Reply from {target}: bytes=32 time=2ms TTL=126"),
                    format!("Reply from {target}: bytes=32 time=1ms TTL=126"),
                    format!("Reply from {target}: bytes=32 time=1ms TTL=126"),
                    format!("Reply from {target}: bytes=32 time=1ms TTL=126"),
                    String::new(),
                    format!(
                        "Ping statistics for {target}: Sent = 4, Received = 4, Lost = 0 (0% loss)"
                    ),
                ],
                prompt,
                clear: None,
            };
        }
        let mut output = vec![
            format!("Pinging {target} with 32 bytes of data:"),
            "Request timed out.".to_string(),
            "Request timed out.".to_string(),
            "Request timed out.".to_string(),
            "Request timed out.".to_string(),
        ];
        if let Some(reason) = &res.reason {
            if !reason.is_empty() {
                output.push(format!("  [Reason: {reason}]"));
            }
        }
        output.push(String::new());
        output.push(format!(
            "Ping statistics for {target}: Sent = 4, Received = 0, Lost = 4 (100% loss)"
        ));
        return CliResult {
            output,
            prompt,
            clear: None,
        };
    }

    if cmd == "tracert" || cmd == "traceroute" {
        let Some(&target) = tokens.get(1) else {
            return CliResult {
                output: vec!["Usage: tracert <ip-address>".to_string()],
                prompt,
                clear: None,
            };
        };
        if !is_valid_ipv4(target) && !is_valid_ipv6(target) {
            return CliResult {
                output: vec!["Usage: tracert <ip-address>".to_string()],
                prompt,
                clear: None,
            };
        }
        let res = simulate_packet(network, device_id, target, PacketTraceOptions::default());
        let mut out = vec![format!(
            "Tracing route to {target} over a maximum of 16 hops:"
        )];
        for (i, hop) in res.hops.iter().enumerate() {
            out.push(format!("  {}    2 ms    1 ms    1 ms  {hop}", i + 1));
        }
        if !res.reachable {
            out.push(format!(
                "  {}     *        *        *     Request timed out.",
                res.hops.len() + 1
            ));
            if let Some(reason) = &res.reason {
                if !reason.is_empty() {
                    out.push(format!("  [Reason: {reason}]"));
                }
            }
        } else {
            out.push("Trace complete.".to_string());
        }
        return CliResult {
            output: out,
            prompt,
            clear: None,
        };
    }

    if cmd == "arp" {
        let derived = recompute_topology(network);
        let lease = derived.dhcp_leases.get(device_id);
        let mut output = vec!["Internet Address      Physical Address      Type".to_string()];
        match lease.and_then(|l| l.gateway.as_deref()) {
            Some(gw) if !gw.is_empty() => {
                output.push(format!("{gw:<21} 000c.2900.0001        dynamic"));
            }
            _ => output.push("(no ARP entries)".to_string()),
        }
        return CliResult {
            output,
            prompt,
            clear: None,
        };
    }

    CliResult {
        output: vec![format!(
            "'{}' is not recognized. Type 'help' for commands.",
            tokens[0]
        )],
        prompt,
        clear: None,
    }
}
