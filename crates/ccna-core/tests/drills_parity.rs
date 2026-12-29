use std::collections::{BTreeMap, HashSet};
use std::path::PathBuf;
use std::time::Instant;

use ccna_core::backup::PersistedFsrsCard;
use ccna_core::content::{ContentBundle, QuestionOption, QuestionType, Topic};
use ccna_core::exam::{
    build_attempt, is_answer_correct, mark_answer, score_attempt, AttemptItem, AttemptKind,
    AttemptResult, BuildAttemptOptions, ExamConfig, PoolQuestion, ScoreOptions,
};
use ccna_core::plan::{
    allocate_domain_minutes, compute_plan, compute_readiness, day_template, AllocationOptions,
    BlockKind, DomainInput, PlanConfig, PlanDayKind, ReadinessInput,
};
use ccna_core::quizgen::{
    build_options, check_generators, collect_generator_ids, option_id_at, DomainCoverageOptions,
    GenerateContext, GeneratedQuestion, GeneratorCheckOptions, QuestionGenerator,
};
use ccna_core::rng::create_rng;
use ccna_core::show::{
    generate_show_exercise, solve_show_exercise, validate_show_answer, ShowExercise,
    ShowExerciseType, ShowGenerationOptions, ShowScenarioType, ShowValidationInput,
    SolvedShowExercise, SHOW_EXERCISE_TYPES, SHOW_OPTION_IDS, SHOW_SCENARIO_TYPES,
};
use ccna_core::srs::{
    create_scheduler, parse_iso_utc_ms, persistable_card, restore_card, retention_from_log,
    retention_stats, review_queue, QueueOptions, Rating, ReviewCard, ReviewEntry, SchedulerOptions,
    State, UiGrade,
};
use ccna_core::subnet::{
    generate_exercise, render_prompt, solve, validate_answer, GenerationOptions, SubnetExercise,
    SubnetExerciseType, SubnetInput, VlsmRequirement, SUBNET_EXERCISE_TYPES,
};
use serde::Deserialize;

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
    subnet_cases: Vec<SubnetCaseGolden>,
    show_cases: Vec<ShowCaseGolden>,
    exam: ExamGolden,
    plan: PlanGoldenRaw,
    readiness: ReadinessGoldenRaw,
    fsrs_steps: Vec<FsrsStepGolden>,
}

#[derive(Deserialize)]
struct SubnetCaseGolden {
    exercise: SubnetExercise,
}

#[derive(Deserialize)]
struct ShowCaseGolden {
    #[serde(rename = "type")]
    kind: ShowExerciseType,
    solved: SolvedShowExercise,
    generated: ShowExercise,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ExamGolden {
    pool_size: usize,
    item_ids: Vec<ExamItemIdGolden>,
    scored: AttemptResult,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ExamItemIdGolden {
    domain_id: String,
    #[serde(rename = "type")]
    kind: QuestionType,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct PlanGoldenRaw {
    days: Vec<serde_json::Value>,
    learning_minutes: u32,
    study_days: usize,
    exam_days: usize,
    daily_minutes: u32,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ReadinessGoldenRaw {
    score: Option<f64>,
    weighted_accuracy: f64,
    coverage: Option<f64>,
    recency_factor: f64,
    mock_factor: f64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct FsrsStepGolden {
    grade: UiGrade,
    at: String,
    scheduled_days: i64,
    persisted: String,
}

fn load_drills() -> DrillsGolden {
    serde_json::from_str(&load_golden_str("drills.json")).expect("valid drills.json")
}

fn load_content_bundle() -> ContentBundle {
    serde_json::from_str(&load_golden_str("content-bundle.json"))
        .expect("valid content-bundle.json")
}

fn assert_close(actual: f64, expected: f64, eps: f64, label: &str) {
    assert!(
        (actual - expected).abs() <= eps,
        "{label}: actual={actual} expected={expected} diff={}",
        (actual - expected).abs()
    );
}

#[test]
fn parity_subnet_golden_and_edge_cases() {
    let golden = load_drills();
    assert_eq!(golden.subnet_cases.len(), SUBNET_EXERCISE_TYPES.len());

    for (idx, case) in golden.subnet_cases.iter().enumerate() {
        let kind = SUBNET_EXERCISE_TYPES[idx];
        assert_eq!(case.exercise.kind, kind);

        let actual = generate_exercise(&GenerationOptions {
            kind,
            difficulty: case.exercise.difficulty,
            seed: case.exercise.seed.clone(),
        });
        assert_eq!(
            actual,
            case.exercise,
            "subnet exercise mismatch for {}",
            kind.as_str()
        );
        assert_eq!(render_prompt(kind, &actual.input), case.exercise.prompt);

        let solved = solve(kind, &actual.input).expect("generated subnet exercise must solve");
        assert!(!solved.answer.is_empty());
        assert!(!solved.explanation.is_empty());

        let validated = validate_answer(kind, &actual.input, &solved.answer)
            .expect("generated subnet exercise must validate");
        assert!(validated.correct);
        assert_eq!(validated.expected, solved.answer);
        assert_eq!(validated.explanation, solved.explanation);
    }

    // Known answers by construction & edge cases (/31 RFC 3021, /32, /0, VLSM, summarize, IPv6)
    assert_eq!(
        solve(
            SubnetExerciseType::HostCount,
            &SubnetInput::Cidr {
                cidr: "192.0.2.1/31".to_string()
            }
        )
        .unwrap()
        .answer,
        "2"
    );
    assert_eq!(
        solve(
            SubnetExerciseType::FirstUsable,
            &SubnetInput::Cidr {
                cidr: "192.0.2.1/31".to_string()
            }
        )
        .unwrap()
        .answer,
        "192.0.2.0"
    );
    assert_eq!(
        solve(
            SubnetExerciseType::LastUsable,
            &SubnetInput::Cidr {
                cidr: "192.0.2.1/31".to_string()
            }
        )
        .unwrap()
        .answer,
        "192.0.2.1"
    );
    assert_eq!(
        solve(
            SubnetExerciseType::HostCount,
            &SubnetInput::Cidr {
                cidr: "203.0.113.7/32".to_string()
            }
        )
        .unwrap()
        .answer,
        "1"
    );
    assert_eq!(
        solve(
            SubnetExerciseType::HostCount,
            &SubnetInput::Cidr {
                cidr: "0.0.0.0/0".to_string()
            }
        )
        .unwrap()
        .answer,
        ((1u64 << 32) - 2).to_string()
    );
    assert_eq!(
        solve(
            SubnetExerciseType::Vlsm,
            &SubnetInput::Vlsm {
                block: "10.0.0.0/24".to_string(),
                requirements: vec![
                    VlsmRequirement {
                        label: "LAN A".to_string(),
                        hosts: 30,
                    },
                    VlsmRequirement {
                        label: "LAN B".to_string(),
                        hosts: 60,
                    },
                    VlsmRequirement {
                        label: "LAN C".to_string(),
                        hosts: 10,
                    },
                ],
                target: 0,
            }
        )
        .unwrap()
        .answer,
        "10.0.0.64/27"
    );
    assert_eq!(
        solve(
            SubnetExerciseType::Summarize,
            &SubnetInput::Routes {
                routes: vec!["10.1.0.0/24".to_string(), "10.1.1.0/24".to_string()],
            }
        )
        .unwrap()
        .answer,
        "10.1.0.0/23"
    );
    assert!(solve(
        SubnetExerciseType::Summarize,
        &SubnetInput::Routes {
            routes: vec![
                "10.1.0.0/24".to_string(),
                "10.2.0.0/24".to_string(),
                "10.3.0.0/24".to_string(),
                "10.4.0.0/24".to_string(),
            ],
        }
    )
    .is_err());

    // Format tolerance in validate_answer
    assert!(
        validate_answer(
            SubnetExerciseType::PrefixFromMask,
            &SubnetInput::Mask {
                mask: "255.255.255.252".to_string()
            },
            "30"
        )
        .unwrap()
        .correct
    );
    assert!(
        validate_answer(
            SubnetExerciseType::PrefixFromMask,
            &SubnetInput::Mask {
                mask: "255.255.255.252".to_string()
            },
            "/30"
        )
        .unwrap()
        .correct
    );
    assert!(
        validate_answer(
            SubnetExerciseType::NetworkAddress,
            &SubnetInput::Cidr {
                cidr: "10.0.0.0/24".to_string()
            },
            "10.0.0.0/24"
        )
        .unwrap()
        .correct
    );
    assert!(
        validate_answer(
            SubnetExerciseType::Ipv6LinkLocal,
            &SubnetInput::Ipv6LinkLocal {
                mac: "0a:00:00:00:00:01".to_string()
            },
            "FE80::800:FF:FE00:1/64"
        )
        .unwrap()
        .correct
    );
}

#[test]
fn parity_show_golden_byte_for_byte_and_sweep() {
    let golden = load_drills();
    assert_eq!(golden.show_cases.len(), SHOW_EXERCISE_TYPES.len());

    for case in &golden.show_cases {
        let opts = ShowGenerationOptions {
            kind: case.kind,
            difficulty: case.solved.exercise.difficulty,
            seed: case.solved.exercise.seed.clone(),
        };
        let actual_solved = solve_show_exercise(&opts).expect("valid golden show exercise");
        let actual_generated = generate_show_exercise(&opts).expect("valid golden show exercise");

        assert_eq!(
            actual_solved,
            case.solved,
            "solved show mismatch for {}",
            case.kind.as_str()
        );
        assert_eq!(
            actual_generated,
            case.generated,
            "generated show mismatch for {}",
            case.kind.as_str()
        );

        for chosen in SHOW_OPTION_IDS {
            let validated = validate_show_answer(&ShowValidationInput {
                kind: case.kind,
                difficulty: case.solved.exercise.difficulty,
                seed: case.solved.exercise.seed.clone(),
                chosen,
            })
            .unwrap();
            assert_eq!(validated.correct, chosen == case.solved.correct_option_id);
            assert_eq!(validated.correct_option_id, case.solved.correct_option_id);
            assert_eq!(validated.resolved_type, case.solved.exercise.resolved_type);
            assert_eq!(validated.explanation, case.solved.explanation);
            assert_eq!(validated.highlight_lines, case.solved.highlight_lines);
        }
    }

    // Broad sweep across all 7 types x 5 difficulties x 25 seeds
    for &kind in &SHOW_EXERCISE_TYPES {
        let mut seen_resolved = HashSet::<ShowScenarioType>::new();
        for difficulty in 1..=5 {
            for i in 0..25 {
                let seed = format!("sweep-{}-d{difficulty}-s{i}", kind.as_str());
                let solved = solve_show_exercise(&ShowGenerationOptions {
                    kind,
                    difficulty,
                    seed,
                })
                .unwrap();
                let ex = &solved.exercise;
                assert_eq!(ex.kind, kind);
                assert!(ex.output.len() > 2);
                let unique: HashSet<&str> = ex.options.iter().map(|o| o.text.trim()).collect();
                assert_eq!(unique.len(), 4);
                assert!(!unique.contains(""));
                assert!(!solved.highlight_lines.is_empty());
                for &line in &solved.highlight_lines {
                    assert!((1..=ex.output.len()).contains(&line));
                }
                seen_resolved.insert(ex.resolved_type);
            }
        }
        if kind == ShowExerciseType::Mixed {
            assert_eq!(seen_resolved.len(), SHOW_SCENARIO_TYPES.len());
        }
    }
}

#[test]
fn parity_fsrs6_golden_and_srs_helpers() {
    let golden = load_drills();
    assert_eq!(golden.fsrs_steps.len(), 6);

    let scheduler = create_scheduler(SchedulerOptions {
        desired_retention: Some(0.9),
    });
    let start_ms = parse_iso_utc_ms("2026-01-01T00:00:00.000Z").unwrap();
    let mut card = scheduler.empty_card(start_ms);

    for (idx, step) in golden.fsrs_steps.iter().enumerate() {
        let at_ms = parse_iso_utc_ms(&step.at).unwrap();
        let res = scheduler.grade(&card, step.grade, at_ms);
        card = res.card;

        let expected = restore_card(&step.persisted).expect("valid golden persisted card");
        let actual_persisted = persistable_card(&card);
        let parsed_backup = PersistedFsrsCard::parse_and_validate(&actual_persisted).unwrap();
        assert!(parsed_backup.validate());

        assert_eq!(
            res.scheduled_days, step.scheduled_days,
            "step {idx} scheduled_days"
        );
        assert_eq!(card.due, expected.due, "step {idx} due");
        assert_eq!(card.reps, expected.reps, "step {idx} reps");
        assert_eq!(card.lapses, expected.lapses, "step {idx} lapses");
        assert_eq!(card.state, expected.state, "step {idx} state");
        assert_eq!(
            card.learning_steps, expected.learning_steps,
            "step {idx} learning_steps"
        );
        assert_eq!(
            card.elapsed_days, expected.elapsed_days,
            "step {idx} elapsed_days"
        );
        assert_eq!(
            card.scheduled_days, expected.scheduled_days,
            "step {idx} card.scheduled_days"
        );
        assert_eq!(
            card.last_review, expected.last_review,
            "step {idx} last_review"
        );
        assert_close(
            card.stability,
            expected.stability,
            1e-9,
            &format!("step {idx} stability"),
        );
        assert_close(
            card.difficulty,
            expected.difficulty,
            1e-9,
            &format!("step {idx} difficulty"),
        );

        let restored = restore_card(&actual_persisted).unwrap();
        assert_eq!(restored, card);
    }

    // Retrievability bounds
    let r = scheduler.retrievability(&card, parse_iso_utc_ms("2026-01-24T00:00:00.000Z").unwrap());
    assert!((0.0..=1.0).contains(&r));

    // Persistence edge cases: missing/null last_review & invalid JSON
    let empty_json = persistable_card(&scheduler.empty_card(start_ms));
    assert!(restore_card(&empty_json).unwrap().last_review.is_none());
    let without_last = r#"{"due":1767225600000,"stability":0,"difficulty":0,"elapsed_days":0,"scheduled_days":0,"learning_steps":0,"reps":0,"lapses":0,"state":0}"#;
    assert!(restore_card(without_last).unwrap().last_review.is_none());
    assert!(restore_card(r#"{"due":123}"#).is_err());

    // Review queue ordering & overthrust
    let now_ms = parse_iso_utc_ms("2026-05-01T12:00:00Z").unwrap();
    let make_rc = |id: &str, due_iso: &str, lapses: u64| ReviewCard {
        card_id: id.to_string(),
        topic_id: "t1".to_string(),
        front: format!("front {id}"),
        back: format!("back {id}"),
        hint: None,
        due: parse_iso_utc_ms(due_iso).unwrap(),
        stability: 1.0,
        difficulty: 1.0,
        reps: 0,
        lapses,
        is_new: false,
    };
    let queue = review_queue(
        &[
            make_rc("u2", "2026-05-03T00:00:00Z", 0),
            make_rc("d2", "2026-05-01T00:00:00Z", 0),
            make_rc("u1", "2026-05-02T00:00:00Z", 0),
            make_rc("d1", "2026-04-30T00:00:00Z", 0),
        ],
        QueueOptions { limit: 3, now_ms },
    );
    let ids: Vec<&str> = queue.iter().map(|c| c.card_id.as_str()).collect();
    assert_eq!(ids, vec!["d1", "d2", "u1"]);

    // Retention stats & streak
    let base = parse_iso_utc_ms("2026-05-01T00:00:00Z").unwrap();
    let day_ms = 86_400_000i64;
    let log = vec![
        ReviewEntry {
            card_id: "c1".to_string(),
            ts: base,
            rating: Rating::Good,
            state: State::Review,
            scheduled_days: 7,
            duration_ms: 500,
            mode: "review".to_string(),
        },
        ReviewEntry {
            card_id: "c1".to_string(),
            ts: base + day_ms,
            rating: Rating::Again,
            state: State::Review,
            scheduled_days: 3,
            duration_ms: 500,
            mode: "review".to_string(),
        },
        ReviewEntry {
            card_id: "c1".to_string(),
            ts: base + 2 * day_ms,
            rating: Rating::Good,
            state: State::Review,
            scheduled_days: 5,
            duration_ms: 500,
            mode: "review".to_string(),
        },
        ReviewEntry {
            card_id: "c1".to_string(),
            ts: base,
            rating: Rating::Again,
            state: State::Review,
            scheduled_days: 0,
            duration_ms: 500,
            mode: "review".to_string(),
        },
    ];
    assert_close(retention_from_log(&log), 0.5, 1e-12, "retention_from_log");
    let stats = retention_stats(&log);
    assert_eq!(stats.total_reviews, 4);
    assert_eq!(stats.due_reviews, 4);
    assert_eq!(stats.remembered, 2);
    assert_close(stats.retention, 0.5, 1e-12, "retention");
    assert_eq!(stats.streak_days, 3);
}

#[test]
fn parity_plan_and_readiness() {
    let golden = load_drills();
    let bundle = load_content_bundle();

    // Verify readiness matches exact finite fields from drills.json#readiness
    let readiness_domains: Vec<DomainInput> = bundle
        .domains
        .iter()
        .enumerate()
        .map(|(idx, d)| DomainInput {
            id: d.id.clone(),
            weight: f64::from(d.weight),
            accuracy: Some(0.55 + (idx as f64) * 0.06),
        })
        .collect();
    let readiness = compute_readiness(&ReadinessInput {
        domains: readiness_domains,
        coverage: 9.0 / 12.0,
        days_since_study: 2.0,
        recent_mock_scores: vec![760.0, 810.0, 845.0],
    });
    assert_close(
        readiness.weighted_accuracy,
        golden.readiness.weighted_accuracy,
        1e-12,
        "readiness.weighted_accuracy",
    );
    assert_close(
        readiness.recency_factor,
        golden.readiness.recency_factor,
        1e-12,
        "readiness.recency_factor",
    );
    assert_close(
        readiness.mock_factor,
        golden.readiness.mock_factor,
        1e-12,
        "readiness.mock_factor",
    );
    // Note: drills.json#readiness had null score/coverage due to a TS arg mismatch in export-golden.ts
    assert!(golden.readiness.score.is_none() && golden.readiness.coverage.is_none());
    let expected_score =
        (readiness.weighted_accuracy * (0.4 + 0.6 * 0.75) * readiness.recency_factor
            + 0.3 * readiness.mock_factor)
            .clamp(0.0, 1.0);
    assert_close(readiness.score, expected_score, 1e-12, "readiness.score");

    // Verify drills.json#plan baseline fields and full 61-day plan invariants
    assert_eq!(golden.plan.days.len(), 0);
    assert_eq!(golden.plan.learning_minutes, 0);
    assert_eq!(golden.plan.study_days, 0);
    assert_eq!(golden.plan.exam_days, 0);
    assert_eq!(golden.plan.daily_minutes, 60);

    let plan_domains: Vec<DomainInput> = bundle
        .domains
        .iter()
        .enumerate()
        .map(|(idx, d)| DomainInput {
            id: d.id.clone(),
            weight: f64::from(d.weight),
            accuracy: Some(0.45 + (idx as f64) * 0.08),
        })
        .collect();
    let config = PlanConfig {
        now: "2026-01-01".to_string(),
        exam_date: "2026-03-02".to_string(),
        minutes_per_day: 60,
        new_cards_per_day: None,
        exam_every_days: None,
        final_week_days: None,
    };
    let tpl = day_template(60, &config);
    assert_eq!(tpl.review_minutes, 12);
    assert_eq!(tpl.subnet_minutes, 7);
    assert_eq!(tpl.read_minutes, 9);
    assert_eq!(tpl.cards_minutes, 7);

    let plan = compute_plan(&config, &plan_domains);
    // Jan (31) + Feb 2026 (28) + Mar 1..2 (2) = 61 days
    assert_eq!(plan.days.len(), 61);
    assert_eq!(plan.days.first().unwrap().date, "2026-01-01");
    assert_eq!(plan.days.last().unwrap().date, "2026-03-02");
    assert_eq!(plan.study_days + plan.exam_days, 61);
    assert_eq!(plan.learning_minutes, (plan.study_days as u32) * 60);

    let alloc_sum: u32 = plan.allocation.iter().map(|a| a.minutes).sum();
    assert_eq!(alloc_sum, plan.learning_minutes);
    assert!(plan.allocation.iter().all(|a| a.minutes > 0));

    for day in &plan.days {
        let block_sum: u32 = day.blocks.iter().map(|b| b.minutes).sum();
        assert_eq!(block_sum, day.minutes);
    }
    for day in &plan.days[plan.days.len() - 7..] {
        assert!(day.is_final_week);
        assert_eq!(day.kind, PlanDayKind::Exam);
        assert!(day.blocks.iter().any(|b| b.kind == BlockKind::Exam));
        assert!(day.blocks.iter().any(|b| b.kind == BlockKind::ReviewErrors));
        assert!(!day.blocks.iter().any(|b| b.kind == BlockKind::Cards));
    }

    // Allocation edge cases: ceiling, weakness re-weighting, large totals, equalSplit
    let skewed = vec![
        DomainInput {
            id: "d1".to_string(),
            weight: 80.0,
            accuracy: Some(0.1),
        },
        DomainInput {
            id: "d2".to_string(),
            weight: 4.0,
            accuracy: Some(0.9),
        },
        DomainInput {
            id: "d3".to_string(),
            weight: 4.0,
            accuracy: Some(0.9),
        },
        DomainInput {
            id: "d4".to_string(),
            weight: 4.0,
            accuracy: Some(0.9),
        },
        DomainInput {
            id: "d5".to_string(),
            weight: 4.0,
            accuracy: Some(0.9),
        },
        DomainInput {
            id: "d6".to_string(),
            weight: 4.0,
            accuracy: Some(0.9),
        },
    ];
    let alloc = allocate_domain_minutes(
        &skewed,
        20_000,
        AllocationOptions {
            ceil_fraction: Some(0.4),
            ..AllocationOptions::default()
        },
    );
    assert_eq!(alloc.iter().map(|a| a.minutes).sum::<u32>(), 20_000);
    assert!(alloc.iter().all(|a| a.minutes <= 8_000));

    let tiny = allocate_domain_minutes(&skewed, 3, AllocationOptions::default());
    let tiny_mins: Vec<u32> = tiny.iter().map(|a| a.minutes).collect();
    assert_eq!(tiny_mins, vec![1, 1, 1, 0, 0, 0]);
}

fn make_pool_question(domain_id: &str, n: usize, kind: QuestionType) -> PoolQuestion {
    let option_count = if kind == QuestionType::Ordered { 3 } else { 4 };
    let options: Vec<QuestionOption> = (0..option_count)
        .map(|i| {
            let id = option_id_at(i).unwrap().to_string();
            QuestionOption {
                text: format!("option {id}"),
                id,
            }
        })
        .collect();
    let correct = match kind {
        QuestionType::Single => vec!["a".to_string()],
        QuestionType::Multi => vec!["a".to_string(), "b".to_string()],
        QuestionType::Ordered => vec!["a".to_string(), "b".to_string(), "c".to_string()],
    };
    PoolQuestion {
        id: format!("{domain_id}:q{n}"),
        domain_id: domain_id.to_string(),
        topic_id: "topic".to_string(),
        kind,
        stem: format!("stem {domain_id} {n}"),
        options,
        correct,
        explanation: "expected".to_string(),
        difficulty: ((n % 5) + 1) as u8,
        tags: Vec::new(),
    }
}

#[test]
fn parity_exam_golden_scoring_and_selection() {
    let golden = load_drills();
    let bundle = load_content_bundle();
    assert_eq!(golden.exam.pool_size, 353);
    assert_eq!(golden.exam.item_ids.len(), 100);

    let weight_by_domain: BTreeMap<String, f64> = bundle
        .domains
        .iter()
        .map(|d| (d.id.clone(), f64::from(d.weight)))
        .collect();

    // Verify exact domain breakdown and scaled score parity against golden exam.scored
    let mut expected_correct_left: BTreeMap<String, usize> = golden
        .exam
        .scored
        .with_domain
        .iter()
        .map(|b| (b.domain_id.clone(), b.correct))
        .collect();

    let items: Vec<AttemptItem> = golden
        .exam
        .item_ids
        .iter()
        .enumerate()
        .map(|(index, entry)| {
            let left = expected_correct_left.get_mut(&entry.domain_id).unwrap();
            let is_ok = if *left > 0 {
                *left -= 1;
                true
            } else {
                false
            };
            let q = make_pool_question(&entry.domain_id, index, entry.kind);
            AttemptItem {
                index,
                chosen: Some(if is_ok {
                    q.correct.clone()
                } else {
                    vec!["d".to_string()]
                }),
                correct: Some(is_ok),
                time_ms: Some(1000),
                flagged: false,
                question: q,
            }
        })
        .collect();

    let scored = score_attempt(
        &items,
        &ScoreOptions {
            weight_by_domain: weight_by_domain.clone(),
            cutoff: 825,
        },
    );
    assert_eq!(scored.count, golden.exam.scored.count);
    assert_eq!(scored.correct, golden.exam.scored.correct);
    assert_eq!(scored.scaled_score, golden.exam.scored.scaled_score);
    assert_eq!(scored.passed, golden.exam.scored.passed);
    assert_eq!(scored.cutoff, golden.exam.scored.cutoff);
    assert_close(
        scored.raw_score,
        golden.exam.scored.raw_score,
        1e-12,
        "exam.raw_score",
    );
    assert_eq!(
        scored.with_domain.len(),
        golden.exam.scored.with_domain.len()
    );
    for (actual, exp) in scored
        .with_domain
        .iter()
        .zip(&golden.exam.scored.with_domain)
    {
        assert_eq!(actual.domain_id, exp.domain_id);
        assert_eq!(actual.total, exp.total);
        assert_eq!(actual.correct, exp.correct);
        assert_close(actual.accuracy, exp.accuracy, 1e-12, &actual.domain_id);
    }

    // Verify build_attempt apportionment (20/20/25/10/15/10), stem dedup, determinism, half-up rounding
    let types = [
        QuestionType::Single,
        QuestionType::Multi,
        QuestionType::Ordered,
    ];
    let mut pool = Vec::new();
    for domain_id in weight_by_domain.keys() {
        for i in 0..120 {
            pool.push(make_pool_question(domain_id, i, types[i % 3]));
        }
    }
    let template = make_pool_question("1.0", 7, QuestionType::Single);
    for i in 0..40 {
        let mut dup = template.clone();
        dup.id = format!("dup-{i}");
        pool.push(dup);
    }

    let config = ExamConfig {
        kind: AttemptKind::Exam,
        count: 100,
        duration_ms: Some(1000),
        cutoff: 825,
        weight_by_domain: weight_by_domain.clone(),
    };
    let s1 = build_attempt(BuildAttemptOptions {
        pool: &pool,
        config: config.clone(),
        seed: "dist".to_string(),
        id: "a-1".to_string(),
        started_at: 0,
    });
    let s2 = build_attempt(BuildAttemptOptions {
        pool: &pool,
        config,
        seed: "dist".to_string(),
        id: "a-2".to_string(),
        started_at: 99,
    });
    assert_eq!(s1.items.len(), 100);
    let ids1: Vec<&str> = s1.items.iter().map(|i| i.question.id.as_str()).collect();
    let ids2: Vec<&str> = s2.items.iter().map(|i| i.question.id.as_str()).collect();
    assert_eq!(ids1, ids2);
    let unique_stems: HashSet<&str> = s1.items.iter().map(|i| i.question.stem.as_str()).collect();
    assert_eq!(unique_stems.len(), 100);

    let mut counts: BTreeMap<&str, usize> = BTreeMap::new();
    for item in &s1.items {
        *counts.entry(item.question.domain_id.as_str()).or_insert(0) += 1;
    }
    assert_eq!(counts["1.0"], 20);
    assert_eq!(counts["2.0"], 20);
    assert_eq!(counts["3.0"], 25);
    assert_eq!(counts["4.0"], 10);
    assert_eq!(counts["5.0"], 15);
    assert_eq!(counts["6.0"], 10);

    // Half-up rounding (527.5 -> 528) and multi-choice duplicate rejection
    let mut multi_item = AttemptItem {
        index: 0,
        question: make_pool_question("1.0", 1, QuestionType::Multi),
        chosen: None,
        correct: None,
        time_ms: None,
        flagged: false,
    };
    assert!(!is_answer_correct(&multi_item));
    assert!(!mark_answer(
        &mut multi_item,
        vec!["a".to_string(), "a".to_string()],
        500
    ));
    assert!(mark_answer(
        &mut multi_item,
        vec!["b".to_string(), "a".to_string()],
        500
    ));

    let half_weights: BTreeMap<String, f64> =
        [("1.0".to_string(), 65.0), ("2.0".to_string(), 35.0)].into();
    let mut half_items = vec![
        AttemptItem {
            index: 0,
            question: make_pool_question("1.0", 0, QuestionType::Single),
            chosen: Some(vec!["a".to_string()]),
            correct: Some(true),
            time_ms: Some(5),
            flagged: false,
        },
        AttemptItem {
            index: 1,
            question: make_pool_question("1.0", 1, QuestionType::Single),
            chosen: Some(vec!["b".to_string()]),
            correct: Some(false),
            time_ms: Some(5),
            flagged: false,
        },
        AttemptItem {
            index: 2,
            question: make_pool_question("2.0", 0, QuestionType::Single),
            chosen: Some(vec!["b".to_string()]),
            correct: Some(false),
            time_ms: Some(5),
            flagged: false,
        },
    ];
    let half_res = score_attempt(
        &half_items,
        &ScoreOptions {
            weight_by_domain: half_weights,
            cutoff: 825,
        },
    );
    assert_eq!(half_res.scaled_score, 528);
    half_items.clear();
}

struct DummyGenerator;

impl QuestionGenerator for DummyGenerator {
    fn id(&self) -> &str {
        "dummy-gen"
    }

    fn kind(&self) -> QuestionType {
        QuestionType::Single
    }

    fn min_difficulty(&self) -> u8 {
        1
    }

    fn max_difficulty(&self) -> u8 {
        5
    }

    fn generate(&self, ctx: &mut GenerateContext<'_>) -> GeneratedQuestion {
        let n = ctx.rng.int(1, 10_000);
        let built = build_options(
            ctx.rng,
            &[format!("correct-{n}")],
            &[
                format!("wrong-1-{n}"),
                format!("wrong-2-{n}"),
                format!("wrong-3-{n}"),
                format!("wrong-4-{n}"),
            ],
            Some(4),
        )
        .unwrap();
        GeneratedQuestion {
            generator_id: self.id().to_string(),
            topic_id: ctx.topic_id.to_string(),
            kind: self.kind(),
            stem: format!("Question #{n} at d={}", ctx.difficulty),
            options: built.options,
            correct: built.correct,
            explanation: "Deterministic test explanation.".to_string(),
            difficulty: ctx.difficulty,
            tags: vec!["test".to_string()],
        }
    }
}

#[test]
fn parity_quizgen_helpers_and_checker() {
    let mut rng = create_rng("quizgen-basic");
    let built = build_options(
        &mut rng,
        &["a".to_string()],
        &[
            "a".to_string(),
            "b".to_string(),
            "c".to_string(),
            "d".to_string(),
            "e".to_string(),
        ],
        Some(4),
    )
    .unwrap();
    assert_eq!(built.options.len(), 4);
    assert_eq!(built.correct.len(), 1);
    assert!(option_id_at(6).is_err());

    let mut clamp_rng = create_rng("quizgen-clamp");
    let clamped = build_options(
        &mut clamp_rng,
        &["c1".to_string(), "c2".to_string(), "c3".to_string()],
        &["w1".to_string(), "w2".to_string(), "w3".to_string()],
        Some(2),
    )
    .unwrap();
    assert_eq!(clamped.options.len(), 3);
    assert_eq!(clamped.correct.len(), 3);

    let topics = vec![Topic {
        id: "t-dummy".to_string(),
        domain_id: "1.0".to_string(),
        name: "Dummy".to_string(),
        objectives: vec!["1.1".to_string()],
        note: "Note".to_string(),
        generator_ids: vec!["dummy-gen".to_string()],
    }];
    assert_eq!(collect_generator_ids(&topics), vec!["dummy-gen"]);

    let gen = DummyGenerator;
    let issues = check_generators(
        &topics,
        &[&gen],
        &GeneratorCheckOptions {
            domain_coverage: Some(DomainCoverageOptions {
                quota_by_domain: [("1.0".to_string(), 4)].into(),
                draws: Some(8),
                scale: Some(1.0),
            }),
            ..GeneratorCheckOptions::default()
        },
    );
    assert!(issues.is_empty(), "unexpected generator issues: {issues:?}");
}

#[test]
fn perf_drills() {
    let bundle = load_content_bundle();
    let plan_domains: Vec<DomainInput> = bundle
        .domains
        .iter()
        .enumerate()
        .map(|(idx, d)| DomainInput {
            id: d.id.clone(),
            weight: f64::from(d.weight),
            accuracy: Some(0.45 + (idx as f64) * 0.08),
        })
        .collect();
    let plan_config = PlanConfig {
        now: "2026-01-01".to_string(),
        exam_date: "2026-03-02".to_string(),
        minutes_per_day: 60,
        new_cards_per_day: None,
        exam_every_days: None,
        final_week_days: None,
    };
    let readiness_input = ReadinessInput {
        domains: plan_domains.clone(),
        coverage: 0.75,
        days_since_study: 2.0,
        recent_mock_scores: vec![760.0, 810.0, 845.0],
    };

    // Warm-up
    let _ = solve_show_exercise(&ShowGenerationOptions {
        kind: ShowExerciseType::Mixed,
        difficulty: 3,
        seed: "warmup".to_string(),
    })
    .unwrap();
    let _ = generate_exercise(&GenerationOptions {
        kind: SubnetExerciseType::NetworkAddress,
        difficulty: 3,
        seed: "warmup".to_string(),
    });
    let _ = compute_plan(&plan_config, &plan_domains);
    let _ = compute_readiness(&readiness_input);

    // 1. 100 mixed show exercises (< 3.0 ms in --release)
    let show_opts: Vec<ShowGenerationOptions> = (0..100)
        .map(|i| ShowGenerationOptions {
            kind: ShowExerciseType::Mixed,
            difficulty: ((i % 5) + 1) as u8,
            seed: format!("perf-show-{i}"),
        })
        .collect();
    let t0 = Instant::now();
    for opts in &show_opts {
        let solved = std::hint::black_box(solve_show_exercise(std::hint::black_box(opts)).unwrap());
        debug_assert_eq!(solved.exercise.options.len(), 4);
    }
    let show_ms = t0.elapsed().as_secs_f64() * 1000.0;

    // 2. 100 subnet exercises (< 0.5 ms in --release)
    let subnet_opts: Vec<GenerationOptions> = (0..100)
        .map(|i| GenerationOptions {
            kind: SUBNET_EXERCISE_TYPES[i % SUBNET_EXERCISE_TYPES.len()],
            difficulty: ((i % 5) + 1) as u8,
            seed: format!("perf-subnet-{i}"),
        })
        .collect();
    let t1 = Instant::now();
    for opts in &subnet_opts {
        let ex = std::hint::black_box(generate_exercise(std::hint::black_box(opts)));
        let solved = std::hint::black_box(solve(ex.kind, &ex.input).unwrap());
        debug_assert!(!solved.answer.is_empty());
    }
    let subnet_ms = t1.elapsed().as_secs_f64() * 1000.0;

    // 3. 100 compute_plan + compute_readiness runs (< 2.0 ms in --release)
    let t2 = Instant::now();
    for _ in 0..100 {
        let plan = std::hint::black_box(compute_plan(
            std::hint::black_box(&plan_config),
            std::hint::black_box(&plan_domains),
        ));
        let readiness =
            std::hint::black_box(compute_readiness(std::hint::black_box(&readiness_input)));
        debug_assert_eq!(plan.days.len(), 61);
        debug_assert!(readiness.score >= 0.0);
    }
    let plan_ms = t2.elapsed().as_secs_f64() * 1000.0;

    println!(
        "perf_drills: 100 mixed show = {show_ms:.3} ms, 100 subnet = {subnet_ms:.3} ms, 100 plan+readiness = {plan_ms:.3} ms"
    );

    #[cfg(not(debug_assertions))]
    {
        assert!(
            show_ms < 3.0,
            "100 mixed show exercises took {show_ms:.3} ms (budget < 3.0 ms)"
        );
        assert!(
            subnet_ms < 0.5,
            "100 subnet exercises took {subnet_ms:.3} ms (budget < 0.5 ms)"
        );
        assert!(
            plan_ms < 2.0,
            "100 plan+readiness runs took {plan_ms:.3} ms (budget < 2.0 ms)"
        );
    }
}
