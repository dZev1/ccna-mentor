use serde::{Deserialize, Serialize};

use super::errors::Ipv4Error;

pub const IPV4_BITS: u8 = 32;
pub const IPV4_MAX: u32 = u32::MAX;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub struct Ipv4Cidr {
    pub address: u32,
    pub prefix: u8,
}

pub fn assert_prefix(prefix: u8) -> Result<(), Ipv4Error> {
    if prefix > IPV4_BITS {
        return Err(Ipv4Error::InvalidPrefix(prefix.to_string()));
    }
    Ok(())
}

fn is_valid_octet_token(part: &str) -> bool {
    let bytes = part.as_bytes();
    if bytes.is_empty() || bytes.len() > 3 {
        return false;
    }
    if bytes.len() > 1 && bytes[0] == b'0' {
        return false;
    }
    bytes.iter().all(u8::is_ascii_digit)
}

pub fn parse_ipv4(text: &str) -> Result<u32, Ipv4Error> {
    let parts: Vec<&str> = text.trim().split('.').collect();
    if parts.len() != 4 {
        return Err(Ipv4Error::InvalidAddress(format!(
            "invalid IPv4 address \"{text}\": expected four dot separated octets"
        )));
    }

    let mut value: u32 = 0;
    for part in parts {
        if !is_valid_octet_token(part) {
            return Err(Ipv4Error::InvalidAddress(format!(
                "invalid IPv4 address \"{text}\": \"{part}\" is not a valid octet (leading zeros are rejected because they are ambiguous with octal)"
            )));
        }

        let octet: u16 = part.parse().map_err(|_| {
            Ipv4Error::InvalidAddress(format!(
                "invalid IPv4 address \"{text}\": \"{part}\" is not a valid octet"
            ))
        })?;
        if octet > 255 {
            return Err(Ipv4Error::InvalidAddress(format!(
                "invalid IPv4 address \"{text}\": octet {octet} exceeds 255"
            )));
        }

        value = (value << 8) | u32::from(octet as u8);
    }

    Ok(value)
}

pub fn try_parse_ipv4(text: &str) -> Option<u32> {
    parse_ipv4(text).ok()
}

pub const fn ipv4_from_octets(a: u8, b: u8, c: u8, d: u8) -> u32 {
    ((a as u32) << 24) | ((b as u32) << 16) | ((c as u32) << 8) | (d as u32)
}

pub fn format_ipv4(value: u32) -> String {
    format!(
        "{}.{}.{}.{}",
        (value >> 24) & 0xff,
        (value >> 16) & 0xff,
        (value >> 8) & 0xff,
        value & 0xff
    )
}

pub fn parse_cidr(text: &str) -> Result<Ipv4Cidr, Ipv4Error> {
    let trimmed = text.trim();
    let Some(slash) = trimmed.find('/') else {
        return Ok(Ipv4Cidr {
            address: parse_ipv4(trimmed)?,
            prefix: IPV4_BITS,
        });
    };

    let address = parse_ipv4(&trimmed[..slash])?;
    let prefix_text = &trimmed[slash + 1..];
    let bytes = prefix_text.as_bytes();
    if bytes.is_empty() || bytes.len() > 2 || !bytes.iter().all(u8::is_ascii_digit) {
        return Err(Ipv4Error::InvalidPrefix(prefix_text.to_string()));
    }

    let prefix: u8 = prefix_text
        .parse()
        .map_err(|_| Ipv4Error::InvalidPrefix(prefix_text.to_string()))?;
    assert_prefix(prefix)?;

    Ok(Ipv4Cidr { address, prefix })
}

pub fn format_cidr(cidr: Ipv4Cidr) -> Result<String, Ipv4Error> {
    assert_prefix(cidr.prefix)?;
    Ok(format!("{}/{}", format_ipv4(cidr.address), cidr.prefix))
}

pub fn to_hex(value: u32) -> String {
    format!("{value:08X}")
}

pub fn parse_hex(text: &str) -> Result<u32, Ipv4Error> {
    let trimmed = text.trim();
    let stripped = trimmed
        .strip_prefix("0x")
        .or_else(|| trimmed.strip_prefix("0X"))
        .unwrap_or(trimmed);

    if stripped.is_empty() || stripped.len() > 8 || !stripped.bytes().all(|b| b.is_ascii_hexdigit())
    {
        return Err(Ipv4Error::InvalidAddress(format!(
            "invalid hex address \"{text}\""
        )));
    }

    u32::from_str_radix(stripped, 16)
        .map_err(|_| Ipv4Error::InvalidAddress(format!("invalid hex address \"{text}\"")))
}

pub fn to_binary(value: u32) -> String {
    format!(
        "{:08b}.{:08b}.{:08b}.{:08b}",
        (value >> 24) & 0xff,
        (value >> 16) & 0xff,
        (value >> 8) & 0xff,
        value & 0xff
    )
}

pub fn to_nibble_binary(value: u32, group_size: u8) -> String {
    let step = if group_size == 4 { 4 } else { 8 };
    [24u8, 16, 8, 0]
        .into_iter()
        .map(|shift| {
            let octet = (value >> shift) & 0xff;
            if step == 4 {
                format!("{:04b} {:04b}", (octet >> 4) & 0xf, octet & 0xf)
            } else {
                format!("{octet:08b}")
            }
        })
        .collect::<Vec<_>>()
        .join(".")
}
