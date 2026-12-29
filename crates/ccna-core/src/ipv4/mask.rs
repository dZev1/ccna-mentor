use super::address::{assert_prefix, format_ipv4, parse_ipv4, IPV4_BITS};
use super::errors::Ipv4Error;

pub fn mask_from_prefix(prefix: u8) -> Result<u32, Ipv4Error> {
    assert_prefix(prefix)?;
    if prefix == 0 {
        return Ok(0);
    }
    Ok(u32::MAX << (IPV4_BITS - prefix))
}

const fn is_contiguous_trailing_ones(value: u32) -> bool {
    (value & value.wrapping_add(1)) == 0
}

pub fn prefix_from_mask(mask: u32) -> Result<u8, Ipv4Error> {
    let host = !mask;
    if !is_contiguous_trailing_ones(host) {
        return Err(Ipv4Error::NonContiguousMask {
            kind: "mask",
            value: format_ipv4(mask),
        });
    }
    Ok(IPV4_BITS - popcount(host))
}

pub const fn is_contiguous_mask(mask: u32) -> bool {
    is_contiguous_trailing_ones(!mask)
}

pub fn wildcard_from_prefix(prefix: u8) -> Result<u32, Ipv4Error> {
    Ok(wildcard_from_mask(mask_from_prefix(prefix)?))
}

pub const fn wildcard_from_mask(mask: u32) -> u32 {
    !mask
}

pub fn prefix_from_wildcard(wildcard: u32) -> Result<u8, Ipv4Error> {
    if !is_contiguous_trailing_ones(wildcard) {
        return Err(Ipv4Error::NonContiguousMask {
            kind: "wildcard",
            value: format_ipv4(wildcard),
        });
    }
    Ok(popcount(!wildcard))
}

pub const fn popcount(value: u32) -> u8 {
    value.count_ones() as u8
}

pub fn format_mask(prefix: u8) -> Result<String, Ipv4Error> {
    Ok(format_ipv4(mask_from_prefix(prefix)?))
}

pub fn format_wildcard(prefix: u8) -> Result<String, Ipv4Error> {
    Ok(format_ipv4(wildcard_from_prefix(prefix)?))
}

pub fn parse_mask(text: &str) -> Result<u32, Ipv4Error> {
    parse_ipv4(text)
}
