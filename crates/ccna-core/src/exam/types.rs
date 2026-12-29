use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

pub use crate::backup::AttemptKind;
use crate::content::schema::{QuestionOption, QuestionType};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PoolQuestion {
    pub id: String,
    pub domain_id: String,
    pub topic_id: String,
    #[serde(rename = "type")]
    pub kind: QuestionType,
    pub stem: String,
    pub options: Vec<QuestionOption>,
    pub correct: Vec<String>,
    pub explanation: String,
    pub difficulty: u8,
    pub tags: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExamConfig {
    pub kind: AttemptKind,
    pub count: usize,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub duration_ms: Option<u64>,
    pub cutoff: u32,
    pub weight_by_domain: BTreeMap<String, f64>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AttemptItem {
    pub index: usize,
    pub question: PoolQuestion,
    pub chosen: Option<Vec<String>>,
    pub correct: Option<bool>,
    pub time_ms: Option<u64>,
    pub flagged: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DomainBreakdown {
    pub domain_id: String,
    pub total: usize,
    pub correct: usize,
    pub accuracy: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AttemptResult {
    pub count: usize,
    pub correct: usize,
    pub with_domain: Vec<DomainBreakdown>,
    pub raw_score: f64,
    pub scaled_score: u32,
    pub passed: bool,
    pub cutoff: u32,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AttemptSession {
    pub id: String,
    pub config: ExamConfig,
    pub seed: String,
    pub items: Vec<AttemptItem>,
    pub started_at: i64,
}
