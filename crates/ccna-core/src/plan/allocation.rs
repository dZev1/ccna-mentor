use std::cmp::Ordering;

use serde::{Deserialize, Serialize};

use super::types::{AllocationOptions, DomainInput};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DomainAllocation {
    pub domain_id: String,
    pub minutes: u32,
}

fn clamp(value: f64, min: f64, max: f64) -> f64 {
    value.max(min).min(max)
}

fn equal_split(inputs: &[DomainInput], total: u32) -> Vec<DomainAllocation> {
    let n = inputs.len() as u32;
    let base = total / n;
    let remainder = (total - base * n) as usize;
    inputs
        .iter()
        .enumerate()
        .map(|(i, d)| DomainAllocation {
            domain_id: d.id.clone(),
            minutes: if i < remainder { base + 1 } else { base },
        })
        .collect()
}

/// Distributes `total` minutes across domains so that:
/// - the sum is exactly `total`
/// - every domain gets at least `floor_min` (> 0 when `total >= n`)
/// - no domain exceeds `ceil_max`
/// - weaker domains (lower accuracy) receive more time than equal-weight peers
pub fn allocate_domain_minutes(
    inputs: &[DomainInput],
    total: u32,
    options: AllocationOptions,
) -> Vec<DomainAllocation> {
    let n = inputs.len();
    if n == 0 {
        return Vec::new();
    }
    if total == 0 {
        return inputs
            .iter()
            .map(|d| DomainAllocation {
                domain_id: d.id.clone(),
                minutes: 0,
            })
            .collect();
    }
    if (total as usize) < n {
        return equal_split(inputs, total);
    }

    let floor_fraction = options.floor_fraction.unwrap_or(0.05);
    let ceil_fraction = options.ceil_fraction.unwrap_or(0.4);
    let strength = options.weakness_strength.unwrap_or(0.5);

    let total_f = f64::from(total);
    let n_f = n as f64;

    let mut floor_min = (total_f * floor_fraction).floor().max(1.0) as i64;
    let mut ceil_max = ((total_f * ceil_fraction).ceil() as i64).max(floor_min + 1);
    if floor_min * (n as i64) > i64::from(total) {
        floor_min = ((total_f / n_f).floor() as i64).max(1);
    }
    let min_feasible_ceil = (total_f / n_f).ceil() as i64;
    let hard_ceiling = i64::from(total) - ((n as i64) - 1) * floor_min;
    if n_f * ceil_fraction <= 1.0 {
        ceil_max = hard_ceiling;
    } else {
        if ceil_max < min_feasible_ceil {
            ceil_max = min_feasible_ceil;
        }
        if n >= 2 && ceil_max > hard_ceiling {
            ceil_max = hard_ceiling;
        }
    }
    if ceil_max < floor_min {
        ceil_max = floor_min;
    }

    let weight_sum: f64 = inputs.iter().map(|d| d.weight).sum();
    if weight_sum <= 0.0 {
        return equal_split(inputs, total);
    }

    let raw: Vec<f64> = inputs
        .iter()
        .map(|d| {
            let base = d.weight / weight_sum;
            let deficit = 1.0 - d.accuracy.unwrap_or(0.5);
            base * (1.0 + strength * deficit)
        })
        .collect();

    let min_positive_raw = raw
        .iter()
        .copied()
        .filter(|&r| r > 0.0)
        .fold(f64::INFINITY, f64::min);
    let min_positive_raw = if min_positive_raw.is_finite() {
        min_positive_raw
    } else {
        1.0
    };

    let floor_f = floor_min as f64;
    let ceil_f = ceil_max as f64;

    let mut lo = 0.0_f64;
    let mut hi = (ceil_f / min_positive_raw) * 2.0;
    if !hi.is_finite() || hi <= 0.0 {
        hi = total_f;
    }

    let clamped_sum_at = |lambda: f64| -> f64 {
        raw.iter()
            .map(|&r| clamp(lambda * r, floor_f, ceil_f))
            .sum()
    };

    for _ in 0..64 {
        let mid = (lo + hi) / 2.0;
        if clamped_sum_at(mid) < total_f {
            lo = mid;
        } else {
            hi = mid;
        }
    }

    let lambda = (lo + hi) / 2.0;
    let ideal: Vec<f64> = raw
        .iter()
        .map(|&r| clamp(lambda * r, floor_f, ceil_f))
        .collect();

    let mut minutes: Vec<i64> = ideal.iter().map(|f| f.floor() as i64).collect();
    let mut shortfall: i64 = i64::from(total) - minutes.iter().sum::<i64>();

    while shortfall > 0 {
        let mut eligible: Vec<usize> = (0..n).filter(|&i| minutes[i] < ceil_max).collect();
        if eligible.is_empty() {
            break;
        }

        if shortfall >= eligible.len() as i64 {
            let min_room = eligible
                .iter()
                .map(|&idx| ceil_max - minutes[idx])
                .min()
                .unwrap_or(0);
            let add = (shortfall / eligible.len() as i64).min(min_room).max(1);
            for &idx in &eligible {
                minutes[idx] += add;
                shortfall -= add;
            }
        } else {
            eligible.sort_by(|&a, &b| {
                let frac_a = ideal[a] - minutes[a] as f64;
                let frac_b = ideal[b] - minutes[b] as f64;
                frac_b
                    .partial_cmp(&frac_a)
                    .unwrap_or(Ordering::Equal)
                    .then_with(|| a.cmp(&b))
            });
            for &idx in eligible.iter().take(shortfall as usize) {
                minutes[idx] += 1;
            }
            shortfall = 0;
        }
    }

    while shortfall < 0 {
        let mut eligible: Vec<usize> = (0..n).filter(|&i| minutes[i] > floor_min).collect();
        if eligible.is_empty() {
            break;
        }
        eligible.sort_by(|&a, &b| {
            let frac_a = ideal[a] - minutes[a] as f64;
            let frac_b = ideal[b] - minutes[b] as f64;
            frac_a
                .partial_cmp(&frac_b)
                .unwrap_or(Ordering::Equal)
                .then_with(|| a.cmp(&b))
        });
        let take = ((-shortfall) as usize).min(eligible.len());
        for &idx in eligible.iter().take(take) {
            minutes[idx] -= 1;
        }
        shortfall += take as i64;
    }

    inputs
        .iter()
        .enumerate()
        .map(|(i, d)| DomainAllocation {
            domain_id: d.id.clone(),
            minutes: minutes[i].max(0) as u32,
        })
        .collect()
}

pub fn sum_allocation_minutes(allocation: &[DomainAllocation]) -> u32 {
    allocation.iter().map(|a| a.minutes).sum()
}

pub fn min_allocation_minutes(allocation: &[DomainAllocation]) -> Option<u32> {
    allocation.iter().map(|a| a.minutes).min()
}
