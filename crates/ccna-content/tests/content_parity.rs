use std::collections::{BTreeMap, HashMap};
use std::path::PathBuf;
use std::time::Instant;

use ccna_content::{bundle, content_hash, find_generator, generators, validated_bundle};
use ccna_core::content::{hash_content, ContentBundle, QuestionType};
use ccna_core::exam::{
    build_attempt, mark_answer, score_attempt, AttemptKind, AttemptResult, BuildAttemptOptions,
    ExamConfig, PoolQuestion, ScoreOptions,
};
use ccna_core::quizgen::{GenerateContext, GeneratedQuestion};
use ccna_core::rng::create_rng;
use serde::Deserialize;

const EXPECTED_CONTENT_HASH: &str =
    "2021c1ac3a37b3028cbe57655b9da079752d0d28974fe0db7ea782fc672e052e";

fn golden_path(file: &str) -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../tools/parity/golden")
        .join(file)
}

fn load_golden_str(file: &str) -> String {
    let path = golden_path(file);
    std::fs::read_to_string(&path)
        .unwrap_or_else(|err| panic!("failed to read golden fixture {}: {err}", path.display()))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct DrillsGolden {
    generator_cases: Vec<GeneratorCaseGolden>,
    exam: ExamGolden,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct GeneratorCaseGolden {
    id: String,
    topic_id: String,
    domain_id: String,
    draws: Vec<GeneratorDrawGolden>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct GeneratorDrawGolden {
    difficulty: u8,
    question: GeneratedQuestion,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ExamGolden {
    pool_size: usize,
    item_ids: Vec<ExamItemIdGolden>,
    scored: AttemptResult,
}

#[derive(Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ExamItemIdGolden {
    id: String,
    domain_id: String,
    #[serde(rename = "type")]
    kind: QuestionType,
    difficulty: u8,
}

fn load_drills_golden() -> DrillsGolden {
    serde_json::from_str(&load_golden_str("drills.json")).expect("valid drills.json")
}

fn build_exam_pool(seed_prefix: &str) -> Vec<PoolQuestion> {
    let content = bundle();
    let topic_by_id: HashMap<&str, (&str, &str)> = content
        .topics
        .iter()
        .map(|t| (t.id.as_str(), (t.id.as_str(), t.domain_id.as_str())))
        .collect();
    let topic_by_gen: HashMap<&str, (&str, &str)> = content
        .topics
        .iter()
        .flat_map(|t| {
            t.generator_ids
                .iter()
                .map(move |gid| (gid.as_str(), (t.id.as_str(), t.domain_id.as_str())))
        })
        .collect();

    let mut pool = Vec::with_capacity(content.questions.len() + generators().len() * 12);

    for q in &content.questions {
        let Some(&(_, domain_id)) = topic_by_id.get(q.topic_id.as_str()) else {
            continue;
        };
        pool.push(PoolQuestion {
            id: format!("authored:{}", q.id),
            domain_id: domain_id.to_string(),
            topic_id: q.topic_id.clone(),
            kind: q.kind,
            stem: q.stem.clone(),
            options: q.options.clone(),
            correct: q.correct.clone(),
            explanation: q.explanation.clone(),
            difficulty: q.difficulty,
            tags: q.tags.clone(),
        });
    }

    for &gen in generators() {
        let Some(&(topic_id, domain_id)) = topic_by_gen.get(gen.id()) else {
            continue;
        };
        let mut rng = create_rng(&format!("{seed_prefix}:pool:{}", gen.id()));
        for i in 0..12usize {
            let difficulty = ((i % 5) + 1) as u8;
            let mut ctx = GenerateContext {
                rng: &mut rng,
                difficulty,
                topic_id,
                domain_id,
            };
            let gq = gen.generate(&mut ctx);
            pool.push(PoolQuestion {
                id: format!("{}#{i}", gen.id()),
                domain_id: domain_id.to_string(),
                topic_id: topic_id.to_string(),
                kind: gq.kind,
                stem: gq.stem,
                options: gq.options,
                correct: gq.correct,
                explanation: gq.explanation,
                difficulty,
                tags: gq.tags,
            });
        }
    }

    pool
}

#[test]
fn embedded_bundle_validates_and_matches_golden_hash() {
    let b = validated_bundle().expect("embedded CC0 bundle and all 28 generators must validate");

    assert_eq!(b.domains.len(), 6);
    assert_eq!(b.topics.len(), 12);
    assert_eq!(b.questions.len(), 17);
    assert_eq!(b.cards.len(), 17);

    assert_eq!(hash_content(b), EXPECTED_CONTENT_HASH);
    assert_eq!(content_hash(), EXPECTED_CONTENT_HASH);

    let golden_bundle: ContentBundle =
        serde_json::from_str(&load_golden_str("content-bundle.json"))
            .expect("valid golden content-bundle.json");
    assert_eq!(b, &golden_bundle);
}

#[test]
fn generator_registry_exposes_all_28_generators_in_canonical_order() {
    let drills = load_drills_golden();
    let gens = generators();

    assert_eq!(gens.len(), 28);
    assert_eq!(drills.generator_cases.len(), 28);

    let actual_ids: Vec<&str> = gens.iter().map(|g| g.id()).collect();
    let expected_ids: Vec<&str> = drills
        .generator_cases
        .iter()
        .map(|c| c.id.as_str())
        .collect();
    assert_eq!(actual_ids, expected_ids);

    for id in &expected_ids {
        let found = find_generator(id).unwrap_or_else(|| panic!("missing generator {id}"));
        assert_eq!(found.id(), *id);
    }
    assert!(find_generator("gen-does-not-exist").is_none());
}

#[test]
fn all_28_generators_match_golden_cases_byte_for_byte() {
    let drills = load_drills_golden();
    let mut checked_draws = 0usize;

    for case in &drills.generator_cases {
        let gen = find_generator(&case.id)
            .unwrap_or_else(|| panic!("generator {} not registered", case.id));
        assert_eq!(
            case.draws.len(),
            3,
            "expected 3 difficulty draws (1, 3, 5) for {}",
            case.id
        );

        for draw in &case.draws {
            let seed = format!("golden-gen:{}:{}", case.id, draw.difficulty);
            let mut rng = create_rng(&seed);
            let mut ctx = GenerateContext {
                rng: &mut rng,
                difficulty: draw.difficulty,
                topic_id: &case.topic_id,
                domain_id: &case.domain_id,
            };
            let actual = gen.generate(&mut ctx);
            assert_eq!(
                actual, draw.question,
                "mismatch for generator {} at difficulty {}",
                case.id, draw.difficulty
            );
            checked_draws += 1;
        }
    }

    assert_eq!(checked_draws, 28 * 3);
}

#[test]
fn all_28_generators_produce_valid_deterministic_questions_for_difficulties_1_to_5() {
    let content = bundle();
    for &gen in generators() {
        let topic = content
            .topics
            .iter()
            .find(|t| t.generator_ids.iter().any(|id| id == gen.id()))
            .unwrap_or_else(|| panic!("no topic registers {}", gen.id()));

        for difficulty in 1..=5u8 {
            let seed = format!("sweep:{}:{difficulty}", gen.id());
            let mut rng_a = create_rng(&seed);
            let mut ctx_a = GenerateContext {
                rng: &mut rng_a,
                difficulty,
                topic_id: &topic.id,
                domain_id: &topic.domain_id,
            };
            let q_a = gen.generate(&mut ctx_a);

            let mut rng_b = create_rng(&seed);
            let mut ctx_b = GenerateContext {
                rng: &mut rng_b,
                difficulty,
                topic_id: &topic.id,
                domain_id: &topic.domain_id,
            };
            let q_b = gen.generate(&mut ctx_b);

            assert_eq!(q_a, q_b, "non-deterministic output for {}", gen.id());
            assert_eq!(q_a.generator_id, gen.id());
            assert_eq!(q_a.topic_id, topic.id);
            assert_eq!(q_a.kind, gen.kind());
            assert_eq!(q_a.difficulty, difficulty);
            assert!(!q_a.stem.is_empty());
            assert!(!q_a.explanation.is_empty());
            assert!((2..=6).contains(&q_a.options.len()));
            assert!(!q_a.correct.is_empty());
        }
    }
}

#[test]
fn exam_pool_353_and_100_question_attempt_match_golden() {
    let drills = load_drills_golden();
    let content = bundle();
    let weight_by_domain: BTreeMap<String, f64> = content
        .domains
        .iter()
        .map(|d| (d.id.clone(), f64::from(d.weight)))
        .collect();

    let pool = build_exam_pool("golden-exam");
    assert_eq!(pool.len(), 353);
    assert_eq!(pool.len(), drills.exam.pool_size);

    let mut attempt = build_attempt(BuildAttemptOptions {
        pool: &pool,
        config: ExamConfig {
            kind: AttemptKind::Exam,
            count: 100,
            duration_ms: None,
            cutoff: 825,
            weight_by_domain: weight_by_domain.clone(),
        },
        seed: "golden-exam".to_string(),
        id: "att-golden-1".to_string(),
        started_at: 1_767_225_600_000,
    });

    assert_eq!(attempt.items.len(), 100);

    let actual_item_ids: Vec<ExamItemIdGolden> = attempt
        .items
        .iter()
        .map(|item| ExamItemIdGolden {
            id: item.question.id.clone(),
            domain_id: item.question.domain_id.clone(),
            kind: item.question.kind,
            difficulty: item.question.difficulty,
        })
        .collect();
    assert_eq!(actual_item_ids, drills.exam.item_ids);

    // Answer first 80 correctly, last 20 with first option (matching export-golden.ts).
    for (idx, item) in attempt.items.iter_mut().enumerate() {
        let chosen = if idx < 80 {
            item.question.correct.clone()
        } else {
            vec![item.question.options[0].id.clone()]
        };
        mark_answer(item, chosen, 1_000);
    }

    let scored = score_attempt(
        &attempt.items,
        &ScoreOptions {
            weight_by_domain,
            cutoff: 825,
        },
    );

    assert_eq!(scored.count, drills.exam.scored.count);
    assert_eq!(scored.correct, drills.exam.scored.correct);
    assert_eq!(scored.scaled_score, drills.exam.scored.scaled_score);
    assert_eq!(scored.passed, drills.exam.scored.passed);
    assert_eq!(scored.cutoff, drills.exam.scored.cutoff);
    assert!(
        (scored.raw_score - drills.exam.scored.raw_score).abs() < 1e-12,
        "raw_score mismatch: {} vs {}",
        scored.raw_score,
        drills.exam.scored.raw_score
    );
    assert_eq!(
        scored.with_domain.len(),
        drills.exam.scored.with_domain.len()
    );
    for (actual_d, expected_d) in scored
        .with_domain
        .iter()
        .zip(&drills.exam.scored.with_domain)
    {
        assert_eq!(actual_d.domain_id, expected_d.domain_id);
        assert_eq!(actual_d.total, expected_d.total);
        assert_eq!(actual_d.correct, expected_d.correct);
        assert!(
            (actual_d.accuracy - expected_d.accuracy).abs() < 1e-12,
            "accuracy mismatch for domain {}: {} vs {}",
            actual_d.domain_id,
            actual_d.accuracy,
            expected_d.accuracy
        );
    }
}

#[test]
fn perf_pool_100() {
    let content = bundle();
    let weight_by_domain: BTreeMap<String, f64> = content
        .domains
        .iter()
        .map(|d| (d.id.clone(), f64::from(d.weight)))
        .collect();

    // Warm-up so OnceLock parsing and allocator pages are settled.
    let warmup_pool = build_exam_pool("perf-warmup");
    let warmup_attempt = build_attempt(BuildAttemptOptions {
        pool: &warmup_pool,
        config: ExamConfig {
            kind: AttemptKind::Exam,
            count: 100,
            duration_ms: None,
            cutoff: 825,
            weight_by_domain: weight_by_domain.clone(),
        },
        seed: "perf-warmup".to_string(),
        id: "att-warmup".to_string(),
        started_at: 1_767_225_600_000,
    });
    assert_eq!(warmup_pool.len(), 353);
    assert_eq!(warmup_attempt.items.len(), 100);

    let start = Instant::now();
    let pool = std::hint::black_box(build_exam_pool(std::hint::black_box("golden-exam")));
    let attempt = std::hint::black_box(build_attempt(BuildAttemptOptions {
        pool: &pool,
        config: ExamConfig {
            kind: AttemptKind::Exam,
            count: 100,
            duration_ms: None,
            cutoff: 825,
            weight_by_domain,
        },
        seed: "golden-exam".to_string(),
        id: "att-perf-1".to_string(),
        started_at: 1_767_225_600_000,
    }));
    let elapsed_ms = start.elapsed().as_secs_f64() * 1000.0;

    assert_eq!(pool.len(), 353);
    assert_eq!(attempt.items.len(), 100);
    println!("perf_pool_100: 353-question pool + 100-question build_attempt = {elapsed_ms:.3} ms");

    #[cfg(not(debug_assertions))]
    assert!(
        elapsed_ms < 10.0,
        "perf_pool_100 took {elapsed_ms:.3} ms (budget < 10.0 ms)"
    );
}
