use std::collections::HashSet;

use super::issues::{
    find_duplicates, normalize_option_text, ContentValidationError, ValidationIssue,
};
use super::schema::{
    is_domain_id, is_option_id, is_slug, AuthoredCard, AuthoredQuestion, ContentBundle,
    ContentSource, Domain, QuestionType, Topic,
};

fn check_question_schema(
    question: &AuthoredQuestion,
    path: &str,
    issues: &mut Vec<ValidationIssue>,
) {
    if !is_slug(&question.id) {
        issues.push(ValidationIssue::new(
            format!("{path}.id"),
            format!("invalid question id \"{}\"", question.id),
        ));
    }
    if !is_slug(&question.topic_id) {
        issues.push(ValidationIssue::new(
            format!("{path}.topicId"),
            format!("invalid topic id \"{}\"", question.topic_id),
        ));
    }
    if question.stem.is_empty() {
        issues.push(ValidationIssue::new(
            format!("{path}.stem"),
            "question stem must not be empty",
        ));
    }
    if !(2..=6).contains(&question.options.len()) {
        issues.push(ValidationIssue::new(
            format!("{path}.options"),
            format!(
                "question must have between 2 and 6 options, found {}",
                question.options.len()
            ),
        ));
    }
    for (idx, option) in question.options.iter().enumerate() {
        if !is_option_id(&option.id) {
            issues.push(ValidationIssue::new(
                format!("{path}.options.{idx}.id"),
                "option ids must look like \"a\" or \"a1\"",
            ));
        }
        if option.text.is_empty() {
            issues.push(ValidationIssue::new(
                format!("{path}.options.{idx}.text"),
                "option text must not be empty",
            ));
        }
    }
    if question.correct.is_empty() {
        issues.push(ValidationIssue::new(
            format!("{path}.correct"),
            "correct must contain at least one option id",
        ));
    }
    for (idx, id) in question.correct.iter().enumerate() {
        if !is_option_id(id) {
            issues.push(ValidationIssue::new(
                format!("{path}.correct.{idx}"),
                "option ids must look like \"a\" or \"a1\"",
            ));
        }
    }
    if !(1..=5).contains(&question.difficulty) {
        issues.push(ValidationIssue::new(
            format!("{path}.difficulty"),
            format!(
                "difficulty must be between 1 and 5, got {}",
                question.difficulty
            ),
        ));
    }
    for (idx, tag) in question.tags.iter().enumerate() {
        if tag.is_empty() {
            issues.push(ValidationIssue::new(
                format!("{path}.tags.{idx}"),
                "tag must not be empty",
            ));
        }
    }
    if question.source != ContentSource::Original {
        issues.push(ValidationIssue::new(
            format!("{path}.source"),
            "committed content must have source \"original\"",
        ));
    }
}

fn check_question(question: &AuthoredQuestion, path: &str, issues: &mut Vec<ValidationIssue>) {
    check_question_schema(question, path, issues);

    if question.explanation.trim().is_empty() {
        issues.push(ValidationIssue::new(
            format!("{path}.explanation"),
            "every question must explain why the answer is correct",
        ));
    }

    let option_ids: Vec<&str> = question.options.iter().map(|o| o.id.as_str()).collect();
    let option_id_set: HashSet<&str> = option_ids.iter().copied().collect();

    for duplicate in find_duplicates(&option_ids) {
        issues.push(ValidationIssue::new(
            format!("{path}.options"),
            format!("duplicate option id \"{duplicate}\""),
        ));
    }

    let normalized_texts: Vec<String> = question
        .options
        .iter()
        .map(|o| normalize_option_text(&o.text))
        .collect();
    for duplicate in find_duplicates(&normalized_texts) {
        issues.push(ValidationIssue::new(
            format!("{path}.options"),
            format!("duplicate option text \"{duplicate}\""),
        ));
    }

    if !find_duplicates(&question.correct).is_empty() {
        issues.push(ValidationIssue::new(
            format!("{path}.correct"),
            "the correct answer list has repeated ids",
        ));
    }

    for id in &question.correct {
        if !option_id_set.contains(id.as_str()) {
            issues.push(ValidationIssue::new(
                format!("{path}.correct"),
                format!("\"{id}\" is listed as correct but no such option exists"),
            ));
        }
    }

    match question.kind {
        QuestionType::Single => {
            if question.correct.len() != 1 {
                issues.push(ValidationIssue::new(
                    format!("{path}.correct"),
                    format!(
                        "a \"single\" question needs exactly 1 correct option, found {}",
                        question.correct.len()
                    ),
                ));
            }
        }
        QuestionType::Multi => {
            if question.correct.len() < 2 {
                issues.push(ValidationIssue::new(
                    format!("{path}.correct"),
                    format!(
                        "a \"multi\" question needs at least 2 correct options, found {}",
                        question.correct.len()
                    ),
                ));
            }
        }
        QuestionType::Ordered => {
            if question.correct.len() != option_ids.len() {
                issues.push(ValidationIssue::new(
                    format!("{path}.correct"),
                    format!(
                        "an \"ordered\" question must list every option exactly once ({} expected, {} found)",
                        option_ids.len(),
                        question.correct.len()
                    ),
                ));
            }
        }
    }
}

fn check_domains(domains: &[Domain], issues: &mut Vec<ValidationIssue>) {
    for (idx, domain) in domains.iter().enumerate() {
        let path = format!("domains.{idx}");
        if !is_domain_id(&domain.id) {
            issues.push(ValidationIssue::new(
                format!("{path}.id"),
                "domain ids must look like \"1.0\"",
            ));
        }
        if domain.name.is_empty() {
            issues.push(ValidationIssue::new(
                format!("{path}.name"),
                "domain name must not be empty",
            ));
        }
        if domain.weight == 0 || domain.weight > 100 {
            issues.push(ValidationIssue::new(
                format!("{path}.weight"),
                format!(
                    "domain weight must be between 1 and 100, got {}",
                    domain.weight
                ),
            ));
        }
        if domain.order == 0 {
            issues.push(ValidationIssue::new(
                format!("{path}.order"),
                "domain order must be positive",
            ));
        }
        if domain.objectives.is_empty() {
            issues.push(ValidationIssue::new(
                format!("{path}.objectives"),
                "domain must list at least one objective",
            ));
        }
        for (obj_idx, objective) in domain.objectives.iter().enumerate() {
            if objective.is_empty() {
                issues.push(ValidationIssue::new(
                    format!("{path}.objectives.{obj_idx}"),
                    "objective must not be empty",
                ));
            }
        }
    }

    let domain_ids: Vec<&str> = domains.iter().map(|d| d.id.as_str()).collect();
    for duplicate in find_duplicates(&domain_ids) {
        issues.push(ValidationIssue::new(
            "domains",
            format!("duplicate domain id \"{duplicate}\""),
        ));
    }

    let domain_orders: Vec<u32> = domains.iter().map(|d| d.order).collect();
    for duplicate in find_duplicates(&domain_orders) {
        issues.push(ValidationIssue::new(
            "domains",
            format!("duplicate domain order \"{duplicate}\""),
        ));
    }

    let total: u32 = domains.iter().map(|d| d.weight).sum();
    if total != 100 {
        issues.push(ValidationIssue::new(
            "domains",
            format!("exam domain weights must add up to 100, got {total}"),
        ));
    }

    if domains.len() != 6 {
        issues.push(ValidationIssue::new(
            "domains",
            format!(
                "the 200-301 blueprint has 6 domains, found {}",
                domains.len()
            ),
        ));
    }
}

fn check_topics(topics: &[Topic], domains: &[Domain], issues: &mut Vec<ValidationIssue>) {
    let domain_ids: HashSet<&str> = domains.iter().map(|d| d.id.as_str()).collect();

    let topic_ids: Vec<&str> = topics.iter().map(|t| t.id.as_str()).collect();
    for duplicate in find_duplicates(&topic_ids) {
        issues.push(ValidationIssue::new(
            "topics",
            format!("duplicate topic id \"{duplicate}\""),
        ));
    }

    for topic in topics {
        let path = format!("topics.{}", topic.id);

        if !is_slug(&topic.id) {
            issues.push(ValidationIssue::new(
                format!("{path}.id"),
                format!("invalid topic id \"{}\"", topic.id),
            ));
        }
        if !is_domain_id(&topic.domain_id) {
            issues.push(ValidationIssue::new(
                format!("{path}.domainId"),
                "domain ids must look like \"1.0\"",
            ));
        }
        if topic.name.is_empty() {
            issues.push(ValidationIssue::new(
                format!("{path}.name"),
                "topic name must not be empty",
            ));
        }
        if topic.note.is_empty() {
            issues.push(ValidationIssue::new(
                format!("{path}.note"),
                "topic note must not be empty",
            ));
        }
        for (idx, objective) in topic.objectives.iter().enumerate() {
            if objective.is_empty() {
                issues.push(ValidationIssue::new(
                    format!("{path}.objectives.{idx}"),
                    "objective must not be empty",
                ));
            }
        }
        for (idx, generator_id) in topic.generator_ids.iter().enumerate() {
            if generator_id.is_empty() {
                issues.push(ValidationIssue::new(
                    format!("{path}.generatorIds.{idx}"),
                    "generator id must not be empty",
                ));
            }
        }

        if !domain_ids.contains(topic.domain_id.as_str()) {
            issues.push(ValidationIssue::new(
                format!("{path}.domainId"),
                format!("\"{}\" is not a known domain", topic.domain_id),
            ));
        }

        if topic.generator_ids.is_empty() && topic.note.trim().is_empty() {
            issues.push(ValidationIssue::new(
                format!("{path}.note"),
                "a topic needs either a note or at least one registered generator",
            ));
        }
    }
}

fn check_questions(
    questions: &[AuthoredQuestion],
    topics: &[Topic],
    issues: &mut Vec<ValidationIssue>,
) {
    let topic_ids: HashSet<&str> = topics.iter().map(|t| t.id.as_str()).collect();

    let question_ids: Vec<&str> = questions.iter().map(|q| q.id.as_str()).collect();
    for duplicate in find_duplicates(&question_ids) {
        issues.push(ValidationIssue::new(
            "questions",
            format!("duplicate question id \"{duplicate}\""),
        ));
    }

    for question in questions {
        let path = format!("questions.{}", question.id);

        if !topic_ids.contains(question.topic_id.as_str()) {
            issues.push(ValidationIssue::new(
                format!("{path}.topicId"),
                format!("\"{}\" is not a known topic", question.topic_id),
            ));
        }

        check_question(question, &path, issues);
    }
}

fn check_cards(cards: &[AuthoredCard], topics: &[Topic], issues: &mut Vec<ValidationIssue>) {
    let topic_ids: HashSet<&str> = topics.iter().map(|t| t.id.as_str()).collect();

    let card_ids: Vec<&str> = cards.iter().map(|c| c.id.as_str()).collect();
    for duplicate in find_duplicates(&card_ids) {
        issues.push(ValidationIssue::new(
            "cards",
            format!("duplicate card id \"{duplicate}\""),
        ));
    }

    for card in cards {
        let path = format!("cards.{}", card.id);

        if !is_slug(&card.id) {
            issues.push(ValidationIssue::new(
                format!("{path}.id"),
                format!("invalid card id \"{}\"", card.id),
            ));
        }
        if !is_slug(&card.topic_id) {
            issues.push(ValidationIssue::new(
                format!("{path}.topicId"),
                format!("invalid topic id \"{}\"", card.topic_id),
            ));
        }
        if card.front.is_empty() {
            issues.push(ValidationIssue::new(
                format!("{path}.front"),
                "a card must have a front",
            ));
        }
        if let Some(hint) = &card.hint {
            if hint.is_empty() {
                issues.push(ValidationIssue::new(
                    format!("{path}.hint"),
                    "card hint must not be empty when present",
                ));
            }
        }
        if card.source != ContentSource::Original {
            issues.push(ValidationIssue::new(
                format!("{path}.source"),
                "committed content must have source \"original\"",
            ));
        }

        if !topic_ids.contains(card.topic_id.as_str()) {
            issues.push(ValidationIssue::new(
                format!("{path}.topicId"),
                format!("\"{}\" is not a known topic", card.topic_id),
            ));
        }

        if card.back.trim().is_empty() {
            issues.push(ValidationIssue::new(
                format!("{path}.back"),
                "a card must have an answer",
            ));
        }
    }
}

fn check_generator_registration(topics: &[Topic], issues: &mut Vec<ValidationIssue>) {
    let all_generators: Vec<&str> = topics
        .iter()
        .flat_map(|t| t.generator_ids.iter().map(String::as_str))
        .collect();
    for duplicate in find_duplicates(&all_generators) {
        issues.push(ValidationIssue::new(
            "topics",
            format!("generator \"{duplicate}\" is registered by more than one topic"),
        ));
    }
}

pub fn check_content_bundle(bundle: &ContentBundle) -> Vec<ValidationIssue> {
    let mut issues = Vec::new();
    check_domains(&bundle.domains, &mut issues);
    check_topics(&bundle.topics, &bundle.domains, &mut issues);
    check_questions(&bundle.questions, &bundle.topics, &mut issues);
    check_cards(&bundle.cards, &bundle.topics, &mut issues);
    check_generator_registration(&bundle.topics, &mut issues);
    issues
}

pub fn assert_valid_content(bundle: &ContentBundle) -> Result<(), ContentValidationError> {
    let issues = check_content_bundle(bundle);
    if issues.is_empty() {
        Ok(())
    } else {
        Err(ContentValidationError::new(issues))
    }
}
