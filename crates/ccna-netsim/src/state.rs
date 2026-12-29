use std::collections::BTreeMap;

use crate::ios_names::{format_vlan_list, ipv6_network_of, normalize_interface_name};
use crate::types::{
    AclKind, CliMode, DeviceRole, DeviceState, InterfaceConfig, Ipv6AddressEntry,
    LabDeviceTemplate, LineConfig, LinkEndpoint, NetSimLabSpec, NetworkState, OspfNetworkType,
    PcConfig, PcMode, PortSecurityViolation, StpConfig, StpMode, SwitchportMode, TopologyLink,
    VlanConfig,
};

pub fn format_acl_addr(addr: &str, wildcard: &str) -> String {
    if addr == "0.0.0.0" && wildcard == "255.255.255.255" {
        return "any".to_string();
    }
    if wildcard == "0.0.0.0" {
        return format!("host {addr}");
    }
    format!("{addr} {wildcard}")
}

pub fn device_hash_byte(device_id: &str) -> String {
    let val = device_id
        .encode_utf16()
        .fold(11u32, |acc, ch| (acc * 31 + u32::from(ch)) % 250);
    format!("{val:02x}")
}

pub fn mac_for_interface_index(device_id: &str, iface_index: usize) -> String {
    let dev_byte = device_hash_byte(device_id);
    let if_byte = ((iface_index + 1) & 0xff) as u8;
    format!("00:50:79:aa:{dev_byte}:{if_byte:02x}")
}

pub fn mac_for_interface_name(device_id: &str, iface_name: &str) -> String {
    let dev_byte = device_hash_byte(device_id);
    let hash = iface_name
        .encode_utf16()
        .fold(1u32, |acc, ch| (acc * 33 + u32::from(ch)) % 120);
    let if_byte = (0x80 + (hash % 120)) as u8;
    format!("00:50:79:aa:{dev_byte}:{if_byte:02x}")
}

pub fn create_interface(name: &str, role: DeviceRole, mac: Option<String>) -> InterfaceConfig {
    let is_loopback = name.starts_with("Loopback");
    let is_svi = name.starts_with("Vlan");
    let is_port_channel = name.starts_with("Port-channel");
    let is_subif = name.contains('.');
    let default_up = role == DeviceRole::Switch
        || role == DeviceRole::Pc
        || is_loopback
        || is_port_channel
        || is_subif;
    let is_switchport = role == DeviceRole::Switch && !is_svi && !is_loopback;

    InterfaceConfig {
        name: name.to_string(),
        description: None,
        admin_up: if is_svi { false } else { default_up },
        ip: None,
        mask: None,
        mac,
        ipv6_enabled: None,
        ipv6_addresses: Vec::new(),
        mtu: 1500,
        encapsulation_dot1q: None,
        switchport_mode: is_switchport.then_some(SwitchportMode::Access),
        access_vlan: is_switchport.then_some(1),
        trunk_native_vlan: None,
        trunk_allowed_vlans: None,
        port_security: None,
        spanning_tree_portfast: None,
        spanning_tree_bpdu_guard: None,
        channel_group: None,
        ospf_area: None,
        ospf_network_type: None,
        ospf_hello_interval: None,
        ospf_dead_interval: None,
        ospf_cost: None,
        ospf_priority: None,
        ospfv3: None,
        ospfv3_network_type: None,
        ospfv3_hello_interval: None,
        ospfv3_dead_interval: None,
        ospfv3_cost: None,
        ospfv3_priority: None,
        helper_address: None,
        nat_direction: None,
        access_group_in: None,
        access_group_out: None,
    }
}

pub fn create_device_from_template(template: &LabDeviceTemplate) -> DeviceState {
    let mut interfaces = BTreeMap::new();
    for (idx, raw_name) in template.interfaces.iter().enumerate() {
        let name = normalize_interface_name(raw_name).unwrap_or_else(|| raw_name.clone());
        let mac = mac_for_interface_index(&template.id, idx);
        interfaces.insert(
            name.clone(),
            create_interface(&name, template.role, Some(mac)),
        );
    }

    let mac_suffix = device_hash_byte(&template.id);

    let mut lines = BTreeMap::new();
    lines.insert(
        "console 0".to_string(),
        LineConfig {
            name: "console 0".to_string(),
            login_local: false,
            password: None,
            transport_input: vec!["all".to_string()],
        },
    );
    lines.insert(
        "vty 0 4".to_string(),
        LineConfig {
            name: "vty 0 4".to_string(),
            login_local: false,
            password: None,
            transport_input: vec!["all".to_string()],
        },
    );

    let mut vlans = BTreeMap::new();
    vlans.insert(
        1,
        VlanConfig {
            id: 1,
            name: "default".to_string(),
        },
    );

    let stp = (template.role == DeviceRole::Switch).then(|| StpConfig {
        mode: StpMode::RapidPvst,
        priorities: BTreeMap::new(),
        mac: template
            .stp_mac
            .clone()
            .unwrap_or_else(|| format!("000c.29aa.00{mac_suffix}")),
    });

    let pc = (template.role == DeviceRole::Pc).then(|| {
        let tpl_pc = template.pc.as_ref();
        PcConfig {
            mode: tpl_pc.map(|p| p.mode).unwrap_or(PcMode::Static),
            ip: tpl_pc.and_then(|p| p.ip.clone()),
            mask: tpl_pc.and_then(|p| p.mask.clone()),
            gateway: tpl_pc.and_then(|p| p.gateway.clone()),
            dns: tpl_pc.and_then(|p| p.dns.clone()),
            ipv6: tpl_pc.and_then(|p| p.ipv6.clone()),
            ipv6_prefix: tpl_pc.and_then(|p| p.ipv6_prefix),
            ipv6_gateway: tpl_pc.and_then(|p| p.ipv6_gateway.clone()),
            mac: tpl_pc
                .and_then(|p| p.mac.clone())
                .unwrap_or_else(|| format!("00:50:79:66:68:{mac_suffix}")),
        }
    });

    DeviceState {
        id: template.id.clone(),
        role: template.role,
        hostname: template.hostname.clone(),
        x: template.x,
        y: template.y,
        enable_secret: None,
        domain_name: None,
        rsa_key_bits: None,
        service_password_encryption: false,
        banner_motd: None,
        users: BTreeMap::new(),
        lines,
        interfaces,
        vlans,
        stp,
        static_routes: Vec::new(),
        ipv6_unicast_routing: false,
        ipv6_static_routes: Vec::new(),
        ospf: None,
        ospfv3: None,
        acls: BTreeMap::new(),
        dhcp_excluded: Vec::new(),
        dhcp_pools: BTreeMap::new(),
        nat_overload: None,
        pc,
        saved_config: None,
        cli_mode: CliMode::UserExec,
        cli_context: None,
    }
}

pub fn clone_network(network: &NetworkState) -> NetworkState {
    network.clone()
}

pub fn create_empty_network(spec: &NetSimLabSpec) -> NetworkState {
    let mut devices = BTreeMap::new();
    for template in &spec.devices {
        devices.insert(template.id.clone(), create_device_from_template(template));
    }
    let links = spec
        .links
        .iter()
        .map(|link| TopologyLink {
            id: link.id.clone(),
            a: LinkEndpoint {
                device: link.a.device.clone(),
                iface: normalize_interface_name(&link.a.iface)
                    .unwrap_or_else(|| link.a.iface.clone()),
            },
            b: LinkEndpoint {
                device: link.b.device.clone(),
                iface: normalize_interface_name(&link.b.iface)
                    .unwrap_or_else(|| link.b.iface.clone()),
            },
        })
        .collect();

    NetworkState {
        devices,
        links,
        nat_translations: Vec::new(),
    }
}

/// Emits a canonical, sorted list of semantic configuration statements for a
/// device. Used by the Boson-style semantic grader so abbreviations, command
/// order, and `show` history never cause false positives or false negatives.
pub fn extract_semantic_config(device: &DeviceState) -> Vec<String> {
    if device.role == DeviceRole::Pc {
        return Vec::new();
    }
    let mut lines = Vec::new();

    lines.push(format!("hostname {}", device.hostname));
    if let Some(secret) = &device.enable_secret {
        if !secret.is_empty() {
            lines.push(format!("enable secret {secret}"));
        }
    }
    if device.service_password_encryption {
        lines.push("service password-encryption".to_string());
    }
    if let Some(domain) = &device.domain_name {
        if !domain.is_empty() {
            lines.push(format!("ip domain-name {domain}"));
        }
    }
    if device.ipv6_unicast_routing {
        lines.push("ipv6 unicast-routing".to_string());
    }
    if let Some(bits) = device.rsa_key_bits {
        if bits > 0 {
            lines.push(format!("crypto key rsa {bits}"));
        }
    }
    if let Some(motd) = &device.banner_motd {
        if !motd.is_empty() {
            lines.push(format!("banner motd {motd}"));
        }
    }

    for (username, user) in &device.users {
        lines.push(format!("username {username} secret {}", user.secret));
    }

    for excl in &device.dhcp_excluded {
        match &excl.end {
            Some(end) if !end.is_empty() => {
                lines.push(format!("ip dhcp excluded-address {} {end}", excl.start));
            }
            _ => {
                lines.push(format!("ip dhcp excluded-address {}", excl.start));
            }
        }
    }

    for pool in device.dhcp_pools.values() {
        lines.push(format!("ip dhcp pool {}", pool.name));
        if let (Some(net), Some(mask)) = (&pool.network, &pool.mask) {
            if !net.is_empty() && !mask.is_empty() {
                lines.push(format!("ip dhcp pool {} > network {net} {mask}", pool.name));
            }
        }
        if let Some(gw) = &pool.default_router {
            if !gw.is_empty() {
                lines.push(format!("ip dhcp pool {} > default-router {gw}", pool.name));
            }
        }
        if let Some(dns) = &pool.dns_server {
            if !dns.is_empty() {
                lines.push(format!("ip dhcp pool {} > dns-server {dns}", pool.name));
            }
        }
    }

    for (&id, vlan) in &device.vlans {
        if id == 1 {
            continue;
        }
        lines.push(format!("vlan {}", vlan.id));
        if vlan.name != format!("VLAN{:04}", vlan.id) {
            lines.push(format!("vlan {} > name {}", vlan.id, vlan.name));
        }
    }

    if let Some(stp) = &device.stp {
        if stp.mode != StpMode::RapidPvst {
            lines.push(format!("spanning-tree mode {}", stp.mode));
        }
        for (&vlan, &prio) in &stp.priorities {
            lines.push(format!("spanning-tree vlan {vlan} priority {prio}"));
        }
    }

    for iface in device.interfaces.values() {
        let prefix = format!("interface {} >", iface.name);
        if let Some(desc) = &iface.description {
            if !desc.is_empty() {
                lines.push(format!("{prefix} description {desc}"));
            }
        }
        if let Some(dot1q) = iface.encapsulation_dot1q {
            lines.push(format!("{prefix} encapsulation dot1Q {dot1q}"));
        }
        if let (Some(ip), Some(mask)) = (&iface.ip, &iface.mask) {
            if !ip.is_empty() && !mask.is_empty() {
                lines.push(format!("{prefix} ip address {ip} {mask}"));
            }
        }
        if iface.mtu != 1500 {
            lines.push(format!("{prefix} ip mtu {}", iface.mtu));
        }
        if let Some(helper) = &iface.helper_address {
            if !helper.is_empty() {
                lines.push(format!("{prefix} ip helper-address {helper}"));
            }
        }
        if let Some(dir) = iface.nat_direction {
            lines.push(format!("{prefix} ip nat {dir}"));
        }
        if let Some(acl_in) = &iface.access_group_in {
            if !acl_in.is_empty() {
                lines.push(format!("{prefix} ip access-group {acl_in} in"));
            }
        }
        if let Some(acl_out) = &iface.access_group_out {
            if !acl_out.is_empty() {
                lines.push(format!("{prefix} ip access-group {acl_out} out"));
            }
        }
        if device.role == DeviceRole::Switch && !iface.name.starts_with("Vlan") {
            if iface.switchport_mode == Some(SwitchportMode::Trunk) {
                lines.push(format!("{prefix} switchport mode trunk"));
                if let Some(native) = iface.trunk_native_vlan {
                    if native != 1 {
                        lines.push(format!("{prefix} switchport trunk native vlan {native}"));
                    }
                }
                if let Some(allowed) = &iface.trunk_allowed_vlans {
                    lines.push(format!(
                        "{prefix} switchport trunk allowed vlan {}",
                        format_vlan_list(allowed)
                    ));
                }
            } else if let Some(access_vlan) = iface.access_vlan {
                if access_vlan != 1 {
                    lines.push(format!("{prefix} switchport mode access"));
                    lines.push(format!("{prefix} switchport access vlan {access_vlan}"));
                } else if iface.switchport_mode == Some(SwitchportMode::Access)
                    && iface.port_security.as_ref().is_some_and(|ps| ps.enabled)
                {
                    lines.push(format!("{prefix} switchport mode access"));
                }
            } else if iface.switchport_mode == Some(SwitchportMode::Access)
                && iface.port_security.as_ref().is_some_and(|ps| ps.enabled)
            {
                lines.push(format!("{prefix} switchport mode access"));
            }

            if let Some(ps) = &iface.port_security {
                if ps.enabled {
                    lines.push(format!("{prefix} switchport port-security"));
                    if ps.maximum != 1 {
                        lines.push(format!(
                            "{prefix} switchport port-security maximum {}",
                            ps.maximum
                        ));
                    }
                    if ps.violation != PortSecurityViolation::Shutdown {
                        lines.push(format!(
                            "{prefix} switchport port-security violation {}",
                            ps.violation
                        ));
                    }
                    if ps.sticky {
                        lines.push(format!(
                            "{prefix} switchport port-security mac-address sticky"
                        ));
                    }
                }
            }
            if iface.spanning_tree_portfast == Some(true) {
                lines.push(format!("{prefix} spanning-tree portfast"));
            }
            if iface.spanning_tree_bpdu_guard == Some(true) {
                lines.push(format!("{prefix} spanning-tree bpduguard enable"));
            }
            if let Some(cg) = &iface.channel_group {
                lines.push(format!("{prefix} channel-group {} mode {}", cg.id, cg.mode));
            }
        }
        if let Some(net_type) = iface.ospf_network_type {
            if net_type != OspfNetworkType::Broadcast {
                lines.push(format!("{prefix} ip ospf network {net_type}"));
            }
        }
        if let Some(hello) = iface.ospf_hello_interval {
            if hello != 10 {
                lines.push(format!("{prefix} ip ospf hello-interval {hello}"));
            }
        }
        if let Some(dead) = iface.ospf_dead_interval {
            if dead != 40 {
                lines.push(format!("{prefix} ip ospf dead-interval {dead}"));
            }
        }
        if let Some(cost) = iface.ospf_cost {
            lines.push(format!("{prefix} ip ospf cost {cost}"));
        }
        if let Some(prio) = iface.ospf_priority {
            if prio != 1 {
                lines.push(format!("{prefix} ip ospf priority {prio}"));
            }
        }
        if let Some(area) = iface.ospf_area {
            lines.push(format!("{prefix} ip ospf area {area}"));
        }
        if iface.ipv6_enabled == Some(true) {
            lines.push(format!("{prefix} ipv6 enable"));
        }

        let mut sorted_ipv6: Vec<&Ipv6AddressEntry> = iface.ipv6_addresses.iter().collect();
        sorted_ipv6.sort_by_key(|a| match a {
            Ipv6AddressEntry::Global {
                address,
                prefix,
                eui64,
            } => format!("0:{address}/{prefix}:{}", usize::from(eui64 == &Some(true))),
            Ipv6AddressEntry::LinkLocal { address } => format!("1:{address}"),
        });
        for addr in sorted_ipv6 {
            match addr {
                Ipv6AddressEntry::Global {
                    address,
                    prefix: pfx,
                    eui64,
                } => {
                    let is_eui = *eui64 == Some(true);
                    let display_addr = if is_eui {
                        ipv6_network_of(address, *pfx).unwrap_or_else(|_| address.clone())
                    } else {
                        address.clone()
                    };
                    let suffix = if is_eui { " eui-64" } else { "" };
                    lines.push(format!(
                        "{prefix} ipv6 address {display_addr}/{pfx}{suffix}"
                    ));
                }
                Ipv6AddressEntry::LinkLocal { address } => {
                    lines.push(format!("{prefix} ipv6 address {address} link-local"));
                }
            }
        }

        if let Some(net_type) = iface.ospfv3_network_type {
            if net_type != OspfNetworkType::Broadcast {
                lines.push(format!("{prefix} ipv6 ospf network {net_type}"));
            }
        }
        if let Some(hello) = iface.ospfv3_hello_interval {
            if hello != 10 {
                lines.push(format!("{prefix} ipv6 ospf hello-interval {hello}"));
            }
        }
        if let Some(dead) = iface.ospfv3_dead_interval {
            if dead != 40 {
                lines.push(format!("{prefix} ipv6 ospf dead-interval {dead}"));
            }
        }
        if let Some(cost) = iface.ospfv3_cost {
            lines.push(format!("{prefix} ipv6 ospf cost {cost}"));
        }
        if let Some(prio) = iface.ospfv3_priority {
            if prio != 1 {
                lines.push(format!("{prefix} ipv6 ospf priority {prio}"));
            }
        }
        if let Some(v3) = iface.ospfv3 {
            lines.push(format!(
                "{prefix} ipv6 ospf {} area {}",
                v3.process_id, v3.area
            ));
        }

        let default_up = device.role == DeviceRole::Switch
            || iface.name.starts_with("Loopback")
            || iface.name.starts_with("Port-channel")
            || iface.name.contains('.');
        let is_svi = iface.name.starts_with("Vlan");
        let expected_default = if is_svi { false } else { default_up };
        if iface.admin_up != expected_default {
            if iface.admin_up {
                lines.push(format!("{prefix} no shutdown"));
            } else {
                lines.push(format!("{prefix} shutdown"));
            }
        }
    }

    if let Some(ospf) = &device.ospf {
        let p = format!("router ospf {} >", ospf.process_id);
        if let Some(rid) = &ospf.router_id {
            if !rid.is_empty() {
                lines.push(format!("{p} router-id {rid}"));
            }
        }
        if ospf.reference_bandwidth != 100 {
            lines.push(format!(
                "{p} auto-cost reference-bandwidth {}",
                ospf.reference_bandwidth
            ));
        }
        let mut passive = ospf.passive_interfaces.clone();
        passive.sort();
        for pi in passive {
            lines.push(format!("{p} passive-interface {pi}"));
        }
        let mut nets = ospf.networks.clone();
        nets.sort_by_key(|n| format!("{}/{}/{}", n.network, n.wildcard, n.area));
        for net in nets {
            lines.push(format!(
                "{p} network {} {} area {}",
                net.network, net.wildcard, net.area
            ));
        }
    }

    if let Some(ospfv3) = &device.ospfv3 {
        let p = format!("ipv6 router ospf {} >", ospfv3.process_id);
        if let Some(rid) = &ospfv3.router_id {
            if !rid.is_empty() {
                lines.push(format!("{p} router-id {rid}"));
            }
        }
        if ospfv3.reference_bandwidth != 100 {
            lines.push(format!(
                "{p} auto-cost reference-bandwidth {}",
                ospfv3.reference_bandwidth
            ));
        }
        let mut passive = ospfv3.passive_interfaces.clone();
        passive.sort();
        for pi in passive {
            lines.push(format!("{p} passive-interface {pi}"));
        }
    }

    let mut static_routes = device.static_routes.clone();
    static_routes.sort_by_key(|r| format!("{}/{}/{}/{}", r.network, r.mask, r.next_hop, r.ad));
    for route in static_routes {
        let ad_suffix = if route.ad != 1 {
            format!(" {}", route.ad)
        } else {
            String::new()
        };
        lines.push(format!(
            "ip route {} {} {}{ad_suffix}",
            route.network, route.mask, route.next_hop
        ));
    }

    let mut ipv6_static_routes = device.ipv6_static_routes.clone();
    ipv6_static_routes.sort_by_key(|r| {
        format!(
            "{}/{}/{}/{}/{}",
            r.prefix,
            r.prefix_length,
            r.out_interface.as_deref().unwrap_or(""),
            r.next_hop.as_deref().unwrap_or(""),
            r.ad
        )
    });
    for route in ipv6_static_routes {
        let mut parts = vec![format!(
            "ipv6 route {}/{}",
            route.prefix, route.prefix_length
        )];
        if let Some(out_if) = &route.out_interface {
            if !out_if.is_empty() {
                parts.push(out_if.clone());
            }
        }
        if let Some(nh) = &route.next_hop {
            if !nh.is_empty() {
                parts.push(nh.clone());
            }
        }
        if route.ad != 1 {
            parts.push(route.ad.to_string());
        }
        lines.push(parts.join(" "));
    }

    if let Some(nat) = &device.nat_overload {
        lines.push(format!(
            "ip nat inside source list {} interface {} overload",
            nat.acl, nat.out_interface
        ));
    }

    for acl in device.acls.values() {
        let header = format!("ip access-list {} {} >", acl.kind, acl.id);
        for (idx, entry) in acl.entries.iter().enumerate() {
            let src_str = format_acl_addr(&entry.src, &entry.src_wildcard);
            if acl.kind == AclKind::Standard {
                lines.push(format!("{header} #{} {} {src_str}", idx + 1, entry.action));
            } else {
                let dst_str = format_acl_addr(
                    entry.dst.as_deref().unwrap_or("0.0.0.0"),
                    entry.dst_wildcard.as_deref().unwrap_or("255.255.255.255"),
                );
                let port_str = entry
                    .dst_port
                    .map(|p| format!(" eq {p}"))
                    .unwrap_or_default();
                lines.push(format!(
                    "{header} #{} {} {} {src_str} {dst_str}{port_str}",
                    idx + 1,
                    entry.action,
                    entry.protocol
                ));
            }
        }
    }

    for line in device.lines.values() {
        let p = format!("line {} >", line.name);
        if line.login_local {
            lines.push(format!("{p} login local"));
        }
        if let Some(pw) = &line.password {
            if !pw.is_empty() {
                lines.push(format!("{p} password {pw}"));
            }
        }
        let transport = line.transport_input.join(" ");
        if transport != "all" {
            lines.push(format!("{p} transport input {transport}"));
        }
    }

    lines
}
