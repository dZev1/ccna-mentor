use std::collections::HashSet;

use thiserror::Error;

use crate::rng::{create_rng, Rng};

use super::generators::{
    generate_access_lists_scenario, generate_interfaces_trunk_scenario, generate_ip_route_scenario,
    generate_mac_address_table_scenario, generate_ospf_neighbor_scenario,
    generate_spanning_tree_scenario,
};
use super::types::{
    RawShowScenario, ShowExercise, ShowExerciseType, ShowGenerationOptions, ShowOption,
    ShowScenarioType, ShowValidationInput, ShowValidationResult, SolvedShowExercise,
    SHOW_OPTION_IDS, SHOW_SCENARIO_TYPES,
};

#[derive(Debug, Clone, PartialEq, Eq, Error)]
#[error("{0}")]
pub struct ShowError(pub String);

fn resolve_scenario_type(kind: ShowExerciseType, rng: &mut Rng) -> ShowScenarioType {
    match kind {
        ShowExerciseType::Mixed => *rng
            .pick(&SHOW_SCENARIO_TYPES)
            .expect("non-empty scenario types"),
        ShowExerciseType::IpRoute => ShowScenarioType::IpRoute,
        ShowExerciseType::SpanningTree => ShowScenarioType::SpanningTree,
        ShowExerciseType::InterfacesTrunk => ShowScenarioType::InterfacesTrunk,
        ShowExerciseType::OspfNeighbor => ShowScenarioType::OspfNeighbor,
        ShowExerciseType::AccessLists => ShowScenarioType::AccessLists,
        ShowExerciseType::MacAddressTable => ShowScenarioType::MacAddressTable,
    }
}

fn generate_raw(
    resolved: ShowScenarioType,
    rng: &mut Rng,
    difficulty: u8,
) -> Result<RawShowScenario, ShowError> {
    match resolved {
        ShowScenarioType::IpRoute => generate_ip_route_scenario(rng, difficulty),
        ShowScenarioType::SpanningTree => generate_spanning_tree_scenario(rng, difficulty),
        ShowScenarioType::InterfacesTrunk => generate_interfaces_trunk_scenario(rng, difficulty),
        ShowScenarioType::OspfNeighbor => generate_ospf_neighbor_scenario(rng, difficulty),
        ShowScenarioType::AccessLists => generate_access_lists_scenario(rng, difficulty),
        ShowScenarioType::MacAddressTable => generate_mac_address_table_scenario(rng, difficulty),
    }
}

pub fn build_solved_exercise(
    options: &ShowGenerationOptions,
    resolved_type: ShowScenarioType,
    raw: RawShowScenario,
    rng: &mut Rng,
) -> Result<SolvedShowExercise, ShowError> {
    if raw.output.is_empty() {
        return Err(ShowError(format!(
            "show generator \"{}\" produced empty output",
            resolved_type.as_str()
        )));
    }

    for &line in &raw.highlight_lines {
        if line < 1 || line > raw.output.len() {
            return Err(ShowError(format!(
                "show generator \"{}\" produced out-of-bounds highlightLine {} (output has {} lines)",
                resolved_type.as_str(),
                line,
                raw.output.len()
            )));
        }
    }

    let [d0, d1, d2] = raw.distractors;
    let tagged = [
        (raw.correct_answer, true),
        (d0, false),
        (d1, false),
        (d2, false),
    ];

    let unique_texts: HashSet<&str> = tagged.iter().map(|(text, _)| text.trim()).collect();
    if unique_texts.len() != 4 || unique_texts.contains("") {
        return Err(ShowError(format!(
            "show generator \"{}\" must produce 4 non-empty unique options",
            resolved_type.as_str()
        )));
    }

    let shuffled = rng.shuffle(&tagged);
    let mut iter = shuffled.into_iter();
    let s0 = iter
        .next()
        .ok_or_else(|| ShowError("shuffled options must contain exactly 4 entries".to_string()))?;
    let s1 = iter
        .next()
        .ok_or_else(|| ShowError("shuffled options must contain exactly 4 entries".to_string()))?;
    let s2 = iter
        .next()
        .ok_or_else(|| ShowError("shuffled options must contain exactly 4 entries".to_string()))?;
    let s3 = iter
        .next()
        .ok_or_else(|| ShowError("shuffled options must contain exactly 4 entries".to_string()))?;

    let ordered = [s0, s1, s2, s3];
    let correct_option_id = ordered
        .iter()
        .enumerate()
        .find_map(|(idx, (_, is_correct))| (*is_correct).then_some(SHOW_OPTION_IDS[idx]))
        .ok_or_else(|| ShowError("could not locate correct option after shuffle".to_string()))?;

    let [(t0, _), (t1, _), (t2, _), (t3, _)] = ordered;
    let option_tuple = [
        ShowOption {
            id: SHOW_OPTION_IDS[0],
            text: t0,
        },
        ShowOption {
            id: SHOW_OPTION_IDS[1],
            text: t1,
        },
        ShowOption {
            id: SHOW_OPTION_IDS[2],
            text: t2,
        },
        ShowOption {
            id: SHOW_OPTION_IDS[3],
            text: t3,
        },
    ];

    let exercise = ShowExercise {
        kind: options.kind,
        resolved_type,
        difficulty: options.difficulty,
        seed: options.seed.clone(),
        domain_id: raw.domain_id.to_string(),
        device_prompt: raw.device_prompt,
        command: raw.command,
        output: raw.output,
        context: raw.context,
        question: raw.question,
        options: option_tuple,
    };

    Ok(SolvedShowExercise {
        exercise,
        correct_option_id,
        explanation: raw.explanation,
        highlight_lines: raw.highlight_lines,
    })
}

pub fn solve_show_exercise(
    options: &ShowGenerationOptions,
) -> Result<SolvedShowExercise, ShowError> {
    let mut rng = create_rng(&format!(
        "show:{}:{}:{}",
        options.kind.as_str(),
        options.difficulty,
        options.seed
    ));
    let resolved_type = resolve_scenario_type(options.kind, &mut rng);
    let raw = generate_raw(resolved_type, &mut rng, options.difficulty)?;
    build_solved_exercise(options, resolved_type, raw, &mut rng)
}

pub fn generate_show_exercise(options: &ShowGenerationOptions) -> Result<ShowExercise, ShowError> {
    Ok(solve_show_exercise(options)?.exercise)
}

pub fn validate_show_answer(
    input: &ShowValidationInput,
) -> Result<ShowValidationResult, ShowError> {
    let solved = solve_show_exercise(&ShowGenerationOptions {
        kind: input.kind,
        difficulty: input.difficulty,
        seed: input.seed.clone(),
    })?;

    Ok(ShowValidationResult {
        correct: input.chosen == solved.correct_option_id,
        correct_option_id: solved.correct_option_id,
        resolved_type: solved.exercise.resolved_type,
        explanation: solved.explanation,
        highlight_lines: solved.highlight_lines,
    })
}
