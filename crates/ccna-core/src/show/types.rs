use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum ShowScenarioType {
    IpRoute,
    SpanningTree,
    InterfacesTrunk,
    OspfNeighbor,
    AccessLists,
    MacAddressTable,
}

impl ShowScenarioType {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::IpRoute => "ip-route",
            Self::SpanningTree => "spanning-tree",
            Self::InterfacesTrunk => "interfaces-trunk",
            Self::OspfNeighbor => "ospf-neighbor",
            Self::AccessLists => "access-lists",
            Self::MacAddressTable => "mac-address-table",
        }
    }
}

pub const SHOW_SCENARIO_TYPES: [ShowScenarioType; 6] = [
    ShowScenarioType::IpRoute,
    ShowScenarioType::SpanningTree,
    ShowScenarioType::InterfacesTrunk,
    ShowScenarioType::OspfNeighbor,
    ShowScenarioType::AccessLists,
    ShowScenarioType::MacAddressTable,
];

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum ShowExerciseType {
    Mixed,
    IpRoute,
    SpanningTree,
    InterfacesTrunk,
    OspfNeighbor,
    AccessLists,
    MacAddressTable,
}

impl ShowExerciseType {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Mixed => "mixed",
            Self::IpRoute => "ip-route",
            Self::SpanningTree => "spanning-tree",
            Self::InterfacesTrunk => "interfaces-trunk",
            Self::OspfNeighbor => "ospf-neighbor",
            Self::AccessLists => "access-lists",
            Self::MacAddressTable => "mac-address-table",
        }
    }
}

pub const SHOW_EXERCISE_TYPES: [ShowExerciseType; 7] = [
    ShowExerciseType::Mixed,
    ShowExerciseType::IpRoute,
    ShowExerciseType::SpanningTree,
    ShowExerciseType::InterfacesTrunk,
    ShowExerciseType::OspfNeighbor,
    ShowExerciseType::AccessLists,
    ShowExerciseType::MacAddressTable,
];

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ShowOptionId {
    A,
    B,
    C,
    D,
}

pub const SHOW_OPTION_IDS: [ShowOptionId; 4] = [
    ShowOptionId::A,
    ShowOptionId::B,
    ShowOptionId::C,
    ShowOptionId::D,
];

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ShowOption {
    pub id: ShowOptionId,
    pub text: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShowExercise {
    #[serde(rename = "type")]
    pub kind: ShowExerciseType,
    pub resolved_type: ShowScenarioType,
    pub difficulty: u8,
    pub seed: String,
    pub domain_id: String,
    pub device_prompt: String,
    pub command: String,
    pub output: Vec<String>,
    pub context: Option<String>,
    pub question: String,
    pub options: [ShowOption; 4],
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SolvedShowExercise {
    pub exercise: ShowExercise,
    pub correct_option_id: ShowOptionId,
    pub explanation: String,
    pub highlight_lines: Vec<usize>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShowValidationResult {
    pub correct: bool,
    pub correct_option_id: ShowOptionId,
    pub resolved_type: ShowScenarioType,
    pub explanation: String,
    pub highlight_lines: Vec<usize>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ShowGenerationOptions {
    pub kind: ShowExerciseType,
    pub difficulty: u8,
    pub seed: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ShowValidationInput {
    pub kind: ShowExerciseType,
    pub difficulty: u8,
    pub seed: String,
    pub chosen: ShowOptionId,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
pub struct ShowTypeStats {
    pub attempted: u64,
    pub correct: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShowStats {
    pub totals: ShowTypeStats,
    pub by_type: BTreeMap<ShowScenarioType, ShowTypeStats>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RawShowScenario {
    pub domain_id: &'static str,
    pub device_prompt: String,
    pub command: String,
    pub output: Vec<String>,
    pub context: Option<String>,
    pub question: String,
    pub correct_answer: String,
    pub distractors: [String; 3],
    pub explanation: String,
    pub highlight_lines: Vec<usize>,
}
