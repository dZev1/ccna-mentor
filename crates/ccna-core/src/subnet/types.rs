use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum SubnetExerciseType {
    NetworkAddress,
    BroadcastAddress,
    FirstUsable,
    LastUsable,
    HostCount,
    PrefixFromMask,
    MaskFromPrefix,
    WildcardFromPrefix,
    SplitEqual,
    Vlsm,
    Summarize,
    #[serde(rename = "ipv6-split-64")]
    Ipv6Split64,
    #[serde(rename = "ipv6-eui64")]
    Ipv6Eui64,
    #[serde(rename = "ipv6-link-local")]
    Ipv6LinkLocal,
}

impl SubnetExerciseType {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::NetworkAddress => "network-address",
            Self::BroadcastAddress => "broadcast-address",
            Self::FirstUsable => "first-usable",
            Self::LastUsable => "last-usable",
            Self::HostCount => "host-count",
            Self::PrefixFromMask => "prefix-from-mask",
            Self::MaskFromPrefix => "mask-from-prefix",
            Self::WildcardFromPrefix => "wildcard-from-prefix",
            Self::SplitEqual => "split-equal",
            Self::Vlsm => "vlsm",
            Self::Summarize => "summarize",
            Self::Ipv6Split64 => "ipv6-split-64",
            Self::Ipv6Eui64 => "ipv6-eui64",
            Self::Ipv6LinkLocal => "ipv6-link-local",
        }
    }
}

pub const SUBNET_EXERCISE_TYPES: [SubnetExerciseType; 14] = [
    SubnetExerciseType::NetworkAddress,
    SubnetExerciseType::BroadcastAddress,
    SubnetExerciseType::FirstUsable,
    SubnetExerciseType::LastUsable,
    SubnetExerciseType::HostCount,
    SubnetExerciseType::PrefixFromMask,
    SubnetExerciseType::MaskFromPrefix,
    SubnetExerciseType::WildcardFromPrefix,
    SubnetExerciseType::SplitEqual,
    SubnetExerciseType::Vlsm,
    SubnetExerciseType::Summarize,
    SubnetExerciseType::Ipv6Split64,
    SubnetExerciseType::Ipv6Eui64,
    SubnetExerciseType::Ipv6LinkLocal,
];

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct VlsmRequirement {
    pub label: String,
    pub hosts: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "kebab-case")]
pub enum SubnetInput {
    Cidr {
        cidr: String,
    },
    Mask {
        mask: String,
    },
    Prefix {
        prefix: u8,
    },
    Split {
        parent: String,
        count: u64,
        index: usize,
    },
    Vlsm {
        block: String,
        requirements: Vec<VlsmRequirement>,
        target: usize,
    },
    Routes {
        routes: Vec<String>,
    },
    #[serde(rename = "ipv6-split")]
    Ipv6Split {
        cidr: String,
        index: u64,
    },
    #[serde(rename = "ipv6-eui64")]
    Ipv6Eui64 {
        mac: String,
        prefix: String,
    },
    #[serde(rename = "ipv6-link-local")]
    Ipv6LinkLocal {
        mac: String,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SubnetExercise {
    #[serde(rename = "type")]
    pub kind: SubnetExerciseType,
    pub difficulty: u8,
    pub seed: String,
    pub input: SubnetInput,
    pub prompt: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SolveResult {
    pub answer: String,
    pub explanation: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GenerationOptions {
    pub kind: SubnetExerciseType,
    pub difficulty: u8,
    pub seed: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ValidateResult {
    pub correct: bool,
    pub expected: String,
    pub explanation: String,
}
