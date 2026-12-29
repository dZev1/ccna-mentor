pub mod acl_format;
pub mod catalog;
pub mod cli;
pub mod engine;
pub mod grade;
pub mod ios_names;
pub mod render;
pub mod state;
pub mod types;

pub use acl_format::format_acl_addr;
pub use catalog::{catalog_entries, check_labs_catalog, find_lab, lab_catalog};
pub use cli::{
    apply_script, autocomplete_command, execute_command, get_prompt, render_help,
    ApplyScriptOptions, AutocompleteResult, CliScriptError,
};
pub use engine::{
    longest_ipv6_prefix_route, longest_prefix_route, ospfv3_router_id_of, recompute_topology,
    simulate_packet, PacketTraceOptions, PacketTraceResult,
};
pub use grade::{boot_lab_network, build_expected_network, grade_lab};
pub use ios_names::{
    compute_eui64_address, effective_link_local, format_vlan_list, int_to_ipv4, ip_in_cidr,
    ipv4_to_int, ipv6_in_cidr, ipv6_network_of, is_ipv6_link_local, is_valid_ipv4, is_valid_ipv6,
    is_valid_subnet_mask, is_valid_wildcard, mask_to_prefix, matches_wildcard, network_of,
    normalize_interface_name, normalize_ipv6, parse_ipv6_prefix, parse_vlan_list, prefix_to_mask,
    same_ipv6_subnet, same_subnet, short_interface_name,
};
pub use render::{
    render_access_lists, render_dhcp_pools, render_ether_channel_summary, render_interfaces_trunk,
    render_ip_interface_brief, render_ip_route, render_ipv6_interface_brief, render_ipv6_protocols,
    render_ipv6_route, render_nat_translations, render_ospf_interface, render_ospf_neighbors,
    render_ospfv3_interface, render_ospfv3_neighbors, render_port_security, render_running_config,
    render_spanning_tree, render_vlan_brief,
};
pub use state::{
    clone_network, create_device_from_template, create_empty_network, create_interface,
    device_hash_byte, extract_semantic_config, mac_for_interface_index, mac_for_interface_name,
};
pub use types::*;
