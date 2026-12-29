use super::address::{assert_prefix, format_ipv4, Ipv4Cidr, IPV4_BITS};
use super::errors::Ipv4Error;
use super::mask::mask_from_prefix;

pub const MAX_ADDRESSES: u64 = 1u64 << IPV4_BITS;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct HostCountOptions {
    /// RFC 3021 point-to-point links. Defaults to `true` so a `/31` has 2 usable hosts.
    pub rfc3021: bool,
}

impl Default for HostCountOptions {
    fn default() -> Self {
        Self { rfc3021: true }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct HostRange {
    pub first: u32,
    pub last: u32,
    pub count: u64,
}

pub fn total_addresses(cidr: Ipv4Cidr) -> Result<u64, Ipv4Error> {
    assert_prefix(cidr.prefix)?;
    Ok(1u64 << (IPV4_BITS - cidr.prefix))
}

pub fn usable_addresses(cidr: Ipv4Cidr, options: HostCountOptions) -> Result<u64, Ipv4Error> {
    assert_prefix(cidr.prefix)?;
    let host_bits = IPV4_BITS - cidr.prefix;
    match host_bits {
        0 => Ok(1),
        1 => Ok(if options.rfc3021 { 2 } else { 0 }),
        _ => Ok((1u64 << host_bits) - 2),
    }
}

pub fn network_address(cidr: Ipv4Cidr) -> Result<Ipv4Cidr, Ipv4Error> {
    let mask = mask_from_prefix(cidr.prefix)?;
    Ok(Ipv4Cidr {
        address: cidr.address & mask,
        prefix: cidr.prefix,
    })
}

pub fn broadcast_address(cidr: Ipv4Cidr) -> Result<Ipv4Cidr, Ipv4Error> {
    let mask = mask_from_prefix(cidr.prefix)?;
    Ok(Ipv4Cidr {
        address: cidr.address | !mask,
        prefix: cidr.prefix,
    })
}

pub fn host_range(cidr: Ipv4Cidr, options: HostCountOptions) -> Result<HostRange, Ipv4Error> {
    assert_prefix(cidr.prefix)?;
    let host_bits = IPV4_BITS - cidr.prefix;

    if host_bits == 0 {
        return Ok(HostRange {
            first: cidr.address,
            last: cidr.address,
            count: 1,
        });
    }

    let net = network_address(cidr)?.address;
    let bcast = broadcast_address(cidr)?.address;

    if host_bits == 1 {
        return if options.rfc3021 {
            Ok(HostRange {
                first: net,
                last: bcast,
                count: 2,
            })
        } else {
            Ok(HostRange {
                first: net.wrapping_add(1),
                last: bcast.wrapping_sub(1),
                count: 0,
            })
        };
    }

    let first = net.wrapping_add(1);
    let last = bcast.wrapping_sub(1);
    let count = u64::from(last) - u64::from(first) + 1;
    Ok(HostRange { first, last, count })
}

pub fn first_usable(cidr: Ipv4Cidr, options: HostCountOptions) -> Result<u32, Ipv4Error> {
    Ok(host_range(cidr, options)?.first)
}

pub fn last_usable(cidr: Ipv4Cidr, options: HostCountOptions) -> Result<u32, Ipv4Error> {
    Ok(host_range(cidr, options)?.last)
}

pub fn contains_cidr(container: Ipv4Cidr, inner: Ipv4Cidr) -> Result<bool, Ipv4Error> {
    assert_prefix(container.prefix)?;
    assert_prefix(inner.prefix)?;
    if container.prefix > inner.prefix {
        return Ok(false);
    }
    let container_net = network_address(container)?.address;
    let container_bcast = broadcast_address(container)?.address;
    let inner_net = network_address(inner)?.address;
    let inner_bcast = broadcast_address(inner)?.address;
    Ok(inner_net >= container_net && inner_bcast <= container_bcast)
}

pub fn contains_address(container: Ipv4Cidr, address: u32) -> Result<bool, Ipv4Error> {
    let net = network_address(container)?.address;
    let bcast = broadcast_address(container)?.address;
    Ok(address >= net && address <= bcast)
}

pub fn prefix_for_hosts(hosts: u64, options: HostCountOptions) -> Result<u8, Ipv4Error> {
    if hosts < 1 {
        return Err(Ipv4Error::InvalidHostCount(hosts));
    }

    let max_usable = usable_addresses(
        Ipv4Cidr {
            address: 0,
            prefix: 0,
        },
        options,
    )?;
    if hosts > max_usable {
        return Err(Ipv4Error::Allocation(format!(
            "{hosts} exceeds the {max_usable} addresses available in 0.0.0.0/0"
        )));
    }

    for prefix in (0..=IPV4_BITS).rev() {
        if usable_addresses(Ipv4Cidr { address: 0, prefix }, options)? >= hosts {
            return Ok(prefix);
        }
    }

    Err(Ipv4Error::Other(format!(
        "no prefix satisfies a requirement of {hosts} hosts"
    )))
}

pub fn subnet_increment(count: u64) -> Result<u8, Ipv4Error> {
    if count < 1 {
        return Err(Ipv4Error::Other(format!(
            "invalid subnet count {count}: expected an integer of 1 or more"
        )));
    }
    if count > MAX_ADDRESSES {
        return Err(Ipv4Error::Other(format!(
            "invalid subnet count {count}: a 32 bit address space cannot hold it"
        )));
    }
    if !count.is_power_of_two() {
        return Err(Ipv4Error::Other(format!(
            "invalid subnet count {count}: not a power of two"
        )));
    }
    Ok(count.trailing_zeros() as u8)
}

pub fn split_into_equal(parent: Ipv4Cidr, count: u64) -> Result<Vec<Ipv4Cidr>, Ipv4Error> {
    assert_prefix(parent.prefix)?;
    let increment = subnet_increment(count)?;
    let prefix = parent.prefix.saturating_add(increment);
    if prefix > IPV4_BITS {
        return Err(Ipv4Error::Other(format!(
            "cannot split {}/{} into {count} subnets: it only holds {} addresses",
            format_ipv4(parent.address),
            parent.prefix,
            1u64 << (IPV4_BITS - parent.prefix)
        )));
    }

    let size = 1u64 << (IPV4_BITS - prefix);
    let start = u64::from(network_address(parent)?.address);
    let mut result = Vec::with_capacity(count as usize);
    for i in 0..count {
        result.push(Ipv4Cidr {
            address: (start + i * size) as u32,
            prefix,
        });
    }
    Ok(result)
}

pub fn cidr_size(prefix: u8) -> Result<u64, Ipv4Error> {
    assert_prefix(prefix)?;
    Ok(1u64 << (IPV4_BITS - prefix))
}
