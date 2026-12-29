use serde::{Deserialize, Serialize};

use crate::content::schema::{QuestionOption, QuestionType};
use crate::rng::Rng;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GeneratedQuestion {
    pub generator_id: String,
    pub topic_id: String,
    #[serde(rename = "type")]
    pub kind: QuestionType,
    pub stem: String,
    pub options: Vec<QuestionOption>,
    pub correct: Vec<String>,
    pub explanation: String,
    pub difficulty: u8,
    pub tags: Vec<String>,
}

pub struct GenerateContext<'a> {
    pub rng: &'a mut Rng,
    pub difficulty: u8,
    pub topic_id: &'a str,
    pub domain_id: &'a str,
}

pub trait QuestionGenerator {
    fn id(&self) -> &str;
    fn kind(&self) -> QuestionType;
    fn min_difficulty(&self) -> u8;
    fn max_difficulty(&self) -> u8;
    fn generate(&self, ctx: &mut GenerateContext<'_>) -> GeneratedQuestion;
}
