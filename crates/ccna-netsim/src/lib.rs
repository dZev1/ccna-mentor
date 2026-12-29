pub mod catalog;
pub mod engine;
pub mod ios_names;
pub mod state;
pub mod types;

pub use catalog::{catalog_entries, check_labs_catalog, find_lab, lab_catalog};
pub use engine::{
    longest_ipv6_prefix_route, longest_prefix_route, ospfv3_router_id_of, recompute_topology,
    simulate_packet, PacketTraceOptions, PacketTraceResult,
};
pub use ios_names::{
    compute_eui64_address, effective_link_local, format_vlan_list, int_to_ipv4, ip_in_cidr,
    ipv4_to_int, ipv6_in_cidr, ipv6_network_of, is_ipv6_link_local, is_valid_ipv4, is_valid_ipv6,
    is_valid_subnet_mask, is_valid_wildcard, mask_to_prefix, matches_wildcard, network_of,
    normalize_interface_name, normalize_ipv6, parse_ipv6_prefix, parse_vlan_list, prefix_to_mask,
    same_ipv6_subnet, same_subnet, short_interface_name,
};
pub use state::{
    clone_network, create_device_from_template, create_empty_network, create_interface,
    device_hash_byte, extract_semantic_config, format_acl_addr, mac_for_interface_index,
    mac_for_interface_name,
};
pub use types::*;
