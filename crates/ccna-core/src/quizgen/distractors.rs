use std::collections::HashSet;

use thiserror::Error;

use crate::content::schema::QuestionOption;
use crate::rng::Rng;

#[derive(Debug, Clone, PartialEq, Eq, Error)]
pub enum QuizgenError {
    #[error("no option id for index {0}")]
    OptionIndexOutOfRange(usize),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BuiltQuestion {
    pub options: Vec<QuestionOption>,
    pub correct: Vec<String>,
}

const OPTION_IDS: [&str; 6] = ["a", "b", "c", "d", "e", "f"];

/// Letter id of the option at `index`; errors past the last supported option.
pub fn option_id_at(index: usize) -> Result<&'static str, QuizgenError> {
    OPTION_IDS
        .get(index)
        .copied()
        .ok_or(QuizgenError::OptionIndexOutOfRange(index))
}

pub fn build_options(
    rng: &mut Rng,
    correct: &[String],
    wrong: &[String],
    option_count: Option<usize>,
) -> Result<BuiltQuestion, QuizgenError> {
    let count = option_count.unwrap_or(4);
    let correct_set: HashSet<&str> = correct.iter().map(String::as_str).collect();

    // Preserve first-seen order matching JS `[...new Set(wrong)]`
    let mut seen_wrong = HashSet::<&str>::new();
    let mut candidates: Vec<String> = Vec::new();
    for text in wrong {
        if !text.is_empty()
            && !correct_set.contains(text.as_str())
            && seen_wrong.insert(text.as_str())
        {
            candidates.push(text.clone());
        }
    }

    let pick_count = count
        .saturating_sub(correct_set.len())
        .min(candidates.len());
    let chosen = rng
        .sample(&candidates, pick_count)
        .expect("pick_count <= candidates.len()");

    let mut combined = Vec::with_capacity(correct.len() + chosen.len());
    combined.extend(correct.iter().cloned());
    combined.extend(chosen);
    let values = rng.shuffle(&combined);

    let mut options = Vec::with_capacity(values.len());
    let mut correct_ids = Vec::new();
    for (index, text) in values.into_iter().enumerate() {
        let id = option_id_at(index)?.to_string();
        if correct_set.contains(text.as_str()) {
            correct_ids.push(id.clone());
        }
        options.push(QuestionOption { id, text });
    }

    Ok(BuiltQuestion {
        options,
        correct: correct_ids,
    })
}
