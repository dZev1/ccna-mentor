import type { Difficulty } from "../content/schema.ts";

export type DeviceRole = "router" | "switch" | "pc";

export type CliMode =
  | "user-exec"
  | "priv-exec"
  | "global-config"
  | "if-config"
  | "subif-config"
  | "router-ospf"
  | "router-ospfv3"
  | "vlan-config"
  | "line-config"
  | "std-nacl"
  | "ext-nacl"
  | "dhcp-config";

export type PortSecurityViolation = "shutdown" | "restrict" | "protect";
export type EtherChannelMode =
  "active" | "passive" | "desirable" | "auto" | "on";
export type OspfNetworkType = "broadcast" | "point-to-point" | "non-broadcast";

export interface PortSecurityConfig {
  enabled: boolean;
  maximum: number;
  violation: PortSecurityViolation;
  sticky: boolean;
}

export interface ChannelGroupConfig {
  id: number;
  mode: EtherChannelMode;
}

export type Ipv6AddressEntry =
  | {
      readonly kind: "global";
      readonly address: string;
      readonly prefix: number;
      readonly eui64?: boolean;
    }
  | {
      readonly kind: "link-local";
      readonly address: string;
    };

export interface InterfaceOspfv3Config {
  processId: number;
  area: number;
}

export interface InterfaceConfig {
  name: string;
  description?: string;
  adminUp: boolean;
  ip?: string;
  mask?: string;
  mac?: string;
  ipv6Enabled?: boolean;
  ipv6Addresses?: Ipv6AddressEntry[];
  mtu: number;
  encapsulationDot1q?: number;
  switchportMode?: "access" | "trunk";
  accessVlan?: number;
  trunkNativeVlan?: number;
  trunkAllowedVlans?: number[];
  portSecurity?: PortSecurityConfig;
  spanningTreePortfast?: boolean;
  spanningTreeBpduGuard?: boolean;
  channelGroup?: ChannelGroupConfig;
  ospfArea?: number;
  ospfNetworkType?: OspfNetworkType;
  ospfHelloInterval?: number;
  ospfDeadInterval?: number;
  ospfCost?: number;
  ospfPriority?: number;
  ospfv3?: InterfaceOspfv3Config;
  ospfv3NetworkType?: OspfNetworkType;
  ospfv3HelloInterval?: number;
  ospfv3DeadInterval?: number;
  ospfv3Cost?: number;
  ospfv3Priority?: number;
  helperAddress?: string;
  natDirection?: "inside" | "outside";
  accessGroupIn?: string;
  accessGroupOut?: string;
}

export interface VlanConfig {
  id: number;
  name: string;
}

export interface StaticRoute {
  network: string;
  mask: string;
  nextHop: string;
  ad: number;
}

export interface Ipv6StaticRoute {
  prefix: string;
  prefixLength: number;
  nextHop?: string;
  outInterface?: string;
  ad: number;
}

export interface OspfNetworkStatement {
  network: string;
  wildcard: string;
  area: number;
}

export interface OspfConfig {
  processId: number;
  routerId?: string;
  referenceBandwidth: number;
  passiveInterfaces: string[];
  networks: OspfNetworkStatement[];
}

export interface Ospfv3Config {
  processId: number;
  routerId?: string;
  referenceBandwidth: number;
  passiveInterfaces: string[];
}

export interface AclEntry {
  action: "permit" | "deny";
  protocol: "ip" | "tcp" | "udp" | "icmp";
  src: string;
  srcWildcard: string;
  dst?: string;
  dstWildcard?: string;
  dstPort?: number;
  hits: number;
}

export interface AclConfig {
  id: string;
  kind: "standard" | "extended";
  entries: AclEntry[];
}

export interface DhcpExcludedRange {
  start: string;
  end?: string;
}

export interface DhcpPoolConfig {
  name: string;
  network?: string;
  mask?: string;
  defaultRouter?: string;
  dnsServer?: string;
}

export interface NatOverloadConfig {
  acl: string;
  outInterface: string;
}

export interface LineConfig {
  name: string;
  loginLocal: boolean;
  password?: string;
  transportInput: string[];
}

export interface PcConfig {
  mode: "static" | "dhcp";
  ip?: string;
  mask?: string;
  gateway?: string;
  dns?: string;
  ipv6?: string;
  ipv6Prefix?: number;
  ipv6Gateway?: string;
  mac: string;
}

export interface StpConfig {
  mode: "pvst" | "rapid-pvst";
  priorities: Record<number, number>;
  mac: string;
}

export interface DeviceState {
  id: string;
  role: DeviceRole;
  hostname: string;
  x: number;
  y: number;
  enableSecret?: string;
  domainName?: string;
  rsaKeyBits?: number;
  servicePasswordEncryption: boolean;
  bannerMotd?: string;
  users: Record<string, { secret: string }>;
  lines: Record<string, LineConfig>;
  interfaces: Record<string, InterfaceConfig>;
  vlans: Record<number, VlanConfig>;
  stp?: StpConfig;
  staticRoutes: StaticRoute[];
  ipv6UnicastRouting: boolean;
  ipv6StaticRoutes: Ipv6StaticRoute[];
  ospf?: OspfConfig;
  ospfv3?: Ospfv3Config;
  acls: Record<string, AclConfig>;
  dhcpExcluded: DhcpExcludedRange[];
  dhcpPools: Record<string, DhcpPoolConfig>;
  natOverload?: NatOverloadConfig;
  pc?: PcConfig;
  savedConfig?: string;
  cliMode: CliMode;
  cliContext?: string;
}

export interface TopologyLink {
  readonly id: string;
  readonly a: { readonly device: string; readonly iface: string };
  readonly b: { readonly device: string; readonly iface: string };
}

export interface NatTranslation {
  readonly protocol: "icmp" | "tcp" | "udp";
  readonly insideLocal: string;
  readonly insideGlobal: string;
  readonly outsideLocal: string;
  readonly outsideGlobal: string;
}

export interface NetworkState {
  devices: Record<string, DeviceState>;
  links: TopologyLink[];
  natTranslations: NatTranslation[];
}

export interface DerivedLinkStatus {
  readonly linkId: string;
  readonly up: boolean;
  readonly issues: string[];
}

export interface DerivedOspfNeighbor {
  readonly neighborDeviceId: string;
  readonly neighborRouterId: string;
  readonly neighborIp: string;
  readonly localInterface: string;
  readonly area: number;
  readonly state: "FULL" | "EXSTART" | "INIT" | "DOWN";
  readonly priority: number;
  readonly reason?: string;
}

export interface DerivedRoute {
  readonly code: "C" | "S" | "O";
  readonly network: string;
  readonly prefix: number;
  readonly ad: number;
  readonly metric: number;
  readonly nextHop?: string;
  readonly outInterface: string;
}

export interface DerivedEtherChannel {
  readonly groupId: number;
  readonly protocol: "LACP" | "PAgP" | "On";
  readonly up: boolean;
  readonly members: {
    readonly iface: string;
    readonly flag: "P" | "I" | "D";
  }[];
  readonly reason?: string;
}

export interface DerivedStpSummary {
  readonly vlan: number;
  readonly rootBridgeId: string;
  readonly rootDeviceId: string;
  readonly isRoot: boolean;
  readonly priority: number;
  readonly mac: string;
  readonly ports: {
    readonly iface: string;
    readonly role: "Root" | "Desg" | "Altn";
    readonly state: "FWD" | "BLK";
    readonly cost: number;
  }[];
}

export interface DerivedDhcpLease {
  readonly ok: boolean;
  readonly ip: string;
  readonly mask: string;
  readonly gateway?: string;
  readonly dns?: string;
  readonly serverDeviceId?: string;
  readonly poolName?: string;
  readonly reason?: string;
}

export interface DerivedNetwork {
  readonly links: Record<string, DerivedLinkStatus>;
  readonly ospfNeighbors: Record<string, DerivedOspfNeighbor[]>;
  readonly routes: Record<string, DerivedRoute[]>;
  readonly ospfv3Neighbors: Record<string, DerivedOspfNeighbor[]>;
  readonly ipv6Routes: Record<string, DerivedRoute[]>;
  readonly etherChannels: Record<string, DerivedEtherChannel[]>;
  readonly stp: Record<string, DerivedStpSummary[]>;
  readonly dhcpLeases: Record<string, DerivedDhcpLease>;
}

export type LabKind = "configure" | "troubleshoot" | "ctf" | "sandbox";

export interface CtfMetadata {
  readonly flag: string;
  readonly incidentCode: string;
}

export type FunctionalCheck =
  | {
      readonly kind: "ping";
      readonly from: string;
      readonly to: string;
      readonly label: string;
    }
  | {
      readonly kind: "ping-blocked";
      readonly from: string;
      readonly to: string;
      readonly protocol?: "icmp" | "tcp" | "udp";
      readonly dstPort?: number;
      readonly label: string;
    }
  | {
      readonly kind: "ospf-full";
      readonly device: string;
      readonly neighbor: string;
      readonly label: string;
    }
  | {
      readonly kind: "ospfv3-full";
      readonly device: string;
      readonly neighbor: string;
      readonly label: string;
    }
  | {
      readonly kind: "dhcp-lease";
      readonly device: string;
      readonly label: string;
    }
  | {
      readonly kind: "etherchannel-up";
      readonly device: string;
      readonly group: number;
      readonly label: string;
    }
  | {
      readonly kind: "stp-root";
      readonly device: string;
      readonly vlan: number;
      readonly label: string;
    }
  | {
      readonly kind: "nat-active";
      readonly device: string;
      readonly from: string;
      readonly to: string;
      readonly label: string;
    }
  | {
      readonly kind: "saved";
      readonly device: string;
      readonly label: string;
    };

export interface LabDeviceTemplate {
  readonly id: string;
  readonly role: DeviceRole;
  readonly hostname: string;
  readonly x: number;
  readonly y: number;
  readonly interfaces: readonly string[];
  readonly pc?: Omit<PcConfig, "mac"> & { readonly mac?: string };
  readonly stpMac?: string;
  readonly initialConfig?: readonly string[];
}

export interface NetSimLabSpec {
  readonly id: string;
  readonly title: string;
  readonly kind: LabKind;
  readonly difficulty: Difficulty;
  readonly domains: readonly string[];
  readonly topics: readonly string[];
  readonly summary: string;
  readonly scenario: string;
  readonly ctf?: CtfMetadata;
  readonly addressingTable?: readonly {
    readonly device: string;
    readonly iface: string;
    readonly ip: string;
    readonly note?: string;
  }[];
  readonly hints: readonly string[];
  readonly devices: readonly LabDeviceTemplate[];
  readonly links: readonly TopologyLink[];
  readonly solution: Readonly<Record<string, readonly string[]>>;
  readonly checks: readonly FunctionalCheck[];
}

export interface DeviceGradeReport {
  readonly deviceId: string;
  readonly hostname: string;
  readonly matched: readonly string[];
  readonly missing: readonly string[];
  readonly extra: readonly string[];
}

export interface FunctionalCheckResult {
  readonly label: string;
  readonly passed: boolean;
  readonly detail: string;
}

export interface LabGradeReport {
  readonly passed: boolean;
  readonly score: number;
  readonly checks: readonly FunctionalCheckResult[];
  readonly devices: readonly DeviceGradeReport[];
  readonly capturedFlag?: string;
}

export interface CliResult {
  readonly output: string[];
  readonly prompt: string;
  readonly clear?: boolean;
}

export type LabSessionStatus =
  "in-progress" | "downloaded" | "deployed" | "solved" | "gave-up";

export interface LabSessionSummary {
  readonly id: string;
  readonly status: LabSessionStatus;
  readonly updatedAt: string;
}

export interface LabCatalogEntry {
  readonly id: string;
  readonly title: string;
  readonly kind: LabKind;
  readonly difficulty: Difficulty;
  readonly domains: readonly string[];
  readonly topics: readonly string[];
  readonly summary: string;
  readonly deviceCount: number;
  readonly incidentCode?: string;
}

export interface LabCatalogEntryWithSession extends LabCatalogEntry {
  readonly session: LabSessionSummary | null;
}
