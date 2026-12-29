use std::collections::BTreeMap;
use std::fmt;

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum DeviceRole {
    Router,
    Switch,
    Pc,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum CliMode {
    UserExec,
    PrivExec,
    GlobalConfig,
    IfConfig,
    SubifConfig,
    RouterOspf,
    RouterOspfv3,
    VlanConfig,
    LineConfig,
    StdNacl,
    ExtNacl,
    DhcpConfig,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum PortSecurityViolation {
    Shutdown,
    Restrict,
    Protect,
}

impl fmt::Display for PortSecurityViolation {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Shutdown => f.write_str("shutdown"),
            Self::Restrict => f.write_str("restrict"),
            Self::Protect => f.write_str("protect"),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum EtherChannelMode {
    Active,
    Passive,
    Desirable,
    Auto,
    On,
}

impl fmt::Display for EtherChannelMode {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Active => f.write_str("active"),
            Self::Passive => f.write_str("passive"),
            Self::Desirable => f.write_str("desirable"),
            Self::Auto => f.write_str("auto"),
            Self::On => f.write_str("on"),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum OspfNetworkType {
    Broadcast,
    PointToPoint,
    NonBroadcast,
}

impl fmt::Display for OspfNetworkType {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Broadcast => f.write_str("broadcast"),
            Self::PointToPoint => f.write_str("point-to-point"),
            Self::NonBroadcast => f.write_str("non-broadcast"),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SwitchportMode {
    Access,
    Trunk,
}

impl fmt::Display for SwitchportMode {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Access => f.write_str("access"),
            Self::Trunk => f.write_str("trunk"),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum NatDirection {
    Inside,
    Outside,
}

impl fmt::Display for NatDirection {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Inside => f.write_str("inside"),
            Self::Outside => f.write_str("outside"),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PortSecurityConfig {
    pub enabled: bool,
    pub maximum: u32,
    pub violation: PortSecurityViolation,
    pub sticky: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChannelGroupConfig {
    pub id: u32,
    pub mode: EtherChannelMode,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "kebab-case")]
pub enum Ipv6AddressEntry {
    Global {
        address: String,
        prefix: u8,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        eui64: Option<bool>,
    },
    LinkLocal {
        address: String,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InterfaceOspfv3Config {
    pub process_id: u32,
    pub area: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InterfaceConfig {
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    pub admin_up: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ip: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mask: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mac: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ipv6_enabled: Option<bool>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub ipv6_addresses: Vec<Ipv6AddressEntry>,
    pub mtu: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub encapsulation_dot1q: Option<u16>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub switchport_mode: Option<SwitchportMode>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub access_vlan: Option<u16>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub trunk_native_vlan: Option<u16>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub trunk_allowed_vlans: Option<Vec<u16>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub port_security: Option<PortSecurityConfig>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub spanning_tree_portfast: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub spanning_tree_bpdu_guard: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub channel_group: Option<ChannelGroupConfig>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ospf_area: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ospf_network_type: Option<OspfNetworkType>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ospf_hello_interval: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ospf_dead_interval: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ospf_cost: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ospf_priority: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ospfv3: Option<InterfaceOspfv3Config>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ospfv3_network_type: Option<OspfNetworkType>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ospfv3_hello_interval: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ospfv3_dead_interval: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ospfv3_cost: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ospfv3_priority: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub helper_address: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub nat_direction: Option<NatDirection>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub access_group_in: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub access_group_out: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VlanConfig {
    pub id: u16,
    pub name: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StaticRoute {
    pub network: String,
    pub mask: String,
    pub next_hop: String,
    pub ad: u16,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Ipv6StaticRoute {
    pub prefix: String,
    pub prefix_length: u8,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub next_hop: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub out_interface: Option<String>,
    pub ad: u16,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OspfNetworkStatement {
    pub network: String,
    pub wildcard: String,
    pub area: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OspfConfig {
    pub process_id: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub router_id: Option<String>,
    pub reference_bandwidth: u32,
    pub passive_interfaces: Vec<String>,
    pub networks: Vec<OspfNetworkStatement>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Ospfv3Config {
    pub process_id: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub router_id: Option<String>,
    pub reference_bandwidth: u32,
    pub passive_interfaces: Vec<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AclAction {
    Permit,
    Deny,
}

impl fmt::Display for AclAction {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Permit => f.write_str("permit"),
            Self::Deny => f.write_str("deny"),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AclProtocol {
    Ip,
    Tcp,
    Udp,
    Icmp,
}

impl fmt::Display for AclProtocol {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Ip => f.write_str("ip"),
            Self::Tcp => f.write_str("tcp"),
            Self::Udp => f.write_str("udp"),
            Self::Icmp => f.write_str("icmp"),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AclKind {
    Standard,
    Extended,
}

impl fmt::Display for AclKind {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Standard => f.write_str("standard"),
            Self::Extended => f.write_str("extended"),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum PacketProtocol {
    Icmp,
    Tcp,
    Udp,
}

impl fmt::Display for PacketProtocol {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Icmp => f.write_str("icmp"),
            Self::Tcp => f.write_str("tcp"),
            Self::Udp => f.write_str("udp"),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AclEntry {
    pub action: AclAction,
    pub protocol: AclProtocol,
    pub src: String,
    pub src_wildcard: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub dst: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub dst_wildcard: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub dst_port: Option<u16>,
    #[serde(default)]
    pub hits: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AclConfig {
    pub id: String,
    pub kind: AclKind,
    pub entries: Vec<AclEntry>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DhcpExcludedRange {
    pub start: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub end: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DhcpPoolConfig {
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub network: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mask: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub default_router: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub dns_server: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NatOverloadConfig {
    pub acl: String,
    pub out_interface: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LineConfig {
    pub name: String,
    pub login_local: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub password: Option<String>,
    pub transport_input: Vec<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum PcMode {
    Static,
    Dhcp,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PcConfig {
    pub mode: PcMode,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ip: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mask: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub gateway: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub dns: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ipv6: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ipv6_prefix: Option<u8>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ipv6_gateway: Option<String>,
    pub mac: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PcTemplateConfig {
    pub mode: PcMode,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ip: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mask: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub gateway: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub dns: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ipv6: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ipv6_prefix: Option<u8>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ipv6_gateway: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mac: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum StpMode {
    Pvst,
    RapidPvst,
}

impl fmt::Display for StpMode {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Pvst => f.write_str("pvst"),
            Self::RapidPvst => f.write_str("rapid-pvst"),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StpConfig {
    pub mode: StpMode,
    pub priorities: BTreeMap<u16, u32>,
    pub mac: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UserAccount {
    pub secret: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceState {
    pub id: String,
    pub role: DeviceRole,
    pub hostname: String,
    pub x: f64,
    pub y: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub enable_secret: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub domain_name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rsa_key_bits: Option<u32>,
    pub service_password_encryption: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub banner_motd: Option<String>,
    pub users: BTreeMap<String, UserAccount>,
    pub lines: BTreeMap<String, LineConfig>,
    pub interfaces: BTreeMap<String, InterfaceConfig>,
    pub vlans: BTreeMap<u16, VlanConfig>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub stp: Option<StpConfig>,
    pub static_routes: Vec<StaticRoute>,
    pub ipv6_unicast_routing: bool,
    pub ipv6_static_routes: Vec<Ipv6StaticRoute>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ospf: Option<OspfConfig>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ospfv3: Option<Ospfv3Config>,
    pub acls: BTreeMap<String, AclConfig>,
    pub dhcp_excluded: Vec<DhcpExcludedRange>,
    pub dhcp_pools: BTreeMap<String, DhcpPoolConfig>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub nat_overload: Option<NatOverloadConfig>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pc: Option<PcConfig>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub saved_config: Option<String>,
    pub cli_mode: CliMode,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cli_context: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LinkEndpoint {
    pub device: String,
    pub iface: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TopologyLink {
    pub id: String,
    pub a: LinkEndpoint,
    pub b: LinkEndpoint,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NatTranslation {
    pub protocol: PacketProtocol,
    pub inside_local: String,
    pub inside_global: String,
    pub outside_local: String,
    pub outside_global: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NetworkState {
    pub devices: BTreeMap<String, DeviceState>,
    pub links: Vec<TopologyLink>,
    pub nat_translations: Vec<NatTranslation>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DerivedLinkStatus {
    pub link_id: String,
    pub up: bool,
    pub issues: Vec<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "UPPERCASE")]
pub enum OspfNeighborState {
    Full,
    Exstart,
    Init,
    Down,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DerivedOspfNeighbor {
    pub neighbor_device_id: String,
    pub neighbor_router_id: String,
    pub neighbor_ip: String,
    pub local_interface: String,
    pub area: u32,
    pub state: OspfNeighborState,
    pub priority: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum RouteCode {
    C,
    S,
    O,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DerivedRoute {
    pub code: RouteCode,
    pub network: String,
    pub prefix: u8,
    pub ad: u16,
    pub metric: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub next_hop: Option<String>,
    pub out_interface: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum EtherChannelProtocol {
    #[serde(rename = "LACP")]
    Lacp,
    #[serde(rename = "PAgP")]
    Pagp,
    #[serde(rename = "On")]
    On,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum EtherChannelMemberFlag {
    P,
    I,
    D,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DerivedEtherChannelMember {
    pub iface: String,
    pub flag: EtherChannelMemberFlag,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DerivedEtherChannel {
    pub group_id: u32,
    pub protocol: EtherChannelProtocol,
    pub up: bool,
    pub members: Vec<DerivedEtherChannelMember>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum StpPortRole {
    Root,
    Desg,
    Altn,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum StpPortState {
    #[serde(rename = "FWD")]
    Fwd,
    #[serde(rename = "BLK")]
    Blk,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DerivedStpPort {
    pub iface: String,
    pub role: StpPortRole,
    pub state: StpPortState,
    pub cost: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DerivedStpSummary {
    pub vlan: u16,
    pub root_bridge_id: String,
    pub root_device_id: String,
    pub is_root: bool,
    pub priority: u32,
    pub mac: String,
    pub ports: Vec<DerivedStpPort>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DerivedDhcpLease {
    pub ok: bool,
    pub ip: String,
    pub mask: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub gateway: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub dns: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub server_device_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pool_name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DerivedNetwork {
    pub links: BTreeMap<String, DerivedLinkStatus>,
    pub ospf_neighbors: BTreeMap<String, Vec<DerivedOspfNeighbor>>,
    pub routes: BTreeMap<String, Vec<DerivedRoute>>,
    pub ospfv3_neighbors: BTreeMap<String, Vec<DerivedOspfNeighbor>>,
    pub ipv6_routes: BTreeMap<String, Vec<DerivedRoute>>,
    pub ether_channels: BTreeMap<String, Vec<DerivedEtherChannel>>,
    pub stp: BTreeMap<String, Vec<DerivedStpSummary>>,
    pub dhcp_leases: BTreeMap<String, DerivedDhcpLease>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum LabKind {
    Configure,
    Troubleshoot,
    Ctf,
    Sandbox,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CtfMetadata {
    pub flag: String,
    pub incident_code: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "kebab-case")]
pub enum FunctionalCheck {
    Ping {
        from: String,
        to: String,
        label: String,
    },
    #[serde(rename = "ping-blocked")]
    PingBlocked {
        from: String,
        to: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        protocol: Option<PacketProtocol>,
        #[serde(default, rename = "dstPort", skip_serializing_if = "Option::is_none")]
        dst_port: Option<u16>,
        label: String,
    },
    #[serde(rename = "ospf-full")]
    OspfFull {
        device: String,
        neighbor: String,
        label: String,
    },
    #[serde(rename = "ospfv3-full")]
    Ospfv3Full {
        device: String,
        neighbor: String,
        label: String,
    },
    #[serde(rename = "dhcp-lease")]
    DhcpLease {
        device: String,
        label: String,
    },
    #[serde(rename = "etherchannel-up")]
    EtherChannelUp {
        device: String,
        group: u32,
        label: String,
    },
    #[serde(rename = "stp-root")]
    StpRoot {
        device: String,
        vlan: u16,
        label: String,
    },
    #[serde(rename = "nat-active")]
    NatActive {
        device: String,
        from: String,
        to: String,
        label: String,
    },
    Saved {
        device: String,
        label: String,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AddressingTableEntry {
    pub device: String,
    pub iface: String,
    pub ip: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LabDeviceTemplate {
    pub id: String,
    pub role: DeviceRole,
    pub hostname: String,
    pub x: f64,
    pub y: f64,
    pub interfaces: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pc: Option<PcTemplateConfig>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub stp_mac: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub initial_config: Option<Vec<String>>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NetSimLabSpec {
    pub id: String,
    pub title: String,
    pub kind: LabKind,
    pub difficulty: u8,
    pub domains: Vec<String>,
    pub topics: Vec<String>,
    pub summary: String,
    pub scenario: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ctf: Option<CtfMetadata>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub addressing_table: Option<Vec<AddressingTableEntry>>,
    #[serde(default)]
    pub hints: Vec<String>,
    pub devices: Vec<LabDeviceTemplate>,
    pub links: Vec<TopologyLink>,
    pub solution: BTreeMap<String, Vec<String>>,
    pub checks: Vec<FunctionalCheck>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceGradeReport {
    pub device_id: String,
    pub hostname: String,
    pub matched: Vec<String>,
    pub missing: Vec<String>,
    pub extra: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FunctionalCheckResult {
    pub label: String,
    pub passed: bool,
    pub detail: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LabGradeReport {
    pub passed: bool,
    pub score: u8,
    pub checks: Vec<FunctionalCheckResult>,
    pub devices: Vec<DeviceGradeReport>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub captured_flag: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CliResult {
    pub output: Vec<String>,
    pub prompt: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub clear: Option<bool>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum LabSessionStatus {
    InProgress,
    Downloaded,
    Deployed,
    Solved,
    GaveUp,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LabSessionSummary {
    pub id: String,
    pub status: LabSessionStatus,
    pub updated_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LabCatalogEntry {
    pub id: String,
    pub title: String,
    pub kind: LabKind,
    pub difficulty: u8,
    pub domains: Vec<String>,
    pub topics: Vec<String>,
    pub summary: String,
    pub device_count: usize,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub incident_code: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LabCatalogEntryWithSession {
    #[serde(flatten)]
    pub entry: LabCatalogEntry,
    pub session: Option<LabSessionSummary>,
}
