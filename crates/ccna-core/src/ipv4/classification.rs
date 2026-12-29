use super::address::{ipv4_from_octets, Ipv4Cidr};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum AddressClass {
    A,
    B,
    C,
    D,
    E,
    Unspecified,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct RangeBlock {
    pub name: &'static str,
    pub cidr: &'static str,
    pub description: &'static str,
}

pub const RFC1918: [RangeBlock; 3] = [
    RangeBlock {
        name: "private",
        cidr: "10.0.0.0/8",
        description: "RFC 1918, 16 777 216 addresses, class A",
    },
    RangeBlock {
        name: "private",
        cidr: "172.16.0.0/12",
        description: "RFC 1918, 1 048 576 addresses, class B",
    },
    RangeBlock {
        name: "private",
        cidr: "192.168.0.0/16",
        description: "RFC 1918, 65 536 addresses, class B",
    },
];

const fn to_mask(prefix: u8) -> u32 {
    if prefix == 0 {
        0
    } else {
        u32::MAX << (32 - prefix)
    }
}

const fn contains(cidr: Ipv4Cidr, address: u32) -> bool {
    let mask = to_mask(cidr.prefix);
    (address & mask) == (cidr.address & mask)
}

pub const fn classify_address(address: u32) -> AddressClass {
    if address == 0 {
        return AddressClass::Unspecified;
    }
    let first = (address >> 24) as u8;
    if first < 127 {
        AddressClass::A
    } else if first < 192 {
        AddressClass::B
    } else if first < 224 {
        AddressClass::C
    } else if first < 240 {
        AddressClass::D
    } else {
        AddressClass::E
    }
}

pub const fn is_rfc1918(address: u32) -> bool {
    contains(
        Ipv4Cidr {
            address: ipv4_from_octets(10, 0, 0, 0),
            prefix: 8,
        },
        address,
    ) || contains(
        Ipv4Cidr {
            address: ipv4_from_octets(172, 16, 0, 0),
            prefix: 12,
        },
        address,
    ) || contains(
        Ipv4Cidr {
            address: ipv4_from_octets(192, 168, 0, 0),
            prefix: 16,
        },
        address,
    )
}

pub const fn is_loopback(address: u32) -> bool {
    contains(
        Ipv4Cidr {
            address: ipv4_from_octets(127, 0, 0, 0),
            prefix: 8,
        },
        address,
    )
}

pub const fn is_link_local_ipv4(address: u32) -> bool {
    contains(
        Ipv4Cidr {
            address: ipv4_from_octets(169, 254, 0, 0),
            prefix: 16,
        },
        address,
    )
}

pub const fn is_multicast(address: u32) -> bool {
    contains(
        Ipv4Cidr {
            address: ipv4_from_octets(224, 0, 0, 0),
            prefix: 4,
        },
        address,
    )
}

pub const fn is_unspecified(address: u32) -> bool {
    address == 0
}

pub const fn is_broadcast(address: u32) -> bool {
    address == u32::MAX
}
