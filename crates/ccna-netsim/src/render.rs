use crate::acl_format::format_acl_addr;
use crate::ios_names::{
    effective_link_local, format_vlan_list, ipv6_network_of, short_interface_name,
};
use crate::types::{
    AclKind, DerivedNetwork, DeviceRole, DeviceState, EtherChannelMemberFlag, EtherChannelProtocol,
    Ipv6AddressEntry, NetworkState, OspfNeighborState, OspfNetworkType, PortSecurityViolation,
    RouteCode, StpMode, StpPortRole, StpPortState, SwitchportMode,
};

fn route_code_str(code: RouteCode) -> &'static str {
    match code {
        RouteCode::C => "C",
        RouteCode::S => "S",
        RouteCode::O => "O",
    }
}

fn ospf_state_str(state: OspfNeighborState) -> &'static str {
    match state {
        OspfNeighborState::Full => "FULL/DR",
        OspfNeighborState::Exstart => "EXSTART",
        OspfNeighborState::Init => "INIT",
        OspfNeighborState::Down => "DOWN",
    }
}

fn etherchannel_protocol_str(proto: EtherChannelProtocol) -> &'static str {
    match proto {
        EtherChannelProtocol::Lacp => "LACP",
        EtherChannelProtocol::Pagp => "PAgP",
        EtherChannelProtocol::On => "On",
    }
}

fn etherchannel_flag_str(flag: EtherChannelMemberFlag) -> &'static str {
    match flag {
        EtherChannelMemberFlag::P => "P",
        EtherChannelMemberFlag::I => "I",
        EtherChannelMemberFlag::D => "D",
    }
}

fn stp_role_str(role: StpPortRole) -> &'static str {
    match role {
        StpPortRole::Root => "Root",
        StpPortRole::Desg => "Desg",
        StpPortRole::Altn => "Altn",
    }
}

fn stp_state_str(state: StpPortState) -> &'static str {
    match state {
        StpPortState::Fwd => "FWD",
        StpPortState::Blk => "BLK",
    }
}

pub fn render_running_config(device: &DeviceState) -> Vec<String> {
    let mut out: Vec<String> = vec![
        "Building configuration...".to_string(),
        String::new(),
        "Current configuration:".to_string(),
        "!".to_string(),
        format!("hostname {}", device.hostname),
        "!".to_string(),
    ];

    if let Some(secret) = &device.enable_secret {
        if !secret.is_empty() {
            out.push(format!("enable secret 5 $1$ccna${secret}"));
        }
    }
    if device.service_password_encryption {
        out.push("service password-encryption".to_string());
    }
    if let Some(domain) = &device.domain_name {
        if !domain.is_empty() {
            out.push(format!("ip domain-name {domain}"));
        }
    }
    if device.ipv6_unicast_routing {
        out.push("ipv6 unicast-routing".to_string());
    }
    if let Some(bits) = device.rsa_key_bits {
        if bits > 0 {
            out.push(format!("! crypto key rsa modulus {bits}"));
        }
    }

    for (username, user) in &device.users {
        out.push(format!(
            "username {username} secret 5 $1$ccna${}",
            user.secret
        ));
    }

    for excl in &device.dhcp_excluded {
        match &excl.end {
            Some(end) if !end.is_empty() => {
                out.push(format!("ip dhcp excluded-address {} {end}", excl.start));
            }
            _ => {
                out.push(format!("ip dhcp excluded-address {}", excl.start));
            }
        }
    }

    for pool in device.dhcp_pools.values() {
        out.push("!".to_string());
        out.push(format!("ip dhcp pool {}", pool.name));
        if let (Some(net), Some(mask)) = (&pool.network, &pool.mask) {
            if !net.is_empty() && !mask.is_empty() {
                out.push(format!(" network {net} {mask}"));
            }
        }
        if let Some(gw) = &pool.default_router {
            if !gw.is_empty() {
                out.push(format!(" default-router {gw}"));
            }
        }
        if let Some(dns) = &pool.dns_server {
            if !dns.is_empty() {
                out.push(format!(" dns-server {dns}"));
            }
        }
    }

    if let Some(stp) = &device.stp {
        out.push("!".to_string());
        out.push(format!("spanning-tree mode {}", stp.mode));
        for (&vlan, &prio) in &stp.priorities {
            out.push(format!("spanning-tree vlan {vlan} priority {prio}"));
        }
    }

    for (&id, vlan) in &device.vlans {
        if id == 1 {
            continue;
        }
        out.push("!".to_string());
        out.push(format!("vlan {}", vlan.id));
        out.push(format!(" name {}", vlan.name));
    }

    for iface in device.interfaces.values() {
        out.push("!".to_string());
        out.push(format!("interface {}", iface.name));
        if let Some(desc) = &iface.description {
            if !desc.is_empty() {
                out.push(format!(" description {desc}"));
            }
        }
        if let Some(dot1q) = iface.encapsulation_dot1q {
            out.push(format!(" encapsulation dot1Q {dot1q}"));
        }
        if let (Some(ip), Some(mask)) = (&iface.ip, &iface.mask) {
            if !ip.is_empty() && !mask.is_empty() {
                out.push(format!(" ip address {ip} {mask}"));
            } else if device.role == DeviceRole::Router && !iface.name.contains('.') {
                out.push(" no ip address".to_string());
            }
        } else if device.role == DeviceRole::Router && !iface.name.contains('.') {
            out.push(" no ip address".to_string());
        }
        if iface.mtu != 1500 {
            out.push(format!(" ip mtu {}", iface.mtu));
        }
        if let Some(helper) = &iface.helper_address {
            if !helper.is_empty() {
                out.push(format!(" ip helper-address {helper}"));
            }
        }
        if let Some(dir) = iface.nat_direction {
            out.push(format!(" ip nat {dir}"));
        }
        if let Some(acl_in) = &iface.access_group_in {
            if !acl_in.is_empty() {
                out.push(format!(" ip access-group {acl_in} in"));
            }
        }
        if let Some(acl_out) = &iface.access_group_out {
            if !acl_out.is_empty() {
                out.push(format!(" ip access-group {acl_out} out"));
            }
        }
        if device.role == DeviceRole::Switch && !iface.name.starts_with("Vlan") {
            if iface.switchport_mode == Some(SwitchportMode::Trunk) {
                out.push(" switchport mode trunk".to_string());
                if let Some(native) = iface.trunk_native_vlan {
                    if native != 1 {
                        out.push(format!(" switchport trunk native vlan {native}"));
                    }
                }
                if let Some(allowed) = &iface.trunk_allowed_vlans {
                    out.push(format!(
                        " switchport trunk allowed vlan {}",
                        format_vlan_list(allowed)
                    ));
                }
            } else if let Some(access_vlan) = iface.access_vlan {
                if access_vlan != 1 {
                    out.push(format!(" switchport access vlan {access_vlan}"));
                    out.push(" switchport mode access".to_string());
                } else if iface.port_security.as_ref().is_some_and(|ps| ps.enabled) {
                    out.push(" switchport mode access".to_string());
                }
            } else if iface.port_security.as_ref().is_some_and(|ps| ps.enabled) {
                out.push(" switchport mode access".to_string());
            }

            if let Some(ps) = &iface.port_security {
                if ps.enabled {
                    out.push(" switchport port-security".to_string());
                    if ps.maximum != 1 {
                        out.push(format!(" switchport port-security maximum {}", ps.maximum));
                    }
                    if ps.violation != PortSecurityViolation::Shutdown {
                        out.push(format!(
                            " switchport port-security violation {}",
                            ps.violation
                        ));
                    }
                    if ps.sticky {
                        out.push(" switchport port-security mac-address sticky".to_string());
                    }
                }
            }
            if iface.spanning_tree_portfast == Some(true) {
                out.push(" spanning-tree portfast".to_string());
            }
            if iface.spanning_tree_bpdu_guard == Some(true) {
                out.push(" spanning-tree bpduguard enable".to_string());
            }
            if let Some(cg) = &iface.channel_group {
                out.push(format!(" channel-group {} mode {}", cg.id, cg.mode));
            }
        }
        if let Some(net_type) = iface.ospf_network_type {
            if net_type != OspfNetworkType::Broadcast {
                out.push(format!(" ip ospf network {net_type}"));
            }
        }
        if let Some(hello) = iface.ospf_hello_interval {
            if hello != 10 {
                out.push(format!(" ip ospf hello-interval {hello}"));
            }
        }
        if let Some(dead) = iface.ospf_dead_interval {
            if dead != 40 {
                out.push(format!(" ip ospf dead-interval {dead}"));
            }
        }
        if let Some(cost) = iface.ospf_cost {
            out.push(format!(" ip ospf cost {cost}"));
        }
        if let Some(prio) = iface.ospf_priority {
            if prio != 1 {
                out.push(format!(" ip ospf priority {prio}"));
            }
        }
        if let (Some(area), Some(ospf)) = (iface.ospf_area, &device.ospf) {
            out.push(format!(" ip ospf {} area {area}", ospf.process_id));
        }
        if iface.ipv6_enabled == Some(true) {
            out.push(" ipv6 enable".to_string());
        }
        for addr in &iface.ipv6_addresses {
            match addr {
                Ipv6AddressEntry::Global {
                    address,
                    prefix,
                    eui64,
                } => {
                    let is_eui = *eui64 == Some(true);
                    let display_addr = if is_eui {
                        ipv6_network_of(address, *prefix).unwrap_or_else(|_| address.clone())
                    } else {
                        address.clone()
                    };
                    let suffix = if is_eui { " eui-64" } else { "" };
                    out.push(format!(" ipv6 address {display_addr}/{prefix}{suffix}"));
                }
                Ipv6AddressEntry::LinkLocal { address } => {
                    out.push(format!(" ipv6 address {address} link-local"));
                }
            }
        }
        if let Some(net_type) = iface.ospfv3_network_type {
            if net_type != OspfNetworkType::Broadcast {
                out.push(format!(" ipv6 ospf network {net_type}"));
            }
        }
        if let Some(hello) = iface.ospfv3_hello_interval {
            if hello != 10 {
                out.push(format!(" ipv6 ospf hello-interval {hello}"));
            }
        }
        if let Some(dead) = iface.ospfv3_dead_interval {
            if dead != 40 {
                out.push(format!(" ipv6 ospf dead-interval {dead}"));
            }
        }
        if let Some(cost) = iface.ospfv3_cost {
            out.push(format!(" ipv6 ospf cost {cost}"));
        }
        if let Some(prio) = iface.ospfv3_priority {
            if prio != 1 {
                out.push(format!(" ipv6 ospf priority {prio}"));
            }
        }
        if let Some(v3) = iface.ospfv3 {
            out.push(format!(" ipv6 ospf {} area {}", v3.process_id, v3.area));
        }
        if !iface.admin_up {
            out.push(" shutdown".to_string());
        }
    }

    if let Some(ospf) = &device.ospf {
        out.push("!".to_string());
        out.push(format!("router ospf {}", ospf.process_id));
        if let Some(rid) = &ospf.router_id {
            if !rid.is_empty() {
                out.push(format!(" router-id {rid}"));
            }
        }
        if ospf.reference_bandwidth != 100 {
            out.push(format!(
                " auto-cost reference-bandwidth {}",
                ospf.reference_bandwidth
            ));
        }
        for pi in &ospf.passive_interfaces {
            out.push(format!(" passive-interface {pi}"));
        }
        for net in &ospf.networks {
            out.push(format!(
                " network {} {} area {}",
                net.network, net.wildcard, net.area
            ));
        }
    }

    if let Some(ospfv3) = &device.ospfv3 {
        out.push("!".to_string());
        out.push(format!("ipv6 router ospf {}", ospfv3.process_id));
        if let Some(rid) = &ospfv3.router_id {
            if !rid.is_empty() {
                out.push(format!(" router-id {rid}"));
            }
        }
        if ospfv3.reference_bandwidth != 100 {
            out.push(format!(
                " auto-cost reference-bandwidth {}",
                ospfv3.reference_bandwidth
            ));
        }
        for pi in &ospfv3.passive_interfaces {
            out.push(format!(" passive-interface {pi}"));
        }
    }

    if let Some(nat) = &device.nat_overload {
        out.push("!".to_string());
        out.push(format!(
            "ip nat inside source list {} interface {} overload",
            nat.acl, nat.out_interface
        ));
    }

    if !device.static_routes.is_empty() {
        out.push("!".to_string());
        for r in &device.static_routes {
            let ad = if r.ad != 1 {
                format!(" {}", r.ad)
            } else {
                String::new()
            };
            out.push(format!(
                "ip route {} {} {}{ad}",
                r.network, r.mask, r.next_hop
            ));
        }
    }

    if !device.ipv6_static_routes.is_empty() {
        out.push("!".to_string());
        for r in &device.ipv6_static_routes {
            let mut parts = vec![format!("ipv6 route {}/{}", r.prefix, r.prefix_length)];
            if let Some(out_if) = &r.out_interface {
                if !out_if.is_empty() {
                    parts.push(out_if.clone());
                }
            }
            if let Some(nh) = &r.next_hop {
                if !nh.is_empty() {
                    parts.push(nh.clone());
                }
            }
            if r.ad != 1 {
                parts.push(r.ad.to_string());
            }
            out.push(parts.join(" "));
        }
    }

    for acl in device.acls.values() {
        out.push("!".to_string());
        out.push(format!("ip access-list {} {}", acl.kind, acl.id));
        for e in &acl.entries {
            let src = format_acl_addr(&e.src, &e.src_wildcard);
            if acl.kind == AclKind::Standard {
                out.push(format!(" {} {src}", e.action));
            } else {
                let dst = format_acl_addr(
                    e.dst.as_deref().unwrap_or("0.0.0.0"),
                    e.dst_wildcard.as_deref().unwrap_or("255.255.255.255"),
                );
                let port = e.dst_port.map(|p| format!(" eq {p}")).unwrap_or_default();
                out.push(format!(" {} {} {src} {dst}{port}", e.action, e.protocol));
            }
        }
    }

    if let Some(motd) = &device.banner_motd {
        if !motd.is_empty() {
            out.push("!".to_string());
            out.push(format!("banner motd ^C{motd}^C"));
        }
    }

    for line in device.lines.values() {
        out.push("!".to_string());
        out.push(format!("line {}", line.name));
        if line.login_local {
            out.push(" login local".to_string());
        }
        if let Some(pw) = &line.password {
            if !pw.is_empty() {
                out.push(format!(" password {pw}"));
            }
        }
        let transport = line.transport_input.join(" ");
        if transport != "all" {
            out.push(format!(" transport input {transport}"));
        }
    }

    out.push("!".to_string());
    out.push("end".to_string());
    out
}

pub fn render_ip_interface_brief(
    device: &DeviceState,
    network: &NetworkState,
    derived: &DerivedNetwork,
) -> Vec<String> {
    let mut out = vec![
        "Interface                  IP-Address      OK? Method Status                Protocol"
            .to_string(),
    ];
    for iface in device.interfaces.values() {
        let ip = iface.ip.as_deref().unwrap_or("unassigned");
        let method = if iface.ip.is_some() {
            "manual"
        } else {
            "unset "
        };
        let parent_name = iface
            .name
            .split_once('.')
            .map(|(p, _)| p)
            .unwrap_or(iface.name.as_str());
        let link = network.links.iter().find(|l| {
            (l.a.device == device.id && l.a.iface == parent_name)
                || (l.b.device == device.id && l.b.iface == parent_name)
        });
        let link_up = match link {
            Some(l) => derived.links.get(&l.id).is_some_and(|st| st.up),
            None => iface.admin_up,
        };
        let status = if !iface.admin_up {
            "administratively down"
        } else if link_up {
            "up                   "
        } else {
            "down                 "
        };
        let proto = if iface.admin_up && link_up {
            "up"
        } else {
            "down"
        };
        out.push(format!(
            "{:<26} {:<15} YES {} {} {}",
            iface.name, ip, method, status, proto
        ));
    }
    out
}

pub fn render_ip_route(device: &DeviceState, derived: &DerivedNetwork) -> Vec<String> {
    let routes = derived
        .routes
        .get(&device.id)
        .map(Vec::as_slice)
        .unwrap_or(&[]);
    let mut out = vec![
        "Codes: C - connected, S - static, O - OSPF, * - candidate default".to_string(),
        String::new(),
    ];
    if routes.is_empty() {
        out.push("Gateway of last resort is not set".to_string());
        return out;
    }
    let def = routes
        .iter()
        .find(|r| r.network == "0.0.0.0" && r.prefix == 0);
    match def {
        Some(d) => out.push(format!(
            "Gateway of last resort is {} to network 0.0.0.0",
            d.next_hop.as_deref().unwrap_or(&d.out_interface)
        )),
        None => out.push("Gateway of last resort is not set".to_string()),
    }
    out.push(String::new());
    let mut sorted: Vec<_> = routes.iter().collect();
    sorted.sort_by(|a, b| a.network.cmp(&b.network));
    for r in sorted {
        let code = route_code_str(r.code);
        let tag = if r.network == "0.0.0.0" && r.prefix == 0 {
            format!("{code}*")
        } else {
            format!("{code} ")
        };
        if r.code == RouteCode::C {
            out.push(format!(
                "{tag}   {}/{} is directly connected, {}",
                r.network, r.prefix, r.out_interface
            ));
        } else {
            out.push(format!(
                "{tag}   {}/{} [{}/{}] via {}, {}",
                r.network,
                r.prefix,
                r.ad,
                r.metric,
                r.next_hop.as_deref().unwrap_or(&r.out_interface),
                r.out_interface
            ));
        }
    }
    out
}

pub fn render_ospf_neighbors(device: &DeviceState, derived: &DerivedNetwork) -> Vec<String> {
    if device.ospf.is_none() {
        return vec!["% OSPF is not enabled on this router".to_string()];
    }
    let neighbors = derived
        .ospf_neighbors
        .get(&device.id)
        .map(Vec::as_slice)
        .unwrap_or(&[]);
    let mut out = vec![
        "Neighbor ID     Pri   State           Dead Time   Address         Interface".to_string(),
    ];
    for n in neighbors {
        let state = ospf_state_str(n.state);
        out.push(format!(
            "{:<15} {:<5} {:<15} 00:00:35    {:<15} {}",
            n.neighbor_router_id, n.priority, state, n.neighbor_ip, n.local_interface
        ));
        if let Some(reason) = &n.reason {
            if !reason.is_empty() {
                out.push(format!("  ! {reason}"));
            }
        }
    }
    if neighbors.is_empty() {
        out.push("(no OSPF neighbors formed)".to_string());
    }
    out
}

pub fn render_ospf_interface(device: &DeviceState) -> Vec<String> {
    let Some(ospf) = &device.ospf else {
        return vec!["% OSPF is not enabled".to_string()];
    };
    let mut out = Vec::new();
    for iface in device.interfaces.values() {
        let (Some(ip), Some(mask)) = (&iface.ip, &iface.mask) else {
            continue;
        };
        let passive = ospf.passive_interfaces.iter().any(|p| p == &iface.name);
        let hello = iface.ospf_hello_interval.unwrap_or(10);
        let dead = iface.ospf_dead_interval.unwrap_or(hello * 4);
        let net_type = iface
            .ospf_network_type
            .unwrap_or(OspfNetworkType::Broadcast)
            .to_string()
            .to_ascii_uppercase();
        let area_str = iface
            .ospf_area
            .map(|a| a.to_string())
            .unwrap_or_else(|| "matched by network".to_string());
        out.push(format!(
            "{} is {}",
            iface.name,
            if iface.admin_up {
                "up, line protocol is up"
            } else {
                "administratively down"
            }
        ));
        out.push(format!(
            "  Internet Address {ip}, Mask {mask}, Area {area_str}"
        ));
        out.push(format!(
            "  Process ID {}, Network Type {net_type}, Cost: {}, MTU: {}",
            ospf.process_id,
            iface.ospf_cost.unwrap_or(1),
            iface.mtu
        ));
        out.push(format!(
            "  Timer intervals configured, Hello {hello}, Dead {dead}"
        ));
        if passive {
            out.push("  No Hellos (Passive interface)".to_string());
        }
    }
    out
}

pub fn render_vlan_brief(device: &DeviceState) -> Vec<String> {
    let mut out = vec![
        "VLAN Name                             Status    Ports".to_string(),
        "---- -------------------------------- --------- -------------------------------"
            .to_string(),
    ];
    for (&id, vlan) in &device.vlans {
        let mut ports: Vec<String> = device
            .interfaces
            .values()
            .filter(|i| {
                !i.name.starts_with("Vlan")
                    && !i.name.starts_with("Port-channel")
                    && i.switchport_mode.unwrap_or(SwitchportMode::Access) == SwitchportMode::Access
                    && i.access_vlan.unwrap_or(1) == id
            })
            .map(|i| short_interface_name(&i.name))
            .collect();
        ports.sort();
        out.push(format!(
            "{:<4} {:<32} active    {}",
            vlan.id,
            vlan.name,
            ports.join(", ")
        ));
    }
    out
}

pub fn render_interfaces_trunk(device: &DeviceState) -> Vec<String> {
    let trunks: Vec<_> = device
        .interfaces
        .values()
        .filter(|i| i.switchport_mode == Some(SwitchportMode::Trunk))
        .collect();
    if trunks.is_empty() {
        return vec!["(no trunk interfaces configured)".to_string()];
    }
    let mut out =
        vec!["Port        Mode         Encapsulation  Status        Native vlan".to_string()];
    for t in &trunks {
        out.push(format!(
            "{:<11} on           802.1q         {} {}",
            short_interface_name(&t.name),
            if t.admin_up {
                "trunking     "
            } else {
                "down         "
            },
            t.trunk_native_vlan.unwrap_or(1)
        ));
    }
    out.push(String::new());
    out.push("Port        Vlans allowed on trunk".to_string());
    for t in &trunks {
        let allowed = match &t.trunk_allowed_vlans {
            Some(list) => format_vlan_list(list),
            None => "1-4094".to_string(),
        };
        out.push(format!("{:<11} {allowed}", short_interface_name(&t.name)));
    }
    out
}

pub fn render_ether_channel_summary(device: &DeviceState, derived: &DerivedNetwork) -> Vec<String> {
    let channels = derived
        .ether_channels
        .get(&device.id)
        .map(Vec::as_slice)
        .unwrap_or(&[]);
    let mut out = vec![
        "Flags:  D - down        P - bundled in port-channel".to_string(),
        "        I - stand-alone S - Layer2   U - in use".to_string(),
        String::new(),
        "Group  Port-channel  Protocol    Ports".to_string(),
        "------+-------------+-----------+-----------------------------------------------"
            .to_string(),
    ];
    if channels.is_empty() {
        out.push("(no EtherChannel groups configured)".to_string());
        return out;
    }
    for ch in channels {
        let po = format!("Po{}({})", ch.group_id, if ch.up { "SU" } else { "SD" });
        let ports = ch
            .members
            .iter()
            .map(|m| {
                format!(
                    "{}({})",
                    short_interface_name(&m.iface),
                    etherchannel_flag_str(m.flag)
                )
            })
            .collect::<Vec<_>>()
            .join(" ");
        out.push(format!(
            "{:<6} {:<13} {:<11} {}",
            ch.group_id,
            po,
            etherchannel_protocol_str(ch.protocol),
            ports
        ));
        if let Some(reason) = &ch.reason {
            if !reason.is_empty() {
                out.push(format!("  ! {reason}"));
            }
        }
    }
    out
}

pub fn render_spanning_tree(device: &DeviceState, derived: &DerivedNetwork) -> Vec<String> {
    let summaries = derived
        .stp
        .get(&device.id)
        .map(Vec::as_slice)
        .unwrap_or(&[]);
    if summaries.is_empty() {
        return vec!["% Spanning tree is only available on switches".to_string()];
    }
    let mode = device
        .stp
        .as_ref()
        .map(|s| s.mode)
        .unwrap_or(StpMode::RapidPvst);
    let mut out = Vec::new();
    for s in summaries {
        out.push(format!("VLAN{:04}", s.vlan));
        out.push(format!("  Spanning tree enabled protocol {mode}"));
        out.push(format!(
            "  Root ID    {}{}",
            s.root_bridge_id,
            if s.is_root {
                " (This bridge is the root)"
            } else {
                ""
            }
        ));
        out.push(format!(
            "  Bridge ID  Priority {}  Address {}",
            s.priority, s.mac
        ));
        out.push(String::new());
        out.push("Interface        Role Sts Cost      Prio.Nbr Type".to_string());
        out.push(
            "---------------- ---- --- --------- -------- --------------------------------"
                .to_string(),
        );
        for p in &s.ports {
            out.push(format!(
                "{:<16} {:<4} {} {:<9} 128.1    P2p",
                short_interface_name(&p.iface),
                stp_role_str(p.role),
                stp_state_str(p.state),
                p.cost
            ));
        }
        out.push(String::new());
    }
    out
}

pub fn render_access_lists(device: &DeviceState) -> Vec<String> {
    if device.acls.is_empty() {
        return vec!["(no access lists configured)".to_string()];
    }
    let mut out = Vec::new();
    for acl in device.acls.values() {
        let kind_label = match acl.kind {
            AclKind::Standard => "Standard",
            AclKind::Extended => "Extended",
        };
        out.push(format!("{kind_label} IP access list {}", acl.id));
        for (idx, e) in acl.entries.iter().enumerate() {
            let seq = (idx + 1) * 10;
            let src = format_acl_addr(&e.src, &e.src_wildcard);
            let matches = if e.hits > 0 {
                format!(" ({} matches)", e.hits)
            } else {
                String::new()
            };
            if acl.kind == AclKind::Standard {
                out.push(format!("    {seq} {} {src}{matches}", e.action));
            } else {
                let dst = format_acl_addr(
                    e.dst.as_deref().unwrap_or("0.0.0.0"),
                    e.dst_wildcard.as_deref().unwrap_or("255.255.255.255"),
                );
                let port = e.dst_port.map(|p| format!(" eq {p}")).unwrap_or_default();
                out.push(format!(
                    "    {seq} {} {} {src} {dst}{port}{matches}",
                    e.action, e.protocol
                ));
            }
        }
    }
    out
}

pub fn render_port_security(device: &DeviceState) -> Vec<String> {
    let secured: Vec<_> = device
        .interfaces
        .values()
        .filter(|i| i.port_security.as_ref().is_some_and(|ps| ps.enabled))
        .collect();
    let mut out = vec![
        "Secure Port  MaxSecureAddr  CurrentAddr  SecurityViolation  Security Action".to_string(),
        "               (Count)       (Count)          (Count)".to_string(),
        "---------------------------------------------------------------------------".to_string(),
    ];
    for iface in &secured {
        let ps = iface.port_security.as_ref().expect("filtered enabled");
        out.push(format!(
            "{:<12} {:>8} {:>13} {:>15}       {}{}",
            short_interface_name(&iface.name),
            ps.maximum,
            0,
            0,
            ps.violation,
            if ps.sticky { " (sticky)" } else { "" }
        ));
    }
    if secured.is_empty() {
        out.push("(no port-security interfaces enabled)".to_string());
    }
    out
}

pub fn render_dhcp_pools(device: &DeviceState) -> Vec<String> {
    if device.dhcp_pools.is_empty() {
        return vec!["(no DHCP pools configured)".to_string()];
    }
    let mut out = Vec::new();
    for pool in device.dhcp_pools.values() {
        out.push(format!("Pool {} :", pool.name));
        out.push(format!(
            " Network         : {} {}",
            pool.network.as_deref().unwrap_or("(unset)"),
            pool.mask.as_deref().unwrap_or("")
        ));
        out.push(format!(
            " Default-router  : {}",
            pool.default_router.as_deref().unwrap_or("(unset)")
        ));
        if let Some(dns) = &pool.dns_server {
            if !dns.is_empty() {
                out.push(format!(" DNS server      : {dns}"));
            }
        }
    }
    if !device.dhcp_excluded.is_empty() {
        out.push(String::new());
        out.push("Excluded ranges:".to_string());
        for ex in &device.dhcp_excluded {
            match &ex.end {
                Some(end) if !end.is_empty() => out.push(format!("  {} - {end}", ex.start)),
                _ => out.push(format!("  {}", ex.start)),
            }
        }
    }
    out
}

pub fn render_nat_translations(network: &NetworkState) -> Vec<String> {
    if network.nat_translations.is_empty() {
        return vec!["(no active NAT translations)".to_string()];
    }
    let mut out = vec![
        "Pro  Inside global         Inside local          Outside local         Outside global"
            .to_string(),
    ];
    let len = network.nat_translations.len();
    let start = len.saturating_sub(20);
    for t in &network.nat_translations[start..] {
        out.push(format!(
            "{:<4} {:<21} {:<21} {:<21} {}",
            t.protocol.to_string(),
            t.inside_global,
            t.inside_local,
            t.outside_local,
            t.outside_global
        ));
    }
    out
}

pub fn render_ipv6_interface_brief(
    device: &DeviceState,
    network: &NetworkState,
    derived: &DerivedNetwork,
) -> Vec<String> {
    let mut out = Vec::new();
    for iface in device.interfaces.values() {
        let parent_name = iface
            .name
            .split_once('.')
            .map(|(p, _)| p)
            .unwrap_or(iface.name.as_str());
        let link = network.links.iter().find(|l| {
            (l.a.device == device.id && l.a.iface == parent_name)
                || (l.b.device == device.id && l.b.iface == parent_name)
        });
        let link_up = match link {
            Some(l) => derived.links.get(&l.id).is_some_and(|st| st.up),
            None => iface.admin_up,
        };
        let status = if !iface.admin_up {
            "administratively down"
        } else if link_up {
            "up"
        } else {
            "down"
        };
        let proto = if iface.admin_up && link_up {
            "up"
        } else {
            "down"
        };
        out.push(format!("{:<26} [{status}/{proto}]", iface.name));

        let ll = effective_link_local(iface);
        let globals: Vec<_> = iface
            .ipv6_addresses
            .iter()
            .filter_map(|a| match a {
                Ipv6AddressEntry::Global {
                    address, prefix, ..
                } => Some((address.as_str(), *prefix)),
                Ipv6AddressEntry::LinkLocal { .. } => None,
            })
            .collect();
        if ll.is_none() && globals.is_empty() {
            out.push("    unassigned".to_string());
        } else {
            if let Some(ll_addr) = ll {
                out.push(format!("    {ll_addr}"));
            }
            for (addr, prefix) in globals {
                out.push(format!("    {addr}/{prefix}"));
            }
        }
    }
    out
}

pub fn render_ipv6_route(device: &DeviceState, derived: &DerivedNetwork) -> Vec<String> {
    let routes = derived
        .ipv6_routes
        .get(&device.id)
        .map(Vec::as_slice)
        .unwrap_or(&[]);
    let mut out = vec![
        format!("IPv6 Routing Table - default - {} entries", routes.len()),
        "Codes: C - Connected, L - Local, S - Static, U - Per-user Static route".to_string(),
        "       O - OSPF, OI - OSPF intra, OE1 - OSPF ext 1, OE2 - OSPF ext 2".to_string(),
    ];
    if routes.is_empty() {
        out.push("(no IPv6 routes)".to_string());
        return out;
    }
    let mut sorted: Vec<_> = routes.iter().collect();
    sorted.sort_by_key(|r| format!("{}/{}", r.network, r.prefix));
    for r in sorted {
        let code = route_code_str(r.code);
        if r.code == RouteCode::C {
            out.push(format!("{code}   {}/{} [0/0]", r.network, r.prefix));
            out.push(format!("     via {}, directly connected", r.out_interface));
        } else {
            out.push(format!(
                "{code}   {}/{} [{}/{}]",
                r.network, r.prefix, r.ad, r.metric
            ));
            let nh_part = match &r.next_hop {
                Some(nh) if !nh.is_empty() => format!("{nh}, "),
                _ => String::new(),
            };
            out.push(format!("     via {nh_part}{}", r.out_interface));
        }
    }
    out
}

pub fn render_ospfv3_neighbors(device: &DeviceState, derived: &DerivedNetwork) -> Vec<String> {
    let Some(ospfv3) = &device.ospfv3 else {
        return vec!["% OSPFv3 is not enabled on this router".to_string()];
    };
    let neighbors = derived
        .ospfv3_neighbors
        .get(&device.id)
        .map(Vec::as_slice)
        .unwrap_or(&[]);
    let mut out = vec![
        format!("OSPFv3 {} address-family ipv6", ospfv3.process_id),
        "Neighbor ID     Pri   State           Dead Time   Interface ID    Interface".to_string(),
    ];
    for n in neighbors {
        let state = ospf_state_str(n.state);
        out.push(format!(
            "{:<15} {:<5} {:<15} 00:00:35    4               {}",
            n.neighbor_router_id, n.priority, state, n.local_interface
        ));
        if let Some(reason) = &n.reason {
            if !reason.is_empty() {
                out.push(format!("  ! {reason} ({})", n.neighbor_ip));
            }
        }
    }
    if neighbors.is_empty() {
        out.push("(no OSPFv3 neighbors formed)".to_string());
    }
    out
}

pub fn render_ospfv3_interface(device: &DeviceState) -> Vec<String> {
    if device.ospfv3.is_none() {
        return vec!["% OSPFv3 is not enabled".to_string()];
    }
    let ospfv3 = device.ospfv3.as_ref().expect("checked Some");
    let mut out = Vec::new();
    for iface in device.interfaces.values() {
        let Some(v3) = iface.ospfv3 else {
            continue;
        };
        let ll = effective_link_local(iface);
        let passive = ospfv3.passive_interfaces.iter().any(|p| p == &iface.name);
        let hello = iface.ospfv3_hello_interval.unwrap_or(10);
        let dead = iface.ospfv3_dead_interval.unwrap_or(hello * 4);
        let net_type = iface
            .ospfv3_network_type
            .unwrap_or(OspfNetworkType::Broadcast)
            .to_string()
            .to_ascii_uppercase();
        out.push(format!(
            "{} is {}",
            iface.name,
            if iface.admin_up {
                "up, line protocol is up"
            } else {
                "administratively down"
            }
        ));
        out.push(format!(
            "  Link Local Address {}, Interface ID 4",
            ll.as_deref().unwrap_or("(none)")
        ));
        out.push(format!(
            "  Area {}, Process ID {}, Network Type {net_type}, Cost: {}, MTU: {}",
            v3.area,
            v3.process_id,
            iface.ospfv3_cost.unwrap_or(1),
            iface.mtu
        ));
        out.push(format!(
            "  Timer intervals configured, Hello {hello}, Dead {dead}"
        ));
        if passive {
            out.push("  No Hellos (Passive interface)".to_string());
        }
    }
    if out.is_empty() {
        out.push("(no interfaces enabled for OSPFv3)".to_string());
    }
    out
}

pub fn render_ipv6_protocols(device: &DeviceState) -> Vec<String> {
    let Some(ospfv3) = &device.ospfv3 else {
        return vec!["(no dynamic IPv6 routing protocols configured)".to_string()];
    };
    let has_ipv4 = device
        .interfaces
        .values()
        .any(|i| i.admin_up && i.ip.as_ref().is_some_and(|ip| !ip.is_empty()));
    let rid_label = ospfv3.router_id.as_deref().unwrap_or(if has_ipv4 {
        "(auto from IPv4)"
    } else {
        "(none - configure router-id)"
    });
    let ospf_ifaces: Vec<_> = device
        .interfaces
        .values()
        .filter(|i| i.ospfv3.is_some_and(|v| v.process_id == ospfv3.process_id))
        .collect();
    let passive_label = if ospfv3.passive_interfaces.is_empty() {
        "none".to_string()
    } else {
        ospfv3.passive_interfaces.join(", ")
    };
    let mut out = vec![
        format!("IPv6 Routing Protocol is \"ospfv3 {}\"", ospfv3.process_id),
        format!("  Router ID {rid_label}"),
        format!(
            "  Reference bandwidth unit is {} mbps",
            ospfv3.reference_bandwidth
        ),
        format!(
            "  IPv6 unicast-routing: {}",
            if device.ipv6_unicast_routing {
                "enabled"
            } else {
                "disabled"
            }
        ),
        format!("  Passive Interface(s): {passive_label}"),
        "  Interfaces (Area):".to_string(),
    ];
    if ospf_ifaces.is_empty() {
        out.push("    none".to_string());
    } else {
        for i in ospf_ifaces {
            out.push(format!(
                "    {} (Area {})",
                i.name,
                i.ospfv3.expect("filtered Some").area
            ));
        }
    }
    out
}
