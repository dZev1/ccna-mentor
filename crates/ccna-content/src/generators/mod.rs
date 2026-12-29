pub mod access;
pub mod addressing;
pub mod automation;
pub mod etherchannel;
pub mod ospf;
pub mod private_range;
pub mod protocol_port;
pub mod security;
pub mod services;
pub mod static_case;
pub mod subnetting;

use ccna_core::quizgen::QuestionGenerator;

use self::access::{STP_COST_GENERATOR, VLAN_TAGGING_LENGTH_GENERATOR};
use self::addressing::{BINARY_DECIMAL_GENERATOR, OSI_LAYER_GENERATOR};
use self::automation::{AUTOMATION_ROLES_GENERATOR, JSON_PARSE_GENERATOR, REST_METHOD_GENERATOR};
use self::etherchannel::{
    ETHERCHANNEL_HASH_GENERATOR, ETHERCHANNEL_PROTOCOL_GENERATOR, MAC_LEARNING_GENERATOR,
};
use self::ospf::OSPF_COST_GENERATOR;
use self::private_range::{PRIVATE_RANGE_COUNT_GENERATOR, PRIVATE_RANGE_GENERATOR};
use self::protocol_port::{PROTOCOL_PORT_GENERATOR, PROTOCOL_TRANSPORT_GENERATOR};
use self::security::{ACL_EVALUATION_GENERATOR, PORT_SECURITY_GENERATOR, VLAN_HOPPING_GENERATOR};
use self::services::{DHCP_DORA_GENERATOR, PAT_OVERLOAD_GENERATOR};
use self::subnetting::{
    FLSM_GENERATOR, LONGEST_PREFIX_MATCH_GENERATOR, SUBNET_BROADCAST_GENERATOR,
    SUBNET_HOST_COUNT_GENERATOR, SUBNET_MASK_GENERATOR, SUBNET_NETWORK_GENERATOR,
    SUBNET_WILDCARD_GENERATOR, SUMMARIZE_GENERATOR,
};

const ALL_GENERATORS: &[&dyn QuestionGenerator] = &[
    &BINARY_DECIMAL_GENERATOR,
    &OSI_LAYER_GENERATOR,
    &PROTOCOL_PORT_GENERATOR,
    &PROTOCOL_TRANSPORT_GENERATOR,
    &PRIVATE_RANGE_GENERATOR,
    &PRIVATE_RANGE_COUNT_GENERATOR,
    &STP_COST_GENERATOR,
    &VLAN_TAGGING_LENGTH_GENERATOR,
    &ETHERCHANNEL_PROTOCOL_GENERATOR,
    &ETHERCHANNEL_HASH_GENERATOR,
    &MAC_LEARNING_GENERATOR,
    &SUBNET_NETWORK_GENERATOR,
    &SUBNET_BROADCAST_GENERATOR,
    &SUBNET_HOST_COUNT_GENERATOR,
    &SUBNET_MASK_GENERATOR,
    &SUBNET_WILDCARD_GENERATOR,
    &FLSM_GENERATOR,
    &SUMMARIZE_GENERATOR,
    &LONGEST_PREFIX_MATCH_GENERATOR,
    &OSPF_COST_GENERATOR,
    &PAT_OVERLOAD_GENERATOR,
    &DHCP_DORA_GENERATOR,
    &ACL_EVALUATION_GENERATOR,
    &PORT_SECURITY_GENERATOR,
    &VLAN_HOPPING_GENERATOR,
    &JSON_PARSE_GENERATOR,
    &REST_METHOD_GENERATOR,
    &AUTOMATION_ROLES_GENERATOR,
];

/// Returns all 28 procedural question generators in the exact order defined by
/// `packages/content/src/generators/index.ts`.
pub fn generators() -> &'static [&'static dyn QuestionGenerator] {
    ALL_GENERATORS
}

/// Looks up a registered generator by its slug ID (e.g. `"gen-ospf-cost"`).
pub fn find_generator(id: &str) -> Option<&'static dyn QuestionGenerator> {
    ALL_GENERATORS.iter().copied().find(|g| g.id() == id)
}

/// Formats an unsigned integer with comma thousands grouping, matching
/// JavaScript `Number.toLocaleString('en-US')`.
pub(crate) fn format_en_us_number(n: u64) -> String {
    let s = n.to_string();
    let bytes = s.as_bytes();
    let len = bytes.len();
    let mut out = String::with_capacity(len + len / 3);
    for (i, &b) in bytes.iter().enumerate() {
        if i > 0 && (len - i) % 3 == 0 {
            out.push(',');
        }
        out.push(b as char);
    }
    out
}

#[cfg(test)]
mod tests {
    use super::format_en_us_number;

    #[test]
    fn formats_en_us_thousands_grouping() {
        assert_eq!(format_en_us_number(0), "0");
        assert_eq!(format_en_us_number(64), "64");
        assert_eq!(format_en_us_number(999), "999");
        assert_eq!(format_en_us_number(1_000), "1,000");
        assert_eq!(format_en_us_number(1_544), "1,544");
        assert_eq!(format_en_us_number(65_536), "65,536");
        assert_eq!(format_en_us_number(100_000), "100,000");
        assert_eq!(format_en_us_number(1_048_576), "1,048,576");
        assert_eq!(format_en_us_number(16_777_216), "16,777,216");
    }
}
