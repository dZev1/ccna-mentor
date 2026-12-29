use std::collections::{BTreeMap, HashSet};

use crate::civil_time::js_round;
use crate::content::schema::QuestionType;

use super::types::{AttemptItem, AttemptResult, DomainBreakdown};

#[derive(Debug, Clone)]
pub struct ScoreOptions {
    pub weight_by_domain: BTreeMap<String, f64>,
    pub cutoff: u32,
}

pub fn is_answer_correct(item: &AttemptItem) -> bool {
    let Some(chosen) = &item.chosen else {
        return false;
    };
    if chosen.len() != item.question.correct.len() {
        return false;
    }
    if item.question.kind == QuestionType::Ordered {
        return chosen
            .iter()
            .zip(&item.question.correct)
            .all(|(a, b)| a == b);
    }
    let correct: HashSet<&str> = item.question.correct.iter().map(String::as_str).collect();
    let chosen_set: HashSet<&str> = chosen.iter().map(String::as_str).collect();
    if chosen_set.len() != correct.len() {
        return false;
    }
    chosen.iter().all(|id| correct.contains(id.as_str()))
}

pub fn mark_answer(item: &mut AttemptItem, chosen: Vec<String>, time_ms: u64) -> bool {
    item.chosen = Some(chosen);
    let ok = is_answer_correct(item);
    item.correct = Some(ok);
    item.time_ms = Some(time_ms);
    ok
}

pub fn score_attempt(items: &[AttemptItem], options: &ScoreOptions) -> AttemptResult {
    let count = items.len();
    let correct = items
        .iter()
        .filter(|item| item.correct == Some(true))
        .count();

    let mut total_by_domain: BTreeMap<String, usize> = BTreeMap::new();
    let mut correct_by_domain: BTreeMap<String, usize> = BTreeMap::new();
    for item in items {
        *total_by_domain
            .entry(item.question.domain_id.clone())
            .or_insert(0) += 1;
        if item.correct == Some(true) {
            *correct_by_domain
                .entry(item.question.domain_id.clone())
                .or_insert(0) += 1;
        }
    }

    let breakdown: Vec<DomainBreakdown> = total_by_domain
        .into_iter()
        .map(|(domain_id, total)| {
            let domain_correct = correct_by_domain.get(&domain_id).copied().unwrap_or(0);
            DomainBreakdown {
                domain_id,
                total,
                correct: domain_correct,
                accuracy: if total == 0 {
                    0.0
                } else {
                    domain_correct as f64 / total as f64
                },
            }
        })
        .collect();

    let mut weighted_sum = 0.0;
    let mut present_weight = 0.0;
    for entry in &breakdown {
        let weight = options
            .weight_by_domain
            .get(&entry.domain_id)
            .copied()
            .unwrap_or(0.0);
        weighted_sum += weight * entry.accuracy;
        present_weight += weight;
    }
    let raw_score = if count == 0 || present_weight == 0.0 {
        0.0
    } else {
        weighted_sum / present_weight
    };
    let scaled_score = js_round(300.0 + 700.0 * raw_score) as u32;
    let passed = scaled_score >= options.cutoff;

    AttemptResult {
        count,
        correct,
        with_domain: breakdown,
        raw_score,
        scaled_score,
        passed,
        cutoff: options.cutoff,
    }
}
