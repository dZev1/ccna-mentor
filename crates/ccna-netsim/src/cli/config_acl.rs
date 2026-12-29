use crate::cli::shared::{invalid_at, match_keyword, well_known_port, KeywordMatch};
use crate::ios_names::{is_valid_ipv4, is_valid_wildcard};
use crate::types::{AclAction, AclEntry, AclKind, AclProtocol, CliMode, DeviceState};

pub fn run_named_acl_config(device: &mut DeviceState, tokens: &[&str], raw: &str) -> Vec<String> {
    let Some(acl_id) = device.cli_context.clone() else {
        device.cli_mode = CliMode::GlobalConfig;
        return Vec::new();
    };
    let Some(acl) = device.acls.get_mut(&acl_id) else {
        device.cli_mode = CliMode::GlobalConfig;
        return Vec::new();
    };

    let negated = tokens[0].eq_ignore_ascii_case("no");
    let args = if negated { &tokens[1..] } else { tokens };
    let offset = usize::from(negated);
    if args.is_empty() {
        return vec!["% Incomplete command.".to_string()];
    }

    // Allow `no 10` (sequence deletion: 10 = index 0, 20 = index 1...)
    if negated && args[0].bytes().all(|b| b.is_ascii_digit()) {
        if let Ok(seq) = args[0].parse::<usize>() {
            let idx_plus_one = seq / 10;
            if idx_plus_one >= 1 && idx_plus_one - 1 < acl.entries.len() {
                acl.entries.remove(idx_plus_one - 1);
                return Vec::new();
            }
        }
        return vec!["% Sequence number not found".to_string()];
    }

    let entry = match acl.kind {
        AclKind::Standard => parse_standard_acl_entry(args),
        AclKind::Extended => parse_extended_acl_entry(args),
    };
    let Some(entry) = entry else {
        return invalid_at(raw, offset);
    };

    if negated {
        acl.entries.retain(|e| {
            !(e.action == entry.action
                && e.protocol == entry.protocol
                && e.src == entry.src
                && e.src_wildcard == entry.src_wildcard
                && e.dst == entry.dst
                && e.dst_wildcard == entry.dst_wildcard
                && e.dst_port == entry.dst_port)
        });
        return Vec::new();
    }

    acl.entries.push(entry);
    Vec::new()
}

struct ParsedAclAddr {
    addr: String,
    wc: String,
    next: usize,
}

fn parse_acl_address(tokens: &[&str], start: usize) -> Option<ParsedAclAddr> {
    let &tok = tokens.get(start)?;
    if tok.eq_ignore_ascii_case("any") {
        return Some(ParsedAclAddr {
            addr: "0.0.0.0".to_string(),
            wc: "255.255.255.255".to_string(),
            next: start + 1,
        });
    }
    if tok.eq_ignore_ascii_case("host") {
        let &ip = tokens.get(start + 1)?;
        if !is_valid_ipv4(ip) {
            return None;
        }
        return Some(ParsedAclAddr {
            addr: ip.to_string(),
            wc: "0.0.0.0".to_string(),
            next: start + 2,
        });
    }
    if is_valid_ipv4(tok) {
        if let Some(&next) = tokens.get(start + 1) {
            if is_valid_wildcard(next) {
                return Some(ParsedAclAddr {
                    addr: tok.to_string(),
                    wc: next.to_string(),
                    next: start + 2,
                });
            }
        }
        return Some(ParsedAclAddr {
            addr: tok.to_string(),
            wc: "0.0.0.0".to_string(),
            next: start + 1,
        });
    }
    None
}

pub fn parse_standard_acl_entry(args: &[&str]) -> Option<AclEntry> {
    if args.len() < 2 {
        return None;
    }
    let action = match match_keyword(args[0], &["permit", "deny"]) {
        KeywordMatch::Ok("permit") => AclAction::Permit,
        KeywordMatch::Ok("deny") => AclAction::Deny,
        _ => return None,
    };
    let src = parse_acl_address(args, 1)?;
    if src.next != args.len() {
        return None;
    }
    Some(AclEntry {
        action,
        protocol: AclProtocol::Ip,
        src: src.addr,
        src_wildcard: src.wc,
        dst: None,
        dst_wildcard: None,
        dst_port: None,
        hits: 0,
    })
}

fn parse_extended_acl_entry(args: &[&str]) -> Option<AclEntry> {
    if args.len() < 4 {
        return None;
    }
    let action = match match_keyword(args[0], &["permit", "deny"]) {
        KeywordMatch::Ok("permit") => AclAction::Permit,
        KeywordMatch::Ok("deny") => AclAction::Deny,
        _ => return None,
    };
    let protocol = match match_keyword(args[1], &["ip", "tcp", "udp", "icmp"]) {
        KeywordMatch::Ok("ip") => AclProtocol::Ip,
        KeywordMatch::Ok("tcp") => AclProtocol::Tcp,
        KeywordMatch::Ok("udp") => AclProtocol::Udp,
        KeywordMatch::Ok("icmp") => AclProtocol::Icmp,
        _ => return None,
    };
    let src = parse_acl_address(args, 2)?;
    let dst = parse_acl_address(args, src.next)?;

    let mut dst_port: Option<u16> = None;
    if dst.next != args.len() {
        if !args
            .get(dst.next)
            .is_some_and(|t| t.eq_ignore_ascii_case("eq"))
            || args.len() != dst.next + 2
        {
            return None;
        }
        let raw_port = args.get(dst.next + 1)?.to_ascii_lowercase();
        let port_num = match well_known_port(&raw_port) {
            Some(p) => p,
            None => {
                let parsed: u16 = raw_port.parse().ok()?;
                if parsed == 0 {
                    return None;
                }
                parsed
            }
        };
        dst_port = Some(port_num);
    }

    Some(AclEntry {
        action,
        protocol,
        src: src.addr,
        src_wildcard: src.wc,
        dst: Some(dst.addr),
        dst_wildcard: Some(dst.wc),
        dst_port,
        hits: 0,
    })
}
