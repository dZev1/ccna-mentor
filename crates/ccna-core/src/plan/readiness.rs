use super::types::{Readiness, ReadinessInput};

fn clamp01(value: f64) -> f64 {
    value.clamp(0.0, 1.0)
}

fn normalize_mock(scores: &[f64]) -> f64 {
    if scores.is_empty() {
        return 0.5;
    }
    let avg = scores.iter().copied().sum::<f64>() / (scores.len() as f64);
    clamp01((avg - 300.0) / 700.0)
}

/// Estimated probability of passing, combining:
/// - accuracy weighted by domain weight
/// - coverage of the syllabus (0..1) as a confidence multiplier
/// - recency decay
/// - recent mock exam scores
pub fn compute_readiness(input: &ReadinessInput) -> Readiness {
    let weight_sum: f64 = input.domains.iter().map(|d| d.weight).sum();
    if weight_sum <= 0.0 {
        return Readiness {
            score: 0.0,
            weighted_accuracy: 0.0,
            coverage: 0.0,
            recency_factor: 0.0,
            mock_factor: 0.5,
        };
    }

    let weighted_accuracy = input
        .domains
        .iter()
        .map(|d| d.weight * d.accuracy.unwrap_or(0.5))
        .sum::<f64>()
        / weight_sum;
    let coverage = clamp01(input.coverage);
    let coverage_factor = 0.4 + 0.6 * coverage;
    let recency_factor = (-input.days_since_study.max(0.0) / 60.0).exp();
    let mock_factor = normalize_mock(&input.recent_mock_scores);

    let score = clamp01(weighted_accuracy * coverage_factor * recency_factor + 0.3 * mock_factor);

    Readiness {
        score,
        weighted_accuracy,
        coverage,
        recency_factor,
        mock_factor,
    }
}
