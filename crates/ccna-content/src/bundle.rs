use std::collections::BTreeMap;
use std::sync::OnceLock;

use ccna_core::content::{
    assert_valid_content, hash_content, ContentBundle, ContentValidationError,
};
use ccna_core::quizgen::{check_generators, DomainCoverageOptions, GeneratorCheckOptions};

use crate::generators::generators;

const CONTENT_BUNDLE_JSON: &str = include_str!("../assets/content-bundle.json");

static BUNDLE: OnceLock<ContentBundle> = OnceLock::new();
static CONTENT_HASH: OnceLock<String> = OnceLock::new();

/// Returns the embedded CC0 content bundle, lazily parsed once on first access.
pub fn bundle() -> &'static ContentBundle {
    BUNDLE.get_or_init(|| {
        serde_json::from_str(CONTENT_BUNDLE_JSON)
            .expect("embedded CC0 content-bundle.json must be valid JSON")
    })
}

/// Returns the deterministic canonical-JSON SHA-256 hex digest of the embedded bundle.
pub fn content_hash() -> &'static str {
    CONTENT_HASH.get_or_init(|| hash_content(bundle())).as_str()
}

/// Validates the embedded CC0 content bundle and all 28 registered generators
/// (including exam domain quota coverage), matching `packages/content/src/index.ts`.
pub fn validated_bundle() -> Result<&'static ContentBundle, ContentValidationError> {
    let b = bundle();
    assert_valid_content(b)?;

    let quota_by_domain: BTreeMap<String, usize> = b
        .domains
        .iter()
        .map(|d| (d.id.clone(), d.weight as usize))
        .collect();
    let options = GeneratorCheckOptions {
        domain_coverage: Some(DomainCoverageOptions {
            quota_by_domain,
            draws: None,
            scale: None,
        }),
        ..Default::default()
    };
    let generator_issues = check_generators(&b.topics, generators(), &options);
    if !generator_issues.is_empty() {
        return Err(ContentValidationError::new(generator_issues));
    }

    Ok(b)
}
