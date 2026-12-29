use std::io::{self, Write};

use serde::Serialize;
use serde_json::Value;
use sha2::{Digest, Sha256};

use super::schema::{
    AuthoredCard, AuthoredQuestion, ContentBundle, ContentSource, Domain, QuestionOption,
    QuestionType, Topic,
};

struct Sha256Writer(Sha256);

impl Write for Sha256Writer {
    fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
        self.0.update(buf);
        Ok(buf.len())
    }

    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}

fn digest_hex(hasher: Sha256) -> String {
    let bytes = hasher.finalize();
    let mut out = String::with_capacity(64);
    for byte in bytes {
        use std::fmt::Write as _;
        let _ = write!(&mut out, "{byte:02x}");
    }
    out
}

/// Canonical wrapper structs with fields declared in strict ascending JSON key order
/// so `serde_json::to_writer` streams canonical compact JSON directly into SHA-256
/// with zero intermediate `serde_json::Value` allocations.
#[derive(Serialize)]
struct CanonicalOption<'a> {
    id: &'a str,
    text: &'a str,
}

#[derive(Serialize)]
struct CanonicalDomain<'a> {
    id: &'a str,
    name: &'a str,
    objectives: &'a [String],
    order: u32,
    weight: u32,
}

#[derive(Serialize)]
struct CanonicalTopic<'a> {
    #[serde(rename = "domainId")]
    domain_id: &'a str,
    #[serde(rename = "generatorIds")]
    generator_ids: &'a [String],
    id: &'a str,
    name: &'a str,
    note: &'a str,
    objectives: &'a [String],
}

#[derive(Serialize)]
struct CanonicalQuestion<'a> {
    correct: &'a [String],
    difficulty: u8,
    explanation: &'a str,
    id: &'a str,
    options: Vec<CanonicalOption<'a>>,
    source: ContentSource,
    stem: &'a str,
    tags: &'a [String],
    #[serde(rename = "topicId")]
    topic_id: &'a str,
    #[serde(rename = "type")]
    kind: QuestionType,
}

#[derive(Serialize)]
struct CanonicalCard<'a> {
    back: &'a str,
    front: &'a str,
    #[serde(skip_serializing_if = "Option::is_none")]
    hint: Option<&'a str>,
    id: &'a str,
    source: ContentSource,
    #[serde(rename = "topicId")]
    topic_id: &'a str,
}

#[derive(Serialize)]
struct CanonicalBundle<'a> {
    cards: Vec<CanonicalCard<'a>>,
    domains: Vec<CanonicalDomain<'a>>,
    questions: Vec<CanonicalQuestion<'a>>,
    topics: Vec<CanonicalTopic<'a>>,
}

impl<'a> From<&'a QuestionOption> for CanonicalOption<'a> {
    fn from(o: &'a QuestionOption) -> Self {
        Self {
            id: &o.id,
            text: &o.text,
        }
    }
}

impl<'a> From<&'a Domain> for CanonicalDomain<'a> {
    fn from(d: &'a Domain) -> Self {
        Self {
            id: &d.id,
            name: &d.name,
            objectives: &d.objectives,
            order: d.order,
            weight: d.weight,
        }
    }
}

impl<'a> From<&'a Topic> for CanonicalTopic<'a> {
    fn from(t: &'a Topic) -> Self {
        Self {
            domain_id: &t.domain_id,
            generator_ids: &t.generator_ids,
            id: &t.id,
            name: &t.name,
            note: &t.note,
            objectives: &t.objectives,
        }
    }
}

impl<'a> From<&'a AuthoredQuestion> for CanonicalQuestion<'a> {
    fn from(q: &'a AuthoredQuestion) -> Self {
        Self {
            correct: &q.correct,
            difficulty: q.difficulty,
            explanation: &q.explanation,
            id: &q.id,
            options: q.options.iter().map(CanonicalOption::from).collect(),
            source: q.source,
            stem: &q.stem,
            tags: &q.tags,
            topic_id: &q.topic_id,
            kind: q.kind,
        }
    }
}

impl<'a> From<&'a AuthoredCard> for CanonicalCard<'a> {
    fn from(c: &'a AuthoredCard) -> Self {
        Self {
            back: &c.back,
            front: &c.front,
            hint: c.hint.as_deref(),
            id: &c.id,
            source: c.source,
            topic_id: &c.topic_id,
        }
    }
}

impl<'a> From<&'a ContentBundle> for CanonicalBundle<'a> {
    fn from(b: &'a ContentBundle) -> Self {
        Self {
            cards: b.cards.iter().map(CanonicalCard::from).collect(),
            domains: b.domains.iter().map(CanonicalDomain::from).collect(),
            questions: b.questions.iter().map(CanonicalQuestion::from).collect(),
            topics: b.topics.iter().map(CanonicalTopic::from).collect(),
        }
    }
}

/// Computes the deterministic canonical-JSON SHA-256 hex digest matching
/// `packages/shared/src/content/hash.ts`.
pub fn hash_content(bundle: &ContentBundle) -> String {
    let canonical = CanonicalBundle::from(bundle);
    let mut writer = Sha256Writer(Sha256::new());
    serde_json::to_writer(&mut writer, &canonical)
        .expect("serializing ContentBundle into Sha256Writer cannot fail");
    digest_hex(writer.0)
}

fn write_canonical_value<W: Write>(value: &Value, writer: &mut W) -> io::Result<()> {
    match value {
        Value::Null | Value::Bool(_) | Value::Number(_) | Value::String(_) => {
            serde_json::to_writer(writer, value).map_err(io::Error::other)
        }
        Value::Array(items) => {
            writer.write_all(b"[")?;
            for (idx, item) in items.iter().enumerate() {
                if idx > 0 {
                    writer.write_all(b",")?;
                }
                write_canonical_value(item, writer)?;
            }
            writer.write_all(b"]")
        }
        Value::Object(map) => {
            let mut entries: Vec<(&String, &Value)> = map.iter().collect();
            entries.sort_by_key(|(a, _)| *a);
            writer.write_all(b"{")?;
            for (idx, (key, val)) in entries.iter().enumerate() {
                if idx > 0 {
                    writer.write_all(b",")?;
                }
                serde_json::to_writer(&mut *writer, key).map_err(io::Error::other)?;
                writer.write_all(b":")?;
                write_canonical_value(val, writer)?;
            }
            writer.write_all(b"}")
        }
    }
}

/// Serializes any `serde_json::Value` to compact canonical JSON with recursively sorted keys.
pub fn canonical_json_value(value: &Value) -> String {
    let mut buf = Vec::new();
    write_canonical_value(value, &mut buf).expect("writing canonical JSON to Vec<u8> cannot fail");
    String::from_utf8(buf).expect("canonical JSON is valid UTF-8")
}

/// Computes the lowercase hex SHA-256 digest of a `serde_json::Value`'s canonical JSON.
pub fn hash_json_value(value: &Value) -> String {
    let mut writer = Sha256Writer(Sha256::new());
    write_canonical_value(value, &mut writer)
        .expect("writing canonical JSON to Sha256Writer cannot fail");
    digest_hex(writer.0)
}
