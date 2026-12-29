use std::collections::BTreeSet;

use serde::{Deserialize, Serialize};
use thiserror::Error;

use crate::civil_time::utc_day_from_ms;

use super::fsrs::{FsrsCard, Rating, State};

#[derive(Debug, Clone, PartialEq, Eq, Error)]
#[error("{0}")]
pub struct SrsPersistError(pub String);

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReviewEntry {
    pub card_id: String,
    /// Epoch milliseconds UTC.
    pub ts: i64,
    pub rating: Rating,
    pub state: State,
    pub scheduled_days: i64,
    pub duration_ms: u64,
    pub mode: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RetentionStats {
    pub total_reviews: usize,
    pub due_reviews: usize,
    pub remembered: usize,
    pub retention: f64,
    pub streak_days: usize,
}

fn is_due_review(entry: &ReviewEntry) -> bool {
    entry.state == State::Review || entry.scheduled_days > 0
}

pub fn retention_from_log(entries: &[ReviewEntry]) -> f64 {
    let due_count = entries.iter().filter(|e| is_due_review(e)).count();
    if due_count == 0 {
        return 0.0;
    }
    let remembered = entries
        .iter()
        .filter(|e| is_due_review(e) && e.rating != Rating::Again)
        .count();
    remembered as f64 / due_count as f64
}

pub fn retention_stats(entries: &[ReviewEntry]) -> RetentionStats {
    let due_reviews = entries.iter().filter(|e| is_due_review(e)).count();
    let remembered = entries
        .iter()
        .filter(|e| is_due_review(e) && e.rating != Rating::Again)
        .count();
    let retention = if due_reviews == 0 {
        0.0
    } else {
        remembered as f64 / due_reviews as f64
    };

    let days: Vec<i64> = entries
        .iter()
        .map(|entry| utc_day_from_ms(entry.ts))
        .collect::<BTreeSet<_>>()
        .into_iter()
        .collect();

    let streak_days = if days.is_empty() {
        0
    } else {
        let mut best = 1usize;
        let mut current = 1usize;
        for window in days.windows(2) {
            if window[1] - window[0] == 1 {
                current += 1;
            } else {
                current = 1;
            }
            best = best.max(current);
        }
        best
    };

    RetentionStats {
        total_reviews: entries.len(),
        due_reviews,
        remembered,
        retention,
        streak_days,
    }
}

#[derive(Debug, Serialize)]
struct PersistedCardOut {
    due: i64,
    stability: f64,
    difficulty: f64,
    elapsed_days: i64,
    scheduled_days: i64,
    learning_steps: usize,
    reps: u64,
    lapses: u64,
    state: u8,
    last_review: Option<i64>,
}

#[derive(Debug, Deserialize)]
struct PersistedCardWire {
    due: f64,
    stability: f64,
    difficulty: f64,
    elapsed_days: f64,
    scheduled_days: f64,
    learning_steps: f64,
    reps: f64,
    lapses: f64,
    state: u8,
    #[serde(default)]
    last_review: Option<f64>,
}

pub fn persistable_card(card: &FsrsCard) -> String {
    let out = PersistedCardOut {
        due: card.due,
        stability: card.stability,
        difficulty: card.difficulty,
        elapsed_days: card.elapsed_days,
        scheduled_days: card.scheduled_days,
        learning_steps: card.learning_steps,
        reps: card.reps,
        lapses: card.lapses,
        state: u8::from(card.state),
        last_review: card.last_review,
    };
    serde_json::to_string(&out).expect("serializing PersistedCardOut is infallible")
}

pub fn restore_card(json: &str) -> Result<FsrsCard, SrsPersistError> {
    let wire: PersistedCardWire =
        serde_json::from_str(json).map_err(|e| SrsPersistError(e.to_string()))?;

    let all_finite = wire.due.is_finite()
        && wire.stability.is_finite()
        && wire.difficulty.is_finite()
        && wire.elapsed_days.is_finite()
        && wire.scheduled_days.is_finite()
        && wire.learning_steps.is_finite()
        && wire.reps.is_finite()
        && wire.lapses.is_finite()
        && wire.last_review.is_none_or(f64::is_finite);

    if !all_finite {
        return Err(SrsPersistError(
            "persisted FSRS card contains non-finite numbers".to_string(),
        ));
    }

    let state = State::try_from(wire.state).map_err(|e| SrsPersistError(e.to_string()))?;

    Ok(FsrsCard {
        due: wire.due as i64,
        stability: wire.stability,
        difficulty: wire.difficulty,
        elapsed_days: wire.elapsed_days as i64,
        scheduled_days: wire.scheduled_days as i64,
        learning_steps: wire.learning_steps.max(0.0) as usize,
        reps: wire.reps.max(0.0) as u64,
        lapses: wire.lapses.max(0.0) as u64,
        state,
        last_review: wire.last_review.map(|v| v as i64),
    })
}
