use std::collections::HashSet;

use crate::rng::Rng;

use super::address::{format_cidr, Ipv4Cidr};
use super::errors::Ipv4Error;
use super::subnet::{
    broadcast_address, cidr_size, host_range, network_address, prefix_for_hosts, total_addresses,
    usable_addresses, HostCountOptions,
};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HostRequirement {
    pub id: String,
    pub hosts: u64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Allocation {
    pub id: String,
    pub hosts: u64,
    pub cidr: Ipv4Cidr,
    pub network: u32,
    pub broadcast: u32,
    pub first_usable: u32,
    pub last_usable: u32,
    pub usable: u64,
    pub total: u64,
    pub wasted: u64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct VlsmResult {
    pub allocations: Vec<Allocation>,
    pub remaining: Vec<Ipv4Cidr>,
    pub parent: Ipv4Cidr,
    pub required_total: u64,
    pub available_total: u64,
    pub free_total: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Span {
    start: u64,
    end: u64,
}

fn coalesce(mut spans: Vec<Span>) -> Vec<Span> {
    if spans.len() < 2 {
        return spans;
    }
    spans.sort_unstable_by_key(|s| s.start);
    let mut merged: Vec<Span> = Vec::with_capacity(spans.len());

    for span in spans {
        if let Some(last) = merged.last_mut() {
            if span.start <= last.end {
                last.end = last.end.max(span.end);
                continue;
            }
        }
        merged.push(span);
    }

    merged
}

pub fn vlsm(
    parent: Ipv4Cidr,
    requirements: &[HostRequirement],
    options: HostCountOptions,
) -> Result<VlsmResult, Ipv4Error> {
    let available_total = total_addresses(parent)?;
    if requirements.is_empty() {
        return Ok(VlsmResult {
            allocations: Vec::new(),
            remaining: vec![parent],
            parent,
            required_total: 0,
            available_total,
            free_total: available_total,
        });
    }

    let mut ids = HashSet::with_capacity(requirements.len());
    for requirement in requirements {
        if !ids.insert(requirement.id.as_str()) {
            return Err(Ipv4Error::Allocation(format!(
                "duplicate requirement id \"{}\"",
                requirement.id
            )));
        }
    }

    let mut ordered: Vec<&HostRequirement> = requirements.iter().collect();
    ordered.sort_by(|a, b| b.hosts.cmp(&a.hosts).then_with(|| a.id.cmp(&b.id)));

    let parent_network = network_address(parent)?;
    let parent_broadcast = broadcast_address(parent)?;

    let mut free = vec![Span {
        start: u64::from(parent_network.address),
        end: u64::from(parent_broadcast.address) + 1,
    }];

    let mut allocations = Vec::with_capacity(ordered.len());
    let mut required_total: u64 = 0;

    for requirement in ordered {
        let prefix = prefix_for_hosts(requirement.hosts, options)?;
        let size = cidr_size(prefix)?;

        let Some(index) = free.iter().position(|span| span.end - span.start >= size) else {
            return Err(Ipv4Error::Allocation(format!(
                "cannot fit \"{}\" needing {} hosts (/{prefix}) into {}: no contiguous free block of {size} addresses is left. Already allocated {} requirement(s) using {required_total} addresses of {} available.",
                requirement.id,
                requirement.hosts,
                format_cidr(parent_network)?,
                allocations.len(),
                total_addresses(parent_network)?
            )));
        };

        let span = free.remove(index);
        let start = span.start;
        let cidr = Ipv4Cidr {
            address: start as u32,
            prefix,
        };
        let range = host_range(cidr, options)?;
        let usable = usable_addresses(cidr, options)?;
        let total = total_addresses(cidr)?;

        allocations.push(Allocation {
            id: requirement.id.clone(),
            hosts: requirement.hosts,
            cidr,
            network: start as u32,
            broadcast: (start + size - 1) as u32,
            first_usable: range.first,
            last_usable: range.last,
            usable,
            total,
            wasted: usable - requirement.hosts,
        });

        required_total += total;

        let next_start = start + size;
        if next_start < span.end {
            free.push(Span {
                start: next_start,
                end: span.end,
            });
        }
        free = coalesce(free);
    }

    let mut remaining = Vec::new();
    for span in &free {
        if span.end <= span.start {
            continue;
        }
        remaining.extend(range_to_cidrs(span.start as u32, (span.end - 1) as u32));
    }

    let free_total = free.iter().map(|span| span.end - span.start).sum();

    Ok(VlsmResult {
        allocations,
        remaining,
        parent: parent_network,
        required_total,
        available_total: total_addresses(parent_network)?,
        free_total,
    })
}

fn largest_aligned_block(address: u64) -> u64 {
    if address == 0 {
        return 1u64 << 32;
    }
    1u64 << (address as u32).trailing_zeros()
}

pub fn range_to_cidrs(start: u32, end_inclusive: u32) -> Vec<Ipv4Cidr> {
    if end_inclusive < start {
        return Vec::new();
    }

    let mut result = Vec::new();
    let last = u64::from(end_inclusive);
    let mut current = u64::from(start);

    while current <= last {
        let mut size = largest_aligned_block(current);
        let remaining = last - current + 1;
        while size > remaining {
            size >>= 1;
        }

        let prefix = 32 - size.trailing_zeros() as u8;
        result.push(Ipv4Cidr {
            address: current as u32,
            prefix,
        });
        current += size;
    }

    result
}

pub fn summarize(cidrs: &[Ipv4Cidr]) -> Result<Vec<Ipv4Cidr>, Ipv4Error> {
    if cidrs.is_empty() {
        return Ok(Vec::new());
    }

    let mut spans = Vec::with_capacity(cidrs.len());
    for &cidr in cidrs {
        spans.push(Span {
            start: u64::from(network_address(cidr)?.address),
            end: u64::from(broadcast_address(cidr)?.address) + 1,
        });
    }

    let merged = coalesce(spans);
    let mut result = Vec::new();
    for span in merged {
        result.extend(range_to_cidrs(span.start as u32, (span.end - 1) as u32));
    }

    Ok(result)
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RouteEntry {
    pub cidr: Ipv4Cidr,
    pub next_hop: Option<String>,
}

pub fn longest_prefix_match(
    routes: &[RouteEntry],
    address: u32,
) -> Result<Option<&RouteEntry>, Ipv4Error> {
    let mut best: Option<&RouteEntry> = None;

    for route in routes {
        let network = network_address(route.cidr)?;
        let broadcast = broadcast_address(network)?;
        if address < network.address || address > broadcast.address {
            continue;
        }
        match best {
            None => best = Some(route),
            Some(current) if network.prefix > current.cidr.prefix => best = Some(route),
            Some(_) => {}
        }
    }

    Ok(best)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Rfc1918Family {
    pub name: &'static str,
    pub prefix: u8,
    pub base: u32,
    pub size: u32,
}

pub const RFC1918_FAMILIES: [Rfc1918Family; 3] = [
    Rfc1918Family {
        name: "10.0.0.0/8",
        prefix: 8,
        base: 0x0a00_0000,
        size: 0x0100_0000,
    },
    Rfc1918Family {
        name: "172.16.0.0/12",
        prefix: 12,
        base: 0xac10_0000,
        size: 0x0010_0000,
    },
    Rfc1918Family {
        name: "192.168.0.0/16",
        prefix: 16,
        base: 0xc0a8_0000,
        size: 0x0001_0000,
    },
];

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PrivateCidr {
    pub cidr: String,
    pub network: u32,
}

/// Picks a random RFC 1918 network aligned to `prefix` (8..=30).
pub fn random_private_cidr(rng: &mut Rng, prefix: u8) -> Result<PrivateCidr, Ipv4Error> {
    if !(8..=30).contains(&prefix) {
        return Err(Ipv4Error::Other(format!("unsupported prefix {prefix}")));
    }
    let block_size: u32 = 1u32 << (32 - prefix);
    let families: Vec<Rfc1918Family> = RFC1918_FAMILIES
        .into_iter()
        .filter(|family| family.prefix <= prefix)
        .collect();
    let family = *rng
        .pick(&families)
        .map_err(|e| Ipv4Error::Other(e.to_string()))?;
    let blocks = family.size / block_size;
    let picked_block = rng.int(0, i64::from(blocks)) as u32;
    let network = family
        .base
        .wrapping_add(picked_block.wrapping_mul(block_size));
    let cidr = format_cidr(Ipv4Cidr {
        address: network,
        prefix,
    })?;
    Ok(PrivateCidr { cidr, network })
}
