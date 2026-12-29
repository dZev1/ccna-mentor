use std::cmp::Ordering;
use std::collections::{BTreeMap, HashMap, HashSet};

use crate::civil_time::js_round;
use crate::content::schema::QuestionType;
use crate::rng::{create_rng, Rng};

use super::types::{AttemptItem, AttemptKind, AttemptSession, ExamConfig, PoolQuestion};

#[derive(Debug, Clone)]
pub struct BuildAttemptOptions<'a> {
    pub pool: &'a [PoolQuestion],
    pub config: ExamConfig,
    pub seed: String,
    pub id: String,
    pub started_at: i64,
}

fn attempt_kind_str(kind: AttemptKind) -> &'static str {
    match kind {
        AttemptKind::Practice => "practice",
        AttemptKind::Exam => "exam",
    }
}

fn question_type_str(kind: QuestionType) -> &'static str {
    match kind {
        QuestionType::Single => "single",
        QuestionType::Multi => "multi",
        QuestionType::Ordered => "ordered",
    }
}

fn largest_remainder(target: usize, weights: &[f64]) -> Vec<usize> {
    let mut result = vec![0usize; weights.len()];
    let total: f64 = weights.iter().copied().sum();
    if total == 0.0 || weights.is_empty() {
        return result;
    }

    let mut remainders: Vec<(f64, usize)> = weights
        .iter()
        .enumerate()
        .map(|(i, &w)| {
            let exact = (target as f64 * w) / total;
            (exact - exact.floor(), i)
        })
        .collect();
    remainders.sort_by(|a, b| {
        b.0.partial_cmp(&a.0)
            .unwrap_or(Ordering::Equal)
            .then_with(|| a.1.cmp(&b.1))
    });

    let mut assigned = 0usize;
    for (i, &w) in weights.iter().enumerate() {
        let exact = (target as f64 * w) / total;
        let floor = exact.floor() as usize;
        result[i] = floor;
        assigned += floor;
    }

    let mut i = 0usize;
    while assigned < target {
        let entry = remainders[i % remainders.len()];
        result[entry.1] += 1;
        assigned += 1;
        i += 1;
    }

    result
}

fn ramp_difficulty(position: usize, count: usize) -> u8 {
    if count <= 1 {
        return 3;
    }
    1 + js_round((4 * position) as f64 / (count - 1) as f64) as u8
}

fn bucket_by_domain_and_type(
    pool: &[PoolQuestion],
) -> BTreeMap<String, HashMap<QuestionType, Vec<PoolQuestion>>> {
    let mut by_domain: BTreeMap<String, HashMap<QuestionType, Vec<PoolQuestion>>> = BTreeMap::new();
    for question in pool {
        by_domain
            .entry(question.domain_id.clone())
            .or_default()
            .entry(question.kind)
            .or_default()
            .push(question.clone());
    }
    by_domain
}

fn pick_for_slot<'a>(
    rng: &mut Rng,
    type_pool: &'a [PoolQuestion],
    used: &HashSet<String>,
    used_stems: &HashSet<String>,
    preferred_difficulty: u8,
) -> Option<&'a PoolQuestion> {
    let free: Vec<&PoolQuestion> = type_pool.iter().filter(|q| !used.contains(&q.id)).collect();
    if free.is_empty() {
        return None;
    }
    let unseen: Vec<&PoolQuestion> = free
        .iter()
        .copied()
        .filter(|q| !used_stems.contains(&q.stem))
        .collect();
    let candidates = if unseen.is_empty() { free } else { unseen };
    let matching: Vec<&PoolQuestion> = candidates
        .iter()
        .copied()
        .filter(|q| q.difficulty == preferred_difficulty)
        .collect();
    if !matching.is_empty() {
        rng.pick(&matching).ok().copied()
    } else {
        rng.pick(&candidates).ok().copied()
    }
}

pub fn build_attempt(options: BuildAttemptOptions<'_>) -> AttemptSession {
    let BuildAttemptOptions {
        pool,
        config,
        seed,
        id,
        started_at,
    } = options;

    let mut rng = create_rng(&format!(
        "{seed}:{}:{}",
        attempt_kind_str(config.kind),
        config.count
    ));
    let mut by_domain = bucket_by_domain_and_type(pool);
    let mut used = HashSet::<String>::new();
    let mut used_stems = HashSet::<String>::new();
    let mut items = Vec::<AttemptItem>::new();

    let domain_ids: Vec<String> = by_domain.keys().cloned().collect();
    let domain_weights: Vec<f64> = domain_ids
        .iter()
        .map(|d| config.weight_by_domain.get(d).copied().unwrap_or(0.0))
        .collect();
    let domain_quota = largest_remainder(config.count, &domain_weights);

    let mut queues: Vec<Vec<PoolQuestion>> = Vec::new();
    let mut capacities: Vec<usize> = Vec::new();

    for (d, domain_id) in domain_ids.iter().enumerate() {
        let Some(by_type) = by_domain.remove(domain_id) else {
            continue;
        };
        let quota = domain_quota[d];
        if quota == 0 {
            continue;
        }

        // Match JavaScript lexicographical sort of QuestionType strings: "multi", "ordered", "single"
        let mut type_ids: Vec<QuestionType> = by_type.keys().copied().collect();
        type_ids.sort_by_key(|&t| question_type_str(t));

        let type_sizes: Vec<f64> = type_ids
            .iter()
            .map(|t| by_type.get(t).map_or(0, Vec::len) as f64)
            .collect();
        let type_quota = largest_remainder(quota, &type_sizes);
        let slot_cap = type_quota.iter().copied().max().unwrap_or(1).max(1);

        for (t, &q_type) in type_ids.iter().enumerate() {
            let Some(type_pool) = by_type.get(&q_type) else {
                continue;
            };
            if type_pool.is_empty() {
                continue;
            }
            let target = type_quota[t].min(type_pool.len());
            let mut queue = Vec::with_capacity(target);

            for k in 0..target {
                let Some(question) = pick_for_slot(
                    &mut rng,
                    type_pool,
                    &used,
                    &used_stems,
                    ramp_difficulty(k, slot_cap),
                ) else {
                    break;
                };
                used.insert(question.id.clone());
                used_stems.insert(question.stem.clone());
                queue.push(question.clone());
            }

            if !queue.is_empty() {
                capacities.push(queue.len());
                queues.push(queue);
            }
        }
    }

    let mut heads = vec![0usize; queues.len()];
    let mut remaining: usize = capacities.iter().sum();
    while remaining > 0 {
        for (s, queue) in queues.iter().enumerate() {
            if remaining == 0 {
                break;
            }
            let head = heads[s];
            heads[s] = head + 1;
            if let Some(question) = queue.get(head) {
                remaining -= 1;
                items.push(AttemptItem {
                    index: items.len(),
                    question: question.clone(),
                    chosen: None,
                    correct: None,
                    time_ms: None,
                    flagged: false,
                });
            }
        }
    }

    AttemptSession {
        id,
        config,
        seed,
        items,
        started_at,
    }
}
