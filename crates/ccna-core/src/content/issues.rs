use std::collections::HashSet;
use std::fmt;
use std::hash::Hash;

use serde::{Deserialize, Serialize};
use thiserror::Error;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ValidationIssue {
    pub path: String,
    pub message: String,
}

impl ValidationIssue {
    pub fn new(path: impl Into<String>, message: impl Into<String>) -> Self {
        Self {
            path: path.into(),
            message: message.into(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Error)]
pub struct ContentValidationError {
    pub issues: Vec<ValidationIssue>,
}

impl ContentValidationError {
    pub fn new(issues: Vec<ValidationIssue>) -> Self {
        Self { issues }
    }
}

impl fmt::Display for ContentValidationError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let noun = if self.issues.len() == 1 {
            "issue"
        } else {
            "issues"
        };
        writeln!(f, "Invalid content ({} {noun}):", self.issues.len())?;
        for (idx, issue) in self.issues.iter().enumerate() {
            if idx + 1 == self.issues.len() {
                write!(f, "  - {}: {}", issue.path, issue.message)?;
            } else {
                writeln!(f, "  - {}: {}", issue.path, issue.message)?;
            }
        }
        Ok(())
    }
}

pub fn find_duplicates<T: Eq + Hash + Clone>(values: &[T]) -> Vec<T> {
    let mut seen = HashSet::with_capacity(values.len());
    let mut dup_seen = HashSet::new();
    let mut duplicates = Vec::new();
    for value in values {
        if !seen.insert(value) && dup_seen.insert(value) {
            duplicates.push(value.clone());
        }
    }
    duplicates
}

pub fn normalize_option_text(text: &str) -> String {
    text.split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .to_lowercase()
}
