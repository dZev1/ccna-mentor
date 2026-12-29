use std::collections::HashSet;
use std::sync::OnceLock;

use ccna_core::content::{Domain, Topic, ValidationIssue};
use regex::Regex;

use crate::types::{LabCatalogEntry, LabKind, NetSimLabSpec};

const EMBEDDED_LABS_JSON: &str = include_str!("../assets/labs-catalog.json");

static LAB_CATALOG: OnceLock<Vec<NetSimLabSpec>> = OnceLock::new();
static CTF_REDUNDANT_PATTERNS: OnceLock<Vec<Regex>> = OnceLock::new();

fn ctf_redundant_patterns() -> &'static [Regex] {
    CTF_REDUNDANT_PATTERNS.get_or_init(|| {
        vec![
            Regex::new(
                r"(?i)\b(?:no|zero|without)\s+(?:hints?|clues?|addressing\s+(?:table|docs?|documentation|notes?))\b",
            )
            .expect("valid CTF redundant pattern 1"),
            Regex::new(
                r"(?i)\b(?:diagnose|investigate|troubleshoot|solve|triage)\b[^.?!]*\bblind(?:ly)?\b",
            )
            .expect("valid CTF redundant pattern 2"),
            Regex::new(r"(?i)\bblind\s+(?:incident|mode|troubleshooting)\b")
                .expect("valid CTF redundant pattern 3"),
            Regex::new(r"(?i)\bcapture\s+the\s+flag\b")
                .expect("valid CTF redundant pattern 4"),
        ]
    })
}

fn is_valid_ctf_flag(flag: &str) -> bool {
    let Some(inner) = flag.strip_prefix("CTF{").and_then(|s| s.strip_suffix('}')) else {
        return false;
    };
    !inner.is_empty()
        && inner
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_')
}

pub fn lab_catalog() -> &'static [NetSimLabSpec] {
    LAB_CATALOG.get_or_init(|| {
        serde_json::from_str(EMBEDDED_LABS_JSON)
            .expect("embedded assets/labs-catalog.json must be valid NetSimLabSpec[]")
    })
}

pub fn find_lab(id: &str) -> Option<&'static NetSimLabSpec> {
    lab_catalog().iter().find(|lab| lab.id == id)
}

pub fn catalog_entries() -> Vec<LabCatalogEntry> {
    lab_catalog()
        .iter()
        .map(|lab| LabCatalogEntry {
            id: lab.id.clone(),
            title: lab.title.clone(),
            kind: lab.kind,
            difficulty: lab.difficulty,
            domains: lab.domains.clone(),
            topics: lab.topics.clone(),
            summary: lab.summary.clone(),
            device_count: lab.devices.len(),
            incident_code: lab.ctf.as_ref().map(|c| c.incident_code.clone()),
        })
        .collect()
}

pub fn check_labs_catalog(
    labs: &[NetSimLabSpec],
    domains: &[Domain],
    topics: &[Topic],
) -> Vec<ValidationIssue> {
    let mut issues = Vec::new();
    let known_domains: HashSet<&str> = domains.iter().map(|d| d.id.as_str()).collect();
    let known_topics: HashSet<&str> = topics.iter().map(|t| t.id.as_str()).collect();
    let mut seen_ids: HashSet<&str> = HashSet::new();

    for lab in labs {
        if !seen_ids.insert(lab.id.as_str()) {
            issues.push(ValidationIssue::new(
                format!("labs.{}", lab.id),
                "duplicate lab id",
            ));
        }
        for d in &lab.domains {
            if !known_domains.contains(d.as_str()) {
                issues.push(ValidationIssue::new(
                    format!("labs.{}.domains", lab.id),
                    format!("unknown domain \"{d}\""),
                ));
            }
        }
        for t in &lab.topics {
            if !known_topics.contains(t.as_str()) {
                issues.push(ValidationIssue::new(
                    format!("labs.{}.topics", lab.id),
                    format!("unknown topic \"{t}\""),
                ));
            }
        }
        if lab.devices.is_empty() {
            issues.push(ValidationIssue::new(
                format!("labs.{}.devices", lab.id),
                "lab must have at least one device",
            ));
        }

        let device_ids: HashSet<&str> = lab.devices.iter().map(|d| d.id.as_str()).collect();
        for link in &lab.links {
            if !device_ids.contains(link.a.device.as_str()) {
                issues.push(ValidationIssue::new(
                    format!("labs.{}.links.{}.a.device", lab.id, link.id),
                    format!("unknown device \"{}\"", link.a.device),
                ));
            }
            if !device_ids.contains(link.b.device.as_str()) {
                issues.push(ValidationIssue::new(
                    format!("labs.{}.links.{}.b.device", lab.id, link.id),
                    format!("unknown device \"{}\"", link.b.device),
                ));
            }
        }
        for device_id in lab.solution.keys() {
            if !device_ids.contains(device_id.as_str()) {
                issues.push(ValidationIssue::new(
                    format!("labs.{}.solution.{device_id}", lab.id),
                    format!("solution references unknown device \"{device_id}\""),
                ));
            }
        }

        if lab.kind == LabKind::Ctf {
            match &lab.ctf {
                None => {
                    issues.push(ValidationIssue::new(
                        format!("labs.{}.ctf", lab.id),
                        "CTF lab must define ctf metadata",
                    ));
                }
                Some(ctf) => {
                    if ctf.incident_code.trim().is_empty() {
                        issues.push(ValidationIssue::new(
                            format!("labs.{}.ctf.incidentCode", lab.id),
                            "CTF lab incidentCode must be non-empty",
                        ));
                    }
                    if !is_valid_ctf_flag(&ctf.flag) {
                        issues.push(ValidationIssue::new(
                            format!("labs.{}.ctf.flag", lab.id),
                            format!(
                                "CTF lab flag \"{}\" must match /^CTF\\{{[a-z0-9_]+\\}}$/",
                                ctf.flag
                            ),
                        ));
                    }
                }
            }
            if !lab.hints.is_empty() {
                issues.push(ValidationIssue::new(
                    format!("labs.{}.hints", lab.id),
                    "CTF lab must not include hints",
                ));
            }
            if lab.addressing_table.is_some() {
                issues.push(ValidationIssue::new(
                    format!("labs.{}.addressingTable", lab.id),
                    "CTF lab must not include an addressingTable",
                ));
            }
            if lab.checks.is_empty() {
                issues.push(ValidationIssue::new(
                    format!("labs.{}.checks", lab.id),
                    "CTF lab must define at least one functional check",
                ));
            }
            for (field, text) in [("summary", &lab.summary), ("scenario", &lab.scenario)] {
                for pattern in ctf_redundant_patterns() {
                    if let Some(m) = pattern.find(text) {
                        issues.push(ValidationIssue::new(
                            format!("labs.{}.{field}", lab.id),
                            format!(
                                "CTF lab {field} repeats blind-mode boilerplate (\"{}\"); the CTF badge already conveys no hints or addressing table, so describe only the incident symptom and goal",
                                m.as_str()
                            ),
                        ));
                        break;
                    }
                }
            }
        }
    }

    issues
}
