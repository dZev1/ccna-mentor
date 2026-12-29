pub mod access_lists;
pub mod interfaces_trunk;
pub mod ip_route;
pub mod mac_address_table;
pub mod ospf_neighbor;
pub mod shared;
pub mod spanning_tree;

pub use access_lists::generate_access_lists_scenario;
pub use interfaces_trunk::generate_interfaces_trunk_scenario;
pub use ip_route::generate_ip_route_scenario;
pub use mac_address_table::generate_mac_address_table_scenario;
pub use ospf_neighbor::generate_ospf_neighbor_scenario;
pub use spanning_tree::generate_spanning_tree_scenario;
