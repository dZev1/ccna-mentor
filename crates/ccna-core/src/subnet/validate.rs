use crate::ipv6::parse_ipv6;

use super::solve::{solve, SubnetError};
use super::types::{SubnetExerciseType, SubnetInput, ValidateResult};

fn strip_slash(text: &str) -> &str {
    text.strip_prefix('/').unwrap_or(text)
}

fn strip_prefix(text: &str) -> &str {
    match text.find('/') {
        Some(idx) => &text[..idx],
        None => text,
    }
}

fn ipv6_equal(left: &str, right: &str) -> bool {
    match (
        parse_ipv6(strip_prefix(left)),
        parse_ipv6(strip_prefix(right)),
    ) {
        (Ok(a), Ok(b)) => a == b,
        _ => false,
    }
}

fn ipv4_address_equal(left: &str, right: &str) -> bool {
    strip_prefix(left) == strip_prefix(right)
}

fn answers_match(kind: SubnetExerciseType, given: &str, expected: &str) -> bool {
    let given_text = given.trim();
    let expected_text = expected.trim();

    match kind {
        SubnetExerciseType::Ipv6Split64
        | SubnetExerciseType::Ipv6Eui64
        | SubnetExerciseType::Ipv6LinkLocal => ipv6_equal(given_text, expected_text),
        SubnetExerciseType::PrefixFromMask | SubnetExerciseType::MaskFromPrefix => {
            strip_slash(given_text) == strip_slash(expected_text)
        }
        SubnetExerciseType::NetworkAddress
        | SubnetExerciseType::BroadcastAddress
        | SubnetExerciseType::FirstUsable
        | SubnetExerciseType::LastUsable => ipv4_address_equal(given_text, expected_text),
        _ => given_text == expected_text,
    }
}

pub fn validate_answer(
    kind: SubnetExerciseType,
    input: &SubnetInput,
    given: &str,
) -> Result<ValidateResult, SubnetError> {
    let solved = solve(kind, input)?;
    let correct = answers_match(kind, given, &solved.answer);
    Ok(ValidateResult {
        correct,
        expected: solved.answer,
        explanation: solved.explanation,
    })
}
