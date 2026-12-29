use std::borrow::Cow;

use serde::{Deserialize, Serialize};

use super::allocation::DomainAllocation;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum BlockKind {
    Cards,
    Review,
    Quiz,
    Subnet,
    Read,
    Lab,
    Exam,
    ReviewErrors,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Block {
    pub kind: BlockKind,
    pub minutes: u32,
    pub label: Cow<'static, str>,
    pub domain_id: Option<Cow<'static, str>>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum PlanDayKind {
    Study,
    Exam,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlanDay {
    pub date: String,
    pub minutes: u32,
    pub kind: PlanDayKind,
    pub label: Cow<'static, str>,
    pub focus: Option<Cow<'static, str>>,
    pub is_final_week: bool,
    pub blocks: Vec<Block>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DomainInput {
    pub id: String,
    pub weight: f64,
    #[serde(default)]
    pub accuracy: Option<f64>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlanConfig {
    pub exam_date: String,
    pub minutes_per_day: u32,
    pub now: String,
    #[serde(default)]
    pub new_cards_per_day: Option<u32>,
    #[serde(default)]
    pub exam_every_days: Option<usize>,
    #[serde(default)]
    pub final_week_days: Option<usize>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Plan {
    pub days: Vec<PlanDay>,
    pub allocation: Vec<DomainAllocation>,
    pub learning_minutes: u32,
    pub study_days: usize,
    pub exam_days: usize,
    pub daily_minutes: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Default)]
pub struct AllocationOptions {
    pub floor_fraction: Option<f64>,
    pub ceil_fraction: Option<f64>,
    pub weakness_strength: Option<f64>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReadinessInput {
    pub domains: Vec<DomainInput>,
    pub coverage: f64,
    pub days_since_study: f64,
    pub recent_mock_scores: Vec<f64>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Readiness {
    pub score: f64,
    pub weighted_accuracy: f64,
    pub coverage: f64,
    pub recency_factor: f64,
    pub mock_factor: f64,
}
