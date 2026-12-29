use std::collections::{BTreeMap, HashSet};

use serde::{Deserialize, Serialize};
use serde_json::Value;
use thiserror::Error;

use crate::content::issues::ValidationIssue;
use crate::content::schema::{is_option_id, is_slug, QuestionOption, QuestionType};

pub const BACKUP_KIND: &str = "ccna-mentor-backup";
pub const BACKUP_VERSION: u32 = 1;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct BackupMaxRows {
    pub imports: usize,
    pub cards: usize,
    pub questions: usize,
    pub review_log: usize,
    pub attempts: usize,
    pub attempt_items: usize,
    pub subnet_sessions: usize,
    pub show_sessions: usize,
    pub lab_sessions: usize,
}

/// Keep the restore transactional: anything bigger is a malformed upload.
pub const BACKUP_MAX_ROWS: BackupMaxRows = BackupMaxRows {
    imports: 2_000,
    cards: 20_000,
    questions: 20_000,
    review_log: 200_000,
    attempts: 5_000,
    attempt_items: 5_000 * 200,
    subnet_sessions: 200_000,
    show_sessions: 200_000,
    lab_sessions: 5_000,
};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum UserSource {
    Imported,
    Custom,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AttemptKind {
    Practice,
    Exam,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AttemptItemSource {
    Authored,
    Generated,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum LabSessionStatus {
    InProgress,
    Downloaded,
    Deployed,
    Solved,
    GaveUp,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PersistedFsrsCard {
    pub due: f64,
    pub stability: f64,
    pub difficulty: f64,
    pub elapsed_days: f64,
    pub scheduled_days: f64,
    pub learning_steps: f64,
    pub reps: f64,
    pub lapses: f64,
    pub state: u8,
    #[serde(default)]
    pub last_review: Option<f64>,
}

impl PersistedFsrsCard {
    pub fn validate(&self) -> bool {
        self.due.is_finite()
            && self.stability.is_finite()
            && self.difficulty.is_finite()
            && self.elapsed_days.is_finite()
            && self.scheduled_days.is_finite()
            && self.learning_steps.is_finite()
            && self.reps.is_finite()
            && self.lapses.is_finite()
            && self.state <= 3
            && self.last_review.is_none_or(f64::is_finite)
    }

    pub fn parse_and_validate(raw: &str) -> Result<Self, serde_json::Error> {
        serde_json::from_str::<Self>(raw)
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CardInput {
    pub topic_id: String,
    pub front: String,
    pub back: String,
    #[serde(default)]
    pub hint: Option<String>,
}

fn default_question_difficulty() -> u8 {
    2
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QuestionInput {
    pub topic_id: String,
    #[serde(rename = "type")]
    pub kind: QuestionType,
    pub stem: String,
    pub options: Vec<QuestionOption>,
    pub correct: Vec<String>,
    #[serde(default)]
    pub explanation: String,
    #[serde(default = "default_question_difficulty")]
    pub difficulty: u8,
    #[serde(default)]
    pub tags: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupUserCard {
    pub id: String,
    pub topic_id: String,
    pub front: String,
    pub back: String,
    pub hint: Option<String>,
    pub source: UserSource,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupUserQuestion {
    pub id: String,
    pub topic_id: String,
    #[serde(rename = "type")]
    pub kind: QuestionType,
    pub stem: String,
    pub options: Vec<QuestionOption>,
    pub correct: Vec<String>,
    pub explanation: String,
    pub difficulty: u8,
    pub tags: Vec<String>,
    pub source: UserSource,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupSrsCard {
    pub card_id: String,
    pub fsrs_state: String,
    pub due: String,
    pub stability: f64,
    pub difficulty: f64,
    pub reps: u64,
    pub lapses: u64,
    pub source: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupReviewLog {
    pub id: String,
    pub card_id: String,
    pub ts: String,
    pub grade: u8,
    pub duration_ms: u64,
    pub mode: String,
    pub state: u8,
    pub scheduled_days: f64,
    pub stability: f64,
    pub difficulty: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupDomainBreakdown {
    pub domain_id: String,
    pub total: u64,
    pub correct: u64,
    pub accuracy: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupAttempt {
    pub id: String,
    pub kind: AttemptKind,
    pub seed: String,
    pub count: u64,
    pub cutoff: i64,
    pub started_at: String,
    pub finished_at: Option<String>,
    pub duration_ms: Option<u64>,
    pub raw_score: Option<f64>,
    pub scaled_score: Option<i64>,
    pub passed: Option<i64>,
    pub breakdown: Option<Vec<BackupDomainBreakdown>>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupAttemptItem {
    pub id: String,
    pub attempt_id: String,
    pub item_index: u64,
    pub source: AttemptItemSource,
    pub question_id: String,
    #[serde(rename = "type")]
    pub kind: QuestionType,
    pub stem: String,
    pub options: Vec<QuestionOption>,
    pub correct: Vec<String>,
    pub explanation: String,
    pub difficulty: u8,
    pub domain_id: String,
    pub topic_id: String,
    pub tags: Vec<String>,
    pub chosen: Option<Vec<String>>,
    pub correct_flag: Option<i64>,
    pub time_ms: Option<u64>,
    pub flagged: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupImport {
    pub id: String,
    pub name: String,
    pub format: String,
    pub imported_at: String,
    pub item_count: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupSubnetSession {
    pub id: String,
    pub ts: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub difficulty: u8,
    pub seed: String,
    pub score: u8,
    pub duration_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupShowSession {
    pub id: String,
    pub ts: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub difficulty: u8,
    pub seed: String,
    pub score: u8,
    pub duration_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupLabSession {
    pub id: String,
    pub lab_id: String,
    pub status: LabSessionStatus,
    pub started_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Backup {
    pub kind: String,
    pub version: u32,
    pub exported_at: String,
    pub content_hash: Option<String>,
    pub settings: BTreeMap<String, Value>,
    pub imports: Vec<BackupImport>,
    pub cards: Vec<BackupUserCard>,
    pub questions: Vec<BackupUserQuestion>,
    pub srs_cards: Vec<BackupSrsCard>,
    pub review_log: Vec<BackupReviewLog>,
    pub attempts: Vec<BackupAttempt>,
    pub attempt_items: Vec<BackupAttemptItem>,
    #[serde(default)]
    pub subnet_sessions: Vec<BackupSubnetSession>,
    #[serde(default)]
    pub show_sessions: Vec<BackupShowSession>,
    #[serde(default)]
    pub lab_sessions: Vec<BackupLabSession>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupCounts {
    pub settings: usize,
    pub imports: usize,
    pub cards: usize,
    pub questions: usize,
    pub srs_cards: usize,
    pub review_log: usize,
    pub attempts: usize,
    pub attempt_items: usize,
    pub subnet_sessions: usize,
    pub show_sessions: usize,
    pub lab_sessions: usize,
}

#[derive(Debug, Error)]
pub enum BackupError {
    #[error("failed to parse backup JSON: {0}")]
    Json(#[from] serde_json::Error),
    #[error("invalid backup ({} issues): {}", .0.len(), format_issues(.0))]
    Validation(Vec<ValidationIssue>),
}

fn format_issues(issues: &[ValidationIssue]) -> String {
    issues
        .iter()
        .map(|i| format!("{}: {}", i.path, i.message))
        .collect::<Vec<_>>()
        .join("; ")
}

fn check_len(value: &str, min: usize, max: usize, path: String, issues: &mut Vec<ValidationIssue>) {
    let len = value.chars().count();
    if len < min || len > max {
        issues.push(ValidationIssue::new(
            path,
            format!("string length must be between {min} and {max}, got {len}"),
        ));
    }
}

fn check_topic_slug(value: &str, path: String, issues: &mut Vec<ValidationIssue>) {
    let len = value.chars().count();
    if len == 0 || len > 120 || !is_slug(value) {
        issues.push(ValidationIssue::new(
            path,
            "topicId must be a slug such as \"d1-osi-tcpip\"",
        ));
    }
}

pub fn validate_card_input(input: &CardInput) -> Result<CardInput, Vec<ValidationIssue>> {
    let mut issues = Vec::new();
    let normalized = CardInput {
        topic_id: input.topic_id.clone(),
        front: input.front.trim().to_string(),
        back: input.back.trim().to_string(),
        hint: input.hint.as_ref().map(|h| h.trim().to_string()),
    };

    check_topic_slug(&normalized.topic_id, "topicId".to_string(), &mut issues);
    if normalized.front.is_empty() {
        issues.push(ValidationIssue::new("front", "front is required"));
    } else if normalized.front.chars().count() > 2000 {
        issues.push(ValidationIssue::new(
            "front",
            "front must be at most 2000 characters",
        ));
    }
    if normalized.back.is_empty() {
        issues.push(ValidationIssue::new("back", "back is required"));
    } else if normalized.back.chars().count() > 2000 {
        issues.push(ValidationIssue::new(
            "back",
            "back must be at most 2000 characters",
        ));
    }
    if let Some(hint) = &normalized.hint {
        if hint.chars().count() > 500 {
            issues.push(ValidationIssue::new(
                "hint",
                "hint must be at most 500 characters",
            ));
        }
    }

    if issues.is_empty() {
        Ok(normalized)
    } else {
        Err(issues)
    }
}

pub fn validate_question_input(
    input: &QuestionInput,
) -> Result<QuestionInput, Vec<ValidationIssue>> {
    let mut issues = Vec::new();
    let normalized = QuestionInput {
        topic_id: input.topic_id.clone(),
        kind: input.kind,
        stem: input.stem.trim().to_string(),
        options: input
            .options
            .iter()
            .map(|o| QuestionOption {
                id: o.id.clone(),
                text: o.text.trim().to_string(),
            })
            .collect(),
        correct: input.correct.clone(),
        explanation: input.explanation.trim().to_string(),
        difficulty: input.difficulty,
        tags: input.tags.iter().map(|t| t.trim().to_string()).collect(),
    };

    check_topic_slug(&normalized.topic_id, "topicId".to_string(), &mut issues);
    if normalized.stem.is_empty() {
        issues.push(ValidationIssue::new("stem", "stem is required"));
    } else if normalized.stem.chars().count() > 2000 {
        issues.push(ValidationIssue::new(
            "stem",
            "stem must be at most 2000 characters",
        ));
    }
    if normalized.options.len() < 2 {
        issues.push(ValidationIssue::new(
            "options",
            "a question needs at least two options",
        ));
    } else if normalized.options.len() > 6 {
        issues.push(ValidationIssue::new(
            "options",
            "a question supports at most six options",
        ));
    }
    for (idx, opt) in normalized.options.iter().enumerate() {
        if !is_option_id(&opt.id) {
            issues.push(ValidationIssue::new(
                format!("options.{idx}.id"),
                "option ids must look like \"a\" or \"a1\"",
            ));
        }
        if opt.text.is_empty() {
            issues.push(ValidationIssue::new(
                format!("options.{idx}.text"),
                "option text is required",
            ));
        } else if opt.text.chars().count() > 500 {
            issues.push(ValidationIssue::new(
                format!("options.{idx}.text"),
                "option text must be at most 500 characters",
            ));
        }
    }
    if normalized.correct.is_empty() {
        issues.push(ValidationIssue::new(
            "correct",
            "mark at least one option as correct",
        ));
    }
    for (idx, id) in normalized.correct.iter().enumerate() {
        if !is_option_id(id) {
            issues.push(ValidationIssue::new(
                format!("correct.{idx}"),
                "option ids must look like \"a\" or \"a1\"",
            ));
        }
    }
    if normalized.explanation.chars().count() > 2000 {
        issues.push(ValidationIssue::new(
            "explanation",
            "explanation must be at most 2000 characters",
        ));
    }
    if !(1..=5).contains(&normalized.difficulty) {
        issues.push(ValidationIssue::new(
            "difficulty",
            "difficulty must be between 1 and 5",
        ));
    }
    if normalized.tags.len() > 10 {
        issues.push(ValidationIssue::new("tags", "at most ten tags"));
    }
    for (idx, tag) in normalized.tags.iter().enumerate() {
        if tag.is_empty() {
            issues.push(ValidationIssue::new(
                format!("tags.{idx}"),
                "tag must not be empty",
            ));
        }
    }

    let option_ids: HashSet<&str> = normalized.options.iter().map(|o| o.id.as_str()).collect();
    if option_ids.len() != normalized.options.len() {
        issues.push(ValidationIssue::new("options", "option ids must be unique"));
    }
    let unknown: Vec<&str> = normalized
        .correct
        .iter()
        .map(String::as_str)
        .filter(|id| !option_ids.contains(id))
        .collect();
    if !unknown.is_empty() {
        issues.push(ValidationIssue::new(
            "correct",
            format!(
                "correct refers to missing option(s): {}",
                unknown.join(", ")
            ),
        ));
    }
    match normalized.kind {
        QuestionType::Single if normalized.correct.len() != 1 => {
            issues.push(ValidationIssue::new(
                "correct",
                "a single-choice question needs exactly one correct option",
            ));
        }
        QuestionType::Multi if normalized.correct.len() < 2 => {
            issues.push(ValidationIssue::new(
                "correct",
                "a multi-choice question needs at least two correct options",
            ));
        }
        QuestionType::Ordered if normalized.correct.len() != normalized.options.len() => {
            issues.push(ValidationIssue::new(
                "correct",
                "an ordered question needs every option in order",
            ));
        }
        _ => {}
    }
    let unique_correct: HashSet<&str> = normalized.correct.iter().map(String::as_str).collect();
    if unique_correct.len() != normalized.correct.len() {
        issues.push(ValidationIssue::new(
            "correct",
            "correct options must be unique",
        ));
    }

    if issues.is_empty() {
        Ok(normalized)
    } else {
        Err(issues)
    }
}

impl Backup {
    pub fn counts(&self) -> BackupCounts {
        BackupCounts {
            settings: self.settings.len(),
            imports: self.imports.len(),
            cards: self.cards.len(),
            questions: self.questions.len(),
            srs_cards: self.srs_cards.len(),
            review_log: self.review_log.len(),
            attempts: self.attempts.len(),
            attempt_items: self.attempt_items.len(),
            subnet_sessions: self.subnet_sessions.len(),
            show_sessions: self.show_sessions.len(),
            lab_sessions: self.lab_sessions.len(),
        }
    }

    pub fn validate(&self) -> Result<(), Vec<ValidationIssue>> {
        let mut issues = Vec::new();

        if self.kind != BACKUP_KIND {
            issues.push(ValidationIssue::new(
                "kind",
                format!("expected \"{BACKUP_KIND}\", got \"{}\"", self.kind),
            ));
        }
        if self.version != BACKUP_VERSION {
            issues.push(ValidationIssue::new(
                "version",
                format!("expected {BACKUP_VERSION}, got {}", self.version),
            ));
        }
        check_len(
            &self.exported_at,
            1,
            40,
            "exportedAt".to_string(),
            &mut issues,
        );
        if let Some(hash) = &self.content_hash {
            check_len(hash, 0, 120, "contentHash".to_string(), &mut issues);
        }

        if self.imports.len() > BACKUP_MAX_ROWS.imports {
            issues.push(ValidationIssue::new(
                "imports",
                format!("exceeds maximum row limit of {}", BACKUP_MAX_ROWS.imports),
            ));
        }
        if self.cards.len() > BACKUP_MAX_ROWS.cards {
            issues.push(ValidationIssue::new(
                "cards",
                format!("exceeds maximum row limit of {}", BACKUP_MAX_ROWS.cards),
            ));
        }
        if self.questions.len() > BACKUP_MAX_ROWS.questions {
            issues.push(ValidationIssue::new(
                "questions",
                format!("exceeds maximum row limit of {}", BACKUP_MAX_ROWS.questions),
            ));
        }
        if self.srs_cards.len() > BACKUP_MAX_ROWS.cards {
            issues.push(ValidationIssue::new(
                "srsCards",
                format!("exceeds maximum row limit of {}", BACKUP_MAX_ROWS.cards),
            ));
        }
        if self.review_log.len() > BACKUP_MAX_ROWS.review_log {
            issues.push(ValidationIssue::new(
                "reviewLog",
                format!(
                    "exceeds maximum row limit of {}",
                    BACKUP_MAX_ROWS.review_log
                ),
            ));
        }
        if self.attempts.len() > BACKUP_MAX_ROWS.attempts {
            issues.push(ValidationIssue::new(
                "attempts",
                format!("exceeds maximum row limit of {}", BACKUP_MAX_ROWS.attempts),
            ));
        }
        if self.attempt_items.len() > BACKUP_MAX_ROWS.attempt_items {
            issues.push(ValidationIssue::new(
                "attemptItems",
                format!(
                    "exceeds maximum row limit of {}",
                    BACKUP_MAX_ROWS.attempt_items
                ),
            ));
        }
        if self.subnet_sessions.len() > BACKUP_MAX_ROWS.subnet_sessions {
            issues.push(ValidationIssue::new(
                "subnetSessions",
                format!(
                    "exceeds maximum row limit of {}",
                    BACKUP_MAX_ROWS.subnet_sessions
                ),
            ));
        }
        if self.show_sessions.len() > BACKUP_MAX_ROWS.show_sessions {
            issues.push(ValidationIssue::new(
                "showSessions",
                format!(
                    "exceeds maximum row limit of {}",
                    BACKUP_MAX_ROWS.show_sessions
                ),
            ));
        }
        if self.lab_sessions.len() > BACKUP_MAX_ROWS.lab_sessions {
            issues.push(ValidationIssue::new(
                "labSessions",
                format!(
                    "exceeds maximum row limit of {}",
                    BACKUP_MAX_ROWS.lab_sessions
                ),
            ));
        }

        for (idx, imp) in self.imports.iter().enumerate() {
            let p = format!("imports.{idx}");
            check_len(&imp.id, 1, 160, format!("{p}.id"), &mut issues);
            check_len(&imp.name, 1, 200, format!("{p}.name"), &mut issues);
            check_len(&imp.format, 1, 20, format!("{p}.format"), &mut issues);
            check_len(
                &imp.imported_at,
                1,
                40,
                format!("{p}.importedAt"),
                &mut issues,
            );
        }

        for (idx, card) in self.cards.iter().enumerate() {
            let p = format!("cards.{idx}");
            check_len(&card.id, 1, 160, format!("{p}.id"), &mut issues);
            check_topic_slug(&card.topic_id, format!("{p}.topicId"), &mut issues);
            check_len(&card.front, 1, 2000, format!("{p}.front"), &mut issues);
            check_len(&card.back, 1, 2000, format!("{p}.back"), &mut issues);
            if let Some(hint) = &card.hint {
                check_len(hint, 0, 500, format!("{p}.hint"), &mut issues);
            }
        }

        for (idx, q) in self.questions.iter().enumerate() {
            let p = format!("questions.{idx}");
            check_len(&q.id, 1, 160, format!("{p}.id"), &mut issues);
            check_topic_slug(&q.topic_id, format!("{p}.topicId"), &mut issues);
            check_len(&q.stem, 1, 2000, format!("{p}.stem"), &mut issues);
            if !(2..=6).contains(&q.options.len()) {
                issues.push(ValidationIssue::new(
                    format!("{p}.options"),
                    "options must have between 2 and 6 items",
                ));
            }
            for (o_idx, opt) in q.options.iter().enumerate() {
                if !is_option_id(&opt.id) {
                    issues.push(ValidationIssue::new(
                        format!("{p}.options.{o_idx}.id"),
                        "invalid option id",
                    ));
                }
                check_len(
                    &opt.text,
                    1,
                    500,
                    format!("{p}.options.{o_idx}.text"),
                    &mut issues,
                );
            }
            if q.correct.is_empty() {
                issues.push(ValidationIssue::new(
                    format!("{p}.correct"),
                    "correct must have at least 1 option id",
                ));
            }
            for (c_idx, id) in q.correct.iter().enumerate() {
                if !is_option_id(id) {
                    issues.push(ValidationIssue::new(
                        format!("{p}.correct.{c_idx}"),
                        "invalid option id",
                    ));
                }
            }
            check_len(
                &q.explanation,
                0,
                2000,
                format!("{p}.explanation"),
                &mut issues,
            );
            if !(1..=5).contains(&q.difficulty) {
                issues.push(ValidationIssue::new(
                    format!("{p}.difficulty"),
                    "difficulty must be between 1 and 5",
                ));
            }
            if q.tags.len() > 20 {
                issues.push(ValidationIssue::new(
                    format!("{p}.tags"),
                    "at most 20 tags allowed",
                ));
            }
            for (t_idx, tag) in q.tags.iter().enumerate() {
                if tag.is_empty() {
                    issues.push(ValidationIssue::new(
                        format!("{p}.tags.{t_idx}"),
                        "tag must not be empty",
                    ));
                }
            }
        }

        for (idx, srs) in self.srs_cards.iter().enumerate() {
            let p = format!("srsCards.{idx}");
            check_len(&srs.card_id, 1, 160, format!("{p}.cardId"), &mut issues);
            check_len(
                &srs.fsrs_state,
                1,
                8000,
                format!("{p}.fsrsState"),
                &mut issues,
            );
            let valid_fsrs = PersistedFsrsCard::parse_and_validate(&srs.fsrs_state)
                .map(|card| card.validate())
                .unwrap_or(false);
            if !valid_fsrs {
                issues.push(ValidationIssue::new(
                    format!("{p}.fsrsState"),
                    "fsrsState must be valid persisted FSRS card JSON",
                ));
            }
            check_len(&srs.due, 1, 40, format!("{p}.due"), &mut issues);
            if !srs.stability.is_finite() {
                issues.push(ValidationIssue::new(
                    format!("{p}.stability"),
                    "stability must be finite",
                ));
            }
            if !srs.difficulty.is_finite() {
                issues.push(ValidationIssue::new(
                    format!("{p}.difficulty"),
                    "difficulty must be finite",
                ));
            }
            check_len(&srs.source, 1, 40, format!("{p}.source"), &mut issues);
        }

        for (idx, log) in self.review_log.iter().enumerate() {
            let p = format!("reviewLog.{idx}");
            check_len(&log.id, 1, 160, format!("{p}.id"), &mut issues);
            check_len(&log.card_id, 1, 160, format!("{p}.cardId"), &mut issues);
            check_len(&log.ts, 1, 40, format!("{p}.ts"), &mut issues);
            if log.grade > 4 {
                issues.push(ValidationIssue::new(
                    format!("{p}.grade"),
                    "grade must be between 0 and 4",
                ));
            }
            check_len(&log.mode, 1, 40, format!("{p}.mode"), &mut issues);
            if log.state > 6 {
                issues.push(ValidationIssue::new(
                    format!("{p}.state"),
                    "state must be between 0 and 6",
                ));
            }
            if !log.scheduled_days.is_finite()
                || !log.stability.is_finite()
                || !log.difficulty.is_finite()
            {
                issues.push(ValidationIssue::new(
                    p,
                    "review log numeric metrics must be finite",
                ));
            }
        }

        for (idx, att) in self.attempts.iter().enumerate() {
            let p = format!("attempts.{idx}");
            check_len(&att.id, 1, 160, format!("{p}.id"), &mut issues);
            check_len(&att.seed, 1, 120, format!("{p}.seed"), &mut issues);
            check_len(
                &att.started_at,
                1,
                40,
                format!("{p}.startedAt"),
                &mut issues,
            );
            if let Some(finished_at) = &att.finished_at {
                check_len(finished_at, 0, 40, format!("{p}.finishedAt"), &mut issues);
            }
            if let Some(raw_score) = att.raw_score {
                if !raw_score.is_finite() {
                    issues.push(ValidationIssue::new(
                        format!("{p}.rawScore"),
                        "rawScore must be finite",
                    ));
                }
            }
            if let Some(breakdown) = &att.breakdown {
                for (b_idx, entry) in breakdown.iter().enumerate() {
                    check_len(
                        &entry.domain_id,
                        1,
                        8,
                        format!("{p}.breakdown.{b_idx}.domainId"),
                        &mut issues,
                    );
                    if !entry.accuracy.is_finite() {
                        issues.push(ValidationIssue::new(
                            format!("{p}.breakdown.{b_idx}.accuracy"),
                            "accuracy must be finite",
                        ));
                    }
                }
            }
        }

        for (idx, item) in self.attempt_items.iter().enumerate() {
            let p = format!("attemptItems.{idx}");
            check_len(&item.id, 1, 200, format!("{p}.id"), &mut issues);
            check_len(
                &item.attempt_id,
                1,
                160,
                format!("{p}.attemptId"),
                &mut issues,
            );
            check_len(
                &item.question_id,
                1,
                200,
                format!("{p}.questionId"),
                &mut issues,
            );
            check_len(&item.stem, 0, 4000, format!("{p}.stem"), &mut issues);
            if !(2..=6).contains(&item.options.len()) {
                issues.push(ValidationIssue::new(
                    format!("{p}.options"),
                    "options must have between 2 and 6 items",
                ));
            }
            for (o_idx, opt) in item.options.iter().enumerate() {
                if !is_option_id(&opt.id) {
                    issues.push(ValidationIssue::new(
                        format!("{p}.options.{o_idx}.id"),
                        "invalid option id",
                    ));
                }
                check_len(
                    &opt.text,
                    0,
                    500,
                    format!("{p}.options.{o_idx}.text"),
                    &mut issues,
                );
            }
            if item.correct.is_empty() {
                issues.push(ValidationIssue::new(
                    format!("{p}.correct"),
                    "correct must have at least 1 option id",
                ));
            }
            for (c_idx, id) in item.correct.iter().enumerate() {
                if !is_option_id(id) {
                    issues.push(ValidationIssue::new(
                        format!("{p}.correct.{c_idx}"),
                        "invalid option id",
                    ));
                }
            }
            check_len(
                &item.explanation,
                0,
                2000,
                format!("{p}.explanation"),
                &mut issues,
            );
            if !(1..=5).contains(&item.difficulty) {
                issues.push(ValidationIssue::new(
                    format!("{p}.difficulty"),
                    "difficulty must be between 1 and 5",
                ));
            }
            check_len(&item.domain_id, 1, 8, format!("{p}.domainId"), &mut issues);
            check_len(&item.topic_id, 1, 120, format!("{p}.topicId"), &mut issues);
            if item.tags.len() > 20 {
                issues.push(ValidationIssue::new(
                    format!("{p}.tags"),
                    "at most 20 tags allowed",
                ));
            }
            for (t_idx, tag) in item.tags.iter().enumerate() {
                if tag.is_empty() {
                    issues.push(ValidationIssue::new(
                        format!("{p}.tags.{t_idx}"),
                        "tag must not be empty",
                    ));
                }
            }
            if let Some(chosen) = &item.chosen {
                for (ch_idx, id) in chosen.iter().enumerate() {
                    if !is_option_id(id) {
                        issues.push(ValidationIssue::new(
                            format!("{p}.chosen.{ch_idx}"),
                            "invalid option id",
                        ));
                    }
                }
            }
        }

        for (idx, sess) in self.subnet_sessions.iter().enumerate() {
            let p = format!("subnetSessions.{idx}");
            check_len(&sess.id, 1, 160, format!("{p}.id"), &mut issues);
            check_len(&sess.ts, 1, 40, format!("{p}.ts"), &mut issues);
            check_len(&sess.kind, 1, 40, format!("{p}.type"), &mut issues);
            if !(1..=5).contains(&sess.difficulty) {
                issues.push(ValidationIssue::new(
                    format!("{p}.difficulty"),
                    "difficulty must be between 1 and 5",
                ));
            }
            check_len(&sess.seed, 1, 120, format!("{p}.seed"), &mut issues);
            if sess.score > 1 {
                issues.push(ValidationIssue::new(
                    format!("{p}.score"),
                    "score must be 0 or 1",
                ));
            }
        }

        for (idx, sess) in self.show_sessions.iter().enumerate() {
            let p = format!("showSessions.{idx}");
            check_len(&sess.id, 1, 160, format!("{p}.id"), &mut issues);
            check_len(&sess.ts, 1, 40, format!("{p}.ts"), &mut issues);
            check_len(&sess.kind, 1, 40, format!("{p}.type"), &mut issues);
            if !(1..=5).contains(&sess.difficulty) {
                issues.push(ValidationIssue::new(
                    format!("{p}.difficulty"),
                    "difficulty must be between 1 and 5",
                ));
            }
            check_len(&sess.seed, 1, 128, format!("{p}.seed"), &mut issues);
            if sess.score > 1 {
                issues.push(ValidationIssue::new(
                    format!("{p}.score"),
                    "score must be 0 or 1",
                ));
            }
        }

        for (idx, sess) in self.lab_sessions.iter().enumerate() {
            let p = format!("labSessions.{idx}");
            check_len(&sess.id, 1, 160, format!("{p}.id"), &mut issues);
            check_len(&sess.lab_id, 1, 120, format!("{p}.labId"), &mut issues);
            check_len(
                &sess.started_at,
                1,
                40,
                format!("{p}.startedAt"),
                &mut issues,
            );
            check_len(
                &sess.updated_at,
                1,
                40,
                format!("{p}.updatedAt"),
                &mut issues,
            );
        }

        if issues.is_empty() {
            Ok(())
        } else {
            Err(issues)
        }
    }
}

pub fn parse_backup(json: &str) -> Result<Backup, BackupError> {
    let backup: Backup = serde_json::from_str(json)?;
    backup.validate().map_err(BackupError::Validation)?;
    Ok(backup)
}
