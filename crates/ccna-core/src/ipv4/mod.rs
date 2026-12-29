pub mod address;
pub mod allocate;
pub mod classification;
pub mod errors;
pub mod mask;
pub mod subnet;

pub use address::{
    assert_prefix, format_cidr, format_ipv4, ipv4_from_octets, parse_cidr, parse_hex, parse_ipv4,
    to_binary, to_hex, to_nibble_binary, try_parse_ipv4, Ipv4Cidr, IPV4_BITS, IPV4_MAX,
};
pub use allocate::{
    longest_prefix_match, random_private_cidr, range_to_cidrs, summarize, vlsm, Allocation,
    HostRequirement, PrivateCidr, Rfc1918Family, RouteEntry, VlsmResult, RFC1918_FAMILIES,
};
pub use classification::{
    classify_address, is_broadcast, is_link_local_ipv4, is_loopback, is_multicast, is_rfc1918,
    is_unspecified, AddressClass, RangeBlock, RFC1918,
};
pub use errors::Ipv4Error;
pub use mask::{
    format_mask, format_wildcard, is_contiguous_mask, mask_from_prefix, parse_mask, popcount,
    prefix_from_mask, prefix_from_wildcard, wildcard_from_mask, wildcard_from_prefix,
};
pub use subnet::{
    broadcast_address, cidr_size, contains_address, contains_cidr, first_usable, host_range,
    last_usable, network_address, prefix_for_hosts, split_into_equal, subnet_increment,
    total_addresses, usable_addresses, HostCountOptions, HostRange, MAX_ADDRESSES,
};
