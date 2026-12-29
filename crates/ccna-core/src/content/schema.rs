use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum QuestionType {
    Single,
    Multi,
    Ordered,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ContentSource {
    Original,
    Imported,
    Custom,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QuestionOption {
    pub id: String,
    pub text: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Domain {
    pub id: String,
    pub name: String,
    pub weight: u32,
    pub order: u32,
    pub objectives: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Topic {
    pub id: String,
    pub domain_id: String,
    pub name: String,
    pub objectives: Vec<String>,
    pub note: String,
    pub generator_ids: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuthoredQuestion {
    pub id: String,
    pub topic_id: String,
    #[serde(rename = "type")]
    pub kind: QuestionType,
    pub stem: String,
    pub options: Vec<QuestionOption>,
    pub correct: Vec<String>,
    pub explanation: String,
    pub difficulty: u8,
    pub tags: Vec<String>,
    pub source: ContentSource,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuthoredCard {
    pub id: String,
    pub topic_id: String,
    pub front: String,
    pub back: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub hint: Option<String>,
    pub source: ContentSource,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ContentBundle {
    pub domains: Vec<Domain>,
    pub topics: Vec<Topic>,
    pub questions: Vec<AuthoredQuestion>,
    pub cards: Vec<AuthoredCard>,
}

/// Matches `/^[a-z][0-9]?$/` (e.g. `"a"`, `"a1"`).
pub fn is_option_id(s: &str) -> bool {
    let bytes = s.as_bytes();
    match bytes {
        [a] => a.is_ascii_lowercase(),
        [a, b] => a.is_ascii_lowercase() && b.is_ascii_digit(),
        _ => false,
    }
}

/// Matches `/^[0-9]\.[0-9]$/` (e.g. `"1.0"`).
pub fn is_domain_id(s: &str) -> bool {
    let bytes = s.as_bytes();
    matches!(bytes, [a, b'.', c] if a.is_ascii_digit() && c.is_ascii_digit())
}

/// Matches `/^[a-z0-9]+(-[a-z0-9]+)*$/` (e.g. `"d1-osi-tcpip"`).
pub fn is_slug(s: &str) -> bool {
    !s.is_empty()
        && s.split('-').all(|segment| {
            !segment.is_empty()
                && segment
                    .bytes()
                    .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit())
        })
}
