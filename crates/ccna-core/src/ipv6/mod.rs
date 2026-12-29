pub mod address;
pub mod eui64;

pub use address::{
    assert_prefix, contains_address, format_cidr, format_ipv6, mask_from_prefix, network_address,
    parse_cidr, parse_ipv6, split_into_64s, subnet_at_index, total_addresses, Ipv6AddressCount,
    Ipv6Cidr, Ipv6Error, IPV6_BITS, IPV6_MAX,
};
pub use eui64::{
    address_class_name, eui64_from_mac, format_mac, interface_id, is_eui64_iid, is_global_unicast,
    is_link_local, is_loopback, is_multicast, is_unique_local, is_unspecified,
    link_local_from_eui64, link_local_from_mac, mac_from_eui64, parse_mac, MacAddress, GUA_CIDR,
    LINK_LOCAL_CIDR, LOOPBACK_CIDR, MULTICAST_CIDR, UNIQUE_LOCAL_CIDR,
};
