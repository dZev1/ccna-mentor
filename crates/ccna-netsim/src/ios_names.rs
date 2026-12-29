use std::collections::BTreeSet;

use ccna_core::ipv4::{
    format_ipv4, format_mask, parse_ipv4, parse_mask, prefix_from_mask, Ipv4Error,
};
use ccna_core::ipv6::{
    contains_address, eui64_from_mac, format_ipv6, is_link_local, link_local_from_mac,
    network_address, parse_cidr, parse_ipv6, Ipv6Cidr, Ipv6Error,
};

use crate::types::{InterfaceConfig, Ipv6AddressEntry};

/// Normalizes Cisco IOS interface abbreviations into canonical full names.
/// Examples:
///  - "g0/0", "gi0/0", "GigabitEthernet0/0" -> "GigabitEthernet0/0"
///  - "g0/0.10" -> "GigabitEthernet0/0.10"
///  - "fa0/1", "f0/1" -> "FastEthernet0/1"
///  - "lo0", "loopback 0" -> "Loopback0"
///  - "po1", "port-channel 1" -> "Port-channel1"
///  - "vl10", "vlan 10" -> "Vlan10"
pub fn normalize_interface_name(raw: &str) -> Option<String> {
    let compact: String = raw.chars().filter(|c| !c.is_whitespace()).collect();
    let bytes = compact.as_bytes();
    let split_idx = bytes
        .iter()
        .position(|b| !(b.is_ascii_alphabetic() || *b == b'-'))?;
    if split_idx == 0 {
        return None;
    }
    let prefix = compact[..split_idx].to_ascii_lowercase();
    let suffix = &compact[split_idx..];
    if !is_valid_interface_suffix(suffix) {
        return None;
    }

    if "gigabitethernet".starts_with(&prefix) && prefix.starts_with('g') {
        return Some(format!("GigabitEthernet{suffix}"));
    }
    if "fastethernet".starts_with(&prefix) && prefix.starts_with('f') {
        return Some(format!("FastEthernet{suffix}"));
    }
    if "ethernet".starts_with(&prefix) && prefix.starts_with('e') {
        if prefix == "eth" {
            return Some(format!("eth{suffix}"));
        }
        return Some(format!("Ethernet{suffix}"));
    }
    if "loopback".starts_with(&prefix) && prefix.starts_with("lo") {
        return Some(format!("Loopback{suffix}"));
    }
    if "port-channel".starts_with(&prefix) && prefix.starts_with("po") {
        return Some(format!("Port-channel{suffix}"));
    }
    if "vlan".starts_with(&prefix) && prefix.starts_with("vl") {
        return Some(format!("Vlan{suffix}"));
    }
    if "serial".starts_with(&prefix) && prefix.starts_with('s') {
        return Some(format!("Serial{suffix}"));
    }
    None
}

/// Validates `\d+(?:/\d+)*(?:\.\d+)?`.
fn is_valid_interface_suffix(suffix: &str) -> bool {
    let (main_part, sub_part) = match suffix.split_once('.') {
        Some((main, sub)) => (main, Some(sub)),
        None => (suffix, None),
    };
    if let Some(sub) = sub_part {
        if sub.is_empty() || !sub.bytes().all(|b| b.is_ascii_digit()) {
            return false;
        }
    }
    !main_part.is_empty()
        && main_part
            .split('/')
            .all(|seg| !seg.is_empty() && seg.bytes().all(|b| b.is_ascii_digit()))
}

/// Short label for topology diagrams (e.g. "GigabitEthernet0/0" -> "Gi0/0").
pub fn short_interface_name(canonical: &str) -> String {
    if let Some(rest) = canonical.strip_prefix("GigabitEthernet") {
        format!("Gi{rest}")
    } else if let Some(rest) = canonical.strip_prefix("FastEthernet") {
        format!("Fa{rest}")
    } else if let Some(rest) = canonical.strip_prefix("Loopback") {
        format!("Lo{rest}")
    } else if let Some(rest) = canonical.strip_prefix("Port-channel") {
        format!("Po{rest}")
    } else if let Some(rest) = canonical.strip_prefix("Serial") {
        format!("Se{rest}")
    } else {
        canonical.to_string()
    }
}

pub fn is_valid_ipv4(value: &str) -> bool {
    parse_ipv4(value).is_ok()
}

pub fn is_valid_subnet_mask(value: &str) -> bool {
    parse_mask(value).and_then(prefix_from_mask).is_ok()
}

pub fn is_valid_wildcard(value: &str) -> bool {
    is_valid_ipv4(value)
}

pub fn ipv4_to_int(ip: &str) -> Result<u32, Ipv4Error> {
    parse_ipv4(ip)
}

pub fn int_to_ipv4(value: u32) -> String {
    format_ipv4(value)
}

pub fn mask_to_prefix(mask: &str) -> Result<u8, Ipv4Error> {
    prefix_from_mask(parse_mask(mask)?)
}

pub fn prefix_to_mask(prefix: u8) -> Result<String, Ipv4Error> {
    format_mask(prefix)
}

pub fn network_of(ip: &str, mask: &str) -> Result<String, Ipv4Error> {
    let net = ipv4_to_int(ip)? & ipv4_to_int(mask)?;
    Ok(int_to_ipv4(net))
}

pub fn same_subnet(ip_a: &str, mask_a: &str, ip_b: &str, mask_b: &str) -> bool {
    if mask_a != mask_b {
        return false;
    }
    match (network_of(ip_a, mask_a), network_of(ip_b, mask_b)) {
        (Ok(net_a), Ok(net_b)) => net_a == net_b,
        _ => false,
    }
}

/// Wildcard match: 0 bits must match, 1 bits are ignored.
pub fn matches_wildcard(ip: &str, base: &str, wildcard: &str) -> bool {
    let (Ok(ip_int), Ok(base_int), Ok(wc_int)) =
        (ipv4_to_int(ip), ipv4_to_int(base), ipv4_to_int(wildcard))
    else {
        return false;
    };
    let care_mask = !wc_int;
    (ip_int & care_mask) == (base_int & care_mask)
}

pub fn ip_in_cidr(ip: &str, network: &str, prefix: u8) -> bool {
    let (Ok(ip_int), Ok(net_int)) = (ipv4_to_int(ip), ipv4_to_int(network)) else {
        return false;
    };
    let mask = if prefix == 0 {
        0u32
    } else if prefix >= 32 {
        u32::MAX
    } else {
        u32::MAX << (32 - prefix)
    };
    (ip_int & mask) == (net_int & mask)
}

pub fn is_valid_ipv6(value: &str) -> bool {
    parse_ipv6(value).is_ok()
}

pub fn normalize_ipv6(value: &str) -> Result<String, Ipv6Error> {
    Ok(format_ipv6(parse_ipv6(value)?))
}

pub fn is_ipv6_link_local(value: &str) -> bool {
    parse_ipv6(value).map(is_link_local).unwrap_or(false)
}

pub fn parse_ipv6_prefix(value: &str) -> Option<(String, u8)> {
    let trimmed = value.trim();
    if !trimmed.contains('/') {
        return None;
    }
    let cidr = parse_cidr(trimmed).ok()?;
    Some((format_ipv6(cidr.address), cidr.prefix))
}

pub fn ipv6_network_of(addr: &str, prefix: u8) -> Result<String, Ipv6Error> {
    let parsed = parse_ipv6(addr)?;
    let net = network_address(Ipv6Cidr {
        address: parsed,
        prefix,
    })?;
    Ok(format_ipv6(net.address))
}

pub fn compute_eui64_address(
    prefix_str: &str,
    prefix_len: u8,
    mac: &str,
) -> Result<String, Ipv6Error> {
    let net = network_address(Ipv6Cidr {
        address: parse_ipv6(prefix_str)?,
        prefix: prefix_len,
    })?
    .address;
    let upper64 = (net >> 64) << 64;
    let iid = u128::from(eui64_from_mac(mac)?);
    Ok(format_ipv6(upper64 | iid))
}

pub fn same_ipv6_subnet(addr_a: &str, prefix_a: u8, addr_b: &str, prefix_b: u8) -> bool {
    if prefix_a != prefix_b {
        return false;
    }
    match (
        ipv6_network_of(addr_a, prefix_a),
        ipv6_network_of(addr_b, prefix_b),
    ) {
        (Ok(net_a), Ok(net_b)) => net_a == net_b,
        _ => false,
    }
}

pub fn ipv6_in_cidr(addr: &str, network: &str, prefix: u8) -> bool {
    let (Ok(addr_int), Ok(net_int)) = (parse_ipv6(addr), parse_ipv6(network)) else {
        return false;
    };
    contains_address(
        Ipv6Cidr {
            address: net_int,
            prefix,
        },
        addr_int,
    )
    .unwrap_or(false)
}

pub fn effective_link_local(iface: &InterfaceConfig) -> Option<String> {
    if !iface.ipv6_enabled.unwrap_or(false) && iface.ipv6_addresses.is_empty() {
        return None;
    }
    for entry in &iface.ipv6_addresses {
        if let Ipv6AddressEntry::LinkLocal { address } = entry {
            return Some(address.clone());
        }
    }
    iface
        .mac
        .as_deref()
        .and_then(|mac| link_local_from_mac(mac).ok())
}

pub fn parse_vlan_list(spec: &str) -> Option<Vec<u16>> {
    let mut result = BTreeSet::new();
    for part in spec.split(',') {
        let trimmed = part.trim();
        if trimmed.is_empty() {
            return None;
        }
        if trimmed.contains('-') {
            let mut parts = trimmed.split('-');
            let start_raw = parts.next()?;
            let end_raw = parts.next()?;
            if parts.next().is_some() {
                return None;
            }
            if start_raw.is_empty()
                || end_raw.is_empty()
                || !start_raw.bytes().all(|b| b.is_ascii_digit())
                || !end_raw.bytes().all(|b| b.is_ascii_digit())
            {
                return None;
            }
            let start: u16 = start_raw.parse().ok()?;
            let end: u16 = end_raw.parse().ok()?;
            if start < 1 || end > 4094 || start > end {
                return None;
            }
            for v in start..=end {
                result.insert(v);
            }
        } else {
            if !trimmed.bytes().all(|b| b.is_ascii_digit()) {
                return None;
            }
            let id: u16 = trimmed.parse().ok()?;
            if !(1..=4094).contains(&id) {
                return None;
            }
            result.insert(id);
        }
    }
    Some(result.into_iter().collect())
}

pub fn format_vlan_list(vlans: &[u16]) -> String {
    let sorted: Vec<u16> = vlans
        .iter()
        .copied()
        .collect::<BTreeSet<_>>()
        .into_iter()
        .collect();
    if sorted.is_empty() {
        return "none".to_string();
    }
    let mut ranges = Vec::new();
    let mut start = sorted[0];
    let mut prev = start;
    for &cur in &sorted[1..] {
        if cur == prev + 1 {
            prev = cur;
        } else {
            if start == prev {
                ranges.push(start.to_string());
            } else {
                ranges.push(format!("{start}-{prev}"));
            }
            start = cur;
            prev = cur;
        }
    }
    if start == prev {
        ranges.push(start.to_string());
    } else {
        ranges.push(format!("{start}-{prev}"));
    }
    ranges.join(",")
}
