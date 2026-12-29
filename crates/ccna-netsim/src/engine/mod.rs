pub mod dhcp;
pub mod forwarding;
pub mod helpers;
pub mod ospf;
pub mod stp;

use std::collections::BTreeMap;

use crate::types::{DerivedLinkStatus, DerivedNetwork, NetworkState};

pub use forwarding::{simulate_packet, PacketTraceOptions, PacketTraceResult};
pub use helpers::{longest_ipv6_prefix_route, longest_prefix_route, ospfv3_router_id_of};

pub fn recompute_topology(network: &NetworkState) -> DerivedNetwork {
    let mut links: BTreeMap<String, DerivedLinkStatus> = BTreeMap::new();
    for link in &network.links {
        links.insert(link.id.clone(), helpers::evaluate_link(network, link));
    }

    let ether_channels = stp::compute_ether_channels(network, &links);
    let stp = stp::compute_stp(network, &links, Some(&ether_channels));
    let (ospf_neighbors, routes) = ospf::compute_ospf_and_routes(network, &links);
    let (ospfv3_neighbors, ipv6_routes) = ospf::compute_ospfv3_and_ipv6_routes(network, &links);
    let dhcp_leases = dhcp::compute_dhcp_leases(network, &links, &routes);

    DerivedNetwork {
        links,
        ospf_neighbors,
        routes,
        ospfv3_neighbors,
        ipv6_routes,
        ether_channels,
        stp,
        dhcp_leases,
    }
}
