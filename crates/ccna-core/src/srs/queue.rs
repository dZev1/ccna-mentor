use std::cmp::Ordering;

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReviewCard {
    pub card_id: String,
    pub topic_id: String,
    pub front: String,
    pub back: String,
    pub hint: Option<String>,
    /// Epoch milliseconds UTC.
    pub due: i64,
    pub stability: f64,
    pub difficulty: f64,
    pub reps: u64,
    pub lapses: u64,
    pub is_new: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct QueueOptions {
    pub limit: usize,
    /// Epoch milliseconds UTC.
    pub now_ms: i64,
}

fn by_priority(a: &ReviewCard, b: &ReviewCard) -> Ordering {
    a.due
        .cmp(&b.due)
        .then_with(|| b.lapses.cmp(&a.lapses))
        .then_with(|| a.card_id.cmp(&b.card_id))
}

pub fn review_queue(cards: &[ReviewCard], options: QueueOptions) -> Vec<ReviewCard> {
    let mut due: Vec<ReviewCard> = cards
        .iter()
        .filter(|card| card.due <= options.now_ms)
        .cloned()
        .collect();
    due.sort_by(by_priority);
    if due.len() >= options.limit {
        due.truncate(options.limit);
        return due;
    }

    let remaining = options.limit - due.len();
    let mut upcoming: Vec<ReviewCard> = cards
        .iter()
        .filter(|card| card.due > options.now_ms)
        .cloned()
        .collect();
    upcoming.sort_by(by_priority);
    upcoming.truncate(remaining);

    due.extend(upcoming);
    due
}
