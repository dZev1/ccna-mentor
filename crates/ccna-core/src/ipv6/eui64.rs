use super::address::{format_ipv6, Ipv6Cidr, Ipv6Error};

pub const LINK_LOCAL_CIDR: Ipv6Cidr = Ipv6Cidr {
    address: 0xfe80_0000_0000_0000_0000_0000_0000_0000,
    prefix: 10,
};
pub const UNIQUE_LOCAL_CIDR: Ipv6Cidr = Ipv6Cidr {
    address: 0xfc00_0000_0000_0000_0000_0000_0000_0000,
    prefix: 7,
};
pub const GUA_CIDR: Ipv6Cidr = Ipv6Cidr {
    address: 0x2000_0000_0000_0000_0000_0000_0000_0000,
    prefix: 3,
};
pub const MULTICAST_CIDR: Ipv6Cidr = Ipv6Cidr {
    address: 0xff00_0000_0000_0000_0000_0000_0000_0000,
    prefix: 8,
};
pub const LOOPBACK_CIDR: Ipv6Cidr = Ipv6Cidr {
    address: 1,
    prefix: 128,
};

const fn in_cidr(cidr: Ipv6Cidr, address: u128) -> bool {
    let shift = 128 - cidr.prefix;
    if shift == 128 {
        return true;
    }
    (address >> shift) == (cidr.address >> shift)
}

pub const fn is_link_local(address: u128) -> bool {
    in_cidr(LINK_LOCAL_CIDR, address)
}

pub const fn is_unique_local(address: u128) -> bool {
    in_cidr(UNIQUE_LOCAL_CIDR, address)
}

pub const fn is_global_unicast(address: u128) -> bool {
    in_cidr(GUA_CIDR, address)
}

pub const fn is_multicast(address: u128) -> bool {
    in_cidr(MULTICAST_CIDR, address)
}

pub const fn is_loopback(address: u128) -> bool {
    address == LOOPBACK_CIDR.address
}

pub const fn is_unspecified(address: u128) -> bool {
    address == 0
}

pub const fn address_class_name(address: u128) -> &'static str {
    if is_unspecified(address) {
        return "unspecified";
    }
    if is_loopback(address) {
        return "loopback";
    }
    if is_link_local(address) {
        return "link local (fe80::/10)";
    }
    if is_unique_local(address) {
        return "unique local (fc00::/7)";
    }
    if is_multicast(address) {
        return "multicast (ff00::/8)";
    }
    if is_global_unicast(address) {
        return "global unicast (2000::/3)";
    }
    "other"
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct MacAddress {
    pub octets: [u8; 6],
}

pub fn parse_mac(text: &str) -> Result<MacAddress, Ipv6Error> {
    let normalized = text.trim().to_ascii_lowercase().replace('-', ":");
    let parts: Vec<&str> = normalized.split(':').collect();

    if parts.len() != 6 {
        return Err(Ipv6Error(format!(
            "invalid MAC address \"{text}\": expected six octets"
        )));
    }

    let mut octets = [0u8; 6];
    for (idx, part) in parts.iter().enumerate() {
        if part.len() != 2 || !part.bytes().all(|b| b.is_ascii_hexdigit()) {
            return Err(Ipv6Error(format!(
                "invalid MAC address \"{text}\": \"{part}\" is not two hex digits"
            )));
        }
        octets[idx] = u8::from_str_radix(part, 16).map_err(|_| {
            Ipv6Error(format!(
                "invalid MAC address \"{text}\": \"{part}\" is not two hex digits"
            ))
        })?;
    }

    Ok(MacAddress { octets })
}

pub fn format_mac(mac: MacAddress) -> String {
    let [a, b, c, d, e, f] = mac.octets;
    format!("{a:02x}:{b:02x}:{c:02x}:{d:02x}:{e:02x}:{f:02x}")
}

/// Modified EUI-64 interface identifier per RFC 4291 Appendix A.
pub fn eui64_from_mac(text: &str) -> Result<u64, Ipv6Error> {
    let mac = parse_mac(text)?;
    let [o0, o1, o2, o3, o4, o5] = mac.octets;
    let first = o0 ^ 0b10;
    Ok(u64::from_be_bytes([first, o1, o2, 0xff, 0xfe, o3, o4, o5]))
}

pub fn mac_from_eui64(iid: u64) -> Result<String, Ipv6Error> {
    let octets = iid.to_be_bytes();
    if octets[3] != 0xff || octets[4] != 0xfe {
        return Err(Ipv6Error(
            "the interface identifier is not a valid modified EUI-64".to_string(),
        ));
    }

    let mac = MacAddress {
        octets: [
            octets[0] ^ 0b10,
            octets[1],
            octets[2],
            octets[5],
            octets[6],
            octets[7],
        ],
    };
    Ok(format_mac(mac))
}

pub const fn interface_id(address: u128) -> u64 {
    address as u64
}

pub const fn link_local_from_eui64(iid: u64) -> u128 {
    (0xfe80u128 << 112) | (iid as u128)
}

pub fn link_local_from_mac(mac: &str) -> Result<String, Ipv6Error> {
    Ok(format_ipv6(link_local_from_eui64(eui64_from_mac(mac)?)))
}

pub const fn is_eui64_iid(iid: u64) -> bool {
    ((iid >> 24) & 0xffff) == 0xfffe
}
