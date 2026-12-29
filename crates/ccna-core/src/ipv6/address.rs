use serde::{Deserialize, Serialize};
use thiserror::Error;

pub const IPV6_BITS: u8 = 128;
pub const IPV6_MAX: u128 = u128::MAX;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub struct Ipv6Cidr {
    pub address: u128,
    pub prefix: u8,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Ipv6AddressCount {
    Exact(u128),
    /// `2^128` for a `/0` prefix (does not fit in `u128`).
    All128Bits,
}

#[derive(Debug, Clone, PartialEq, Eq, Error)]
#[error("{0}")]
pub struct Ipv6Error(pub String);

pub fn assert_prefix(prefix: u8) -> Result<(), Ipv6Error> {
    if prefix > IPV6_BITS {
        return Err(Ipv6Error(format!(
            "invalid IPv6 prefix {prefix}: expected an integer from 0 to 128"
        )));
    }
    Ok(())
}

pub fn parse_ipv6(text: &str) -> Result<u128, Ipv6Error> {
    let trimmed = text.trim();

    if trimmed.is_empty() {
        return Err(Ipv6Error(
            "invalid IPv6 address \"\": value is empty".to_string(),
        ));
    }

    if !trimmed.contains(':') {
        return Err(Ipv6Error(format!(
            "invalid IPv6 address \"{text}\": expected at least one colon"
        )));
    }

    if trimmed.contains(":::") {
        return Err(Ipv6Error(format!(
            "invalid IPv6 address \"{text}\": \":::\" is not valid"
        )));
    }

    if trimmed.find("::") != trimmed.rfind("::") {
        return Err(Ipv6Error(format!(
            "invalid IPv6 address \"{text}\": \"::\" may appear only once"
        )));
    }

    let working = expand_embedded_ipv4(trimmed, text)?;

    let (head_text, tail_text, has_compression) = match working.find("::") {
        Some(idx) => (&working[..idx], &working[idx + 2..], true),
        None => (working.as_str(), "", false),
    };

    let head: Vec<&str> = if head_text.is_empty() {
        Vec::new()
    } else {
        head_text.split(':').collect()
    };
    let tail: Vec<&str> = if tail_text.is_empty() {
        Vec::new()
    } else {
        tail_text.split(':').collect()
    };

    for &group in head.iter().chain(tail.iter()) {
        if group.is_empty() {
            return Err(Ipv6Error(format!(
                "invalid IPv6 address \"{text}\": empty group"
            )));
        }
        if group.len() > 4 || !group.bytes().all(|b| b.is_ascii_hexdigit()) {
            return Err(Ipv6Error(format!(
                "invalid IPv6 address \"{text}\": group \"{group}\" is not 1 to 4 hex digits"
            )));
        }
    }

    let provided = head.len() + tail.len();
    if has_compression {
        if provided >= 8 {
            return Err(Ipv6Error(format!(
                "invalid IPv6 address \"{text}\": \"::\" must replace at least one zero group"
            )));
        }
    } else if provided != 8 {
        return Err(Ipv6Error(format!(
            "invalid IPv6 address \"{text}\": expected 8 groups, found {provided}"
        )));
    }

    let mut groups: Vec<&str> = Vec::with_capacity(8);
    groups.extend_from_slice(&head);
    if has_compression {
        groups.extend(std::iter::repeat_n("0", 8 - provided));
        groups.extend_from_slice(&tail);
    }

    let mut value: u128 = 0;
    for group in groups {
        let parsed = u16::from_str_radix(group, 16).map_err(|_| {
            Ipv6Error(format!(
                "invalid IPv6 address \"{text}\": group \"{group}\" is not 1 to 4 hex digits"
            ))
        })?;
        value = (value << 16) | u128::from(parsed);
    }

    Ok(value)
}

fn expand_embedded_ipv4(text: &str, original: &str) -> Result<String, Ipv6Error> {
    let Some(last_colon) = text.rfind(':') else {
        return Ok(text.to_string());
    };
    let token = &text[last_colon + 1..];

    if !token.contains('.') {
        return Ok(text.to_string());
    }

    let parts: Vec<&str> = token.split('.').collect();
    if parts.len() != 4
        || !parts
            .iter()
            .all(|p| !p.is_empty() && p.len() <= 3 && p.bytes().all(|b| b.is_ascii_digit()))
    {
        return Err(Ipv6Error(format!(
            "invalid embedded IPv4 in \"{original}\": \"{token}\" is malformed"
        )));
    }

    let mut octets = [0u16; 4];
    for (idx, part) in parts.iter().enumerate() {
        let octet: u16 = part.parse().map_err(|_| {
            Ipv6Error(format!(
                "invalid embedded IPv4 in \"{original}\": \"{token}\" is malformed"
            ))
        })?;
        if octet > 255 {
            return Err(Ipv6Error(format!(
                "invalid embedded IPv4 in \"{original}\": octet \"{octet}\" out of range"
            )));
        }
        octets[idx] = octet;
    }

    let high = (octets[0] << 8) | octets[1];
    let low = (octets[2] << 8) | octets[3];
    Ok(format!("{}{high:04x}:{low:04x}", &text[..=last_colon]))
}

pub fn format_ipv6(value: u128) -> String {
    let mut groups = [0u16; 8];
    for (i, group) in groups.iter_mut().enumerate() {
        let shift = 112 - (i as u32) * 16;
        *group = ((value >> shift) & 0xffff) as u16;
    }

    let mut best_start: Option<usize> = None;
    let mut best_len: usize = 0;
    let mut current_start: Option<usize> = None;
    let mut current_len: usize = 0;

    for (i, &group) in groups.iter().enumerate() {
        if group == 0 {
            if current_start.is_none() {
                current_start = Some(i);
            }
            current_len += 1;
            if current_len > best_len {
                best_len = current_len;
                best_start = current_start;
            }
        } else {
            current_start = None;
            current_len = 0;
        }
    }

    if best_len < 2 {
        return groups
            .iter()
            .map(|g| format!("{g:x}"))
            .collect::<Vec<_>>()
            .join(":");
    }

    let start = best_start.unwrap_or(0);
    let head = groups[..start]
        .iter()
        .map(|g| format!("{g:x}"))
        .collect::<Vec<_>>()
        .join(":");
    let tail = groups[start + best_len..]
        .iter()
        .map(|g| format!("{g:x}"))
        .collect::<Vec<_>>()
        .join(":");

    format!("{head}::{tail}")
}

pub fn parse_cidr(text: &str) -> Result<Ipv6Cidr, Ipv6Error> {
    let trimmed = text.trim();
    let Some(slash) = trimmed.find('/') else {
        return Ok(Ipv6Cidr {
            address: parse_ipv6(trimmed)?,
            prefix: IPV6_BITS,
        });
    };

    let address = parse_ipv6(&trimmed[..slash])?;
    let prefix_text = &trimmed[slash + 1..];
    if prefix_text.is_empty()
        || prefix_text.len() > 3
        || !prefix_text.bytes().all(|b| b.is_ascii_digit())
    {
        return Err(Ipv6Error(format!("invalid IPv6 prefix \"{prefix_text}\"")));
    }

    let prefix_u16: u16 = prefix_text
        .parse()
        .map_err(|_| Ipv6Error(format!("invalid IPv6 prefix \"{prefix_text}\"")))?;
    if prefix_u16 > u16::from(IPV6_BITS) {
        return Err(Ipv6Error(format!(
            "invalid IPv6 prefix {prefix_u16}: expected an integer from 0 to 128"
        )));
    }

    Ok(Ipv6Cidr {
        address,
        prefix: prefix_u16 as u8,
    })
}

pub fn format_cidr(cidr: Ipv6Cidr) -> Result<String, Ipv6Error> {
    assert_prefix(cidr.prefix)?;
    Ok(format!("{}/{}", format_ipv6(cidr.address), cidr.prefix))
}

pub fn mask_from_prefix(prefix: u8) -> Result<u128, Ipv6Error> {
    assert_prefix(prefix)?;
    if prefix == 0 {
        return Ok(0);
    }
    Ok(u128::MAX << (IPV6_BITS - prefix))
}

pub fn network_address(cidr: Ipv6Cidr) -> Result<Ipv6Cidr, Ipv6Error> {
    let mask = mask_from_prefix(cidr.prefix)?;
    Ok(Ipv6Cidr {
        address: cidr.address & mask,
        prefix: cidr.prefix,
    })
}

pub fn total_addresses(cidr: Ipv6Cidr) -> Result<Ipv6AddressCount, Ipv6Error> {
    assert_prefix(cidr.prefix)?;
    if cidr.prefix == 0 {
        return Ok(Ipv6AddressCount::All128Bits);
    }
    Ok(Ipv6AddressCount::Exact(1u128 << (IPV6_BITS - cidr.prefix)))
}

pub fn contains_address(container: Ipv6Cidr, address: u128) -> Result<bool, Ipv6Error> {
    let mask = mask_from_prefix(container.prefix)?;
    Ok((address & mask) == (container.address & mask))
}

pub fn subnet_at_index(cidr: Ipv6Cidr, index: u64) -> Result<Ipv6Cidr, Ipv6Error> {
    assert_prefix(cidr.prefix)?;
    if cidr.prefix > 64 {
        return Err(Ipv6Error(format!(
            "cannot split {}: a /64 is smaller than the given prefix",
            format_cidr(cidr)?
        )));
    }

    let bits = 64 - cidr.prefix;
    if bits < 64 {
        let count = 1u64 << bits;
        if index >= count {
            return Err(Ipv6Error(format!(
                "index {index} is out of range for {}",
                format_cidr(cidr)?
            )));
        }
    }

    let base = network_address(cidr)?.address;
    Ok(Ipv6Cidr {
        address: base + (u128::from(index) << 64),
        prefix: 64,
    })
}

const MAX_ENUMERABLE_64_BITS: u8 = 24;

pub fn split_into_64s(cidr: Ipv6Cidr) -> Result<Vec<Ipv6Cidr>, Ipv6Error> {
    let base = network_address(cidr)?;

    if base.prefix > 64 {
        return Err(Ipv6Error(format!(
            "cannot split {} into /64 blocks: a /64 is smaller than the given prefix",
            format_cidr(base)?
        )));
    }

    if base.prefix == 64 {
        return Ok(vec![Ipv6Cidr {
            address: base.address,
            prefix: 64,
        }]);
    }

    let bits = 64 - base.prefix;
    if bits > MAX_ENUMERABLE_64_BITS {
        return Err(Ipv6Error(format!(
            "cannot split {}: block count is too large to enumerate",
            format_cidr(base)?
        )));
    }

    let count = 1usize << bits;
    let stride = 1u128 << 64;
    let mut result = Vec::with_capacity(count);
    for i in 0..count {
        result.push(Ipv6Cidr {
            address: base.address + (i as u128) * stride,
            prefix: 64,
        });
    }

    Ok(result)
}
