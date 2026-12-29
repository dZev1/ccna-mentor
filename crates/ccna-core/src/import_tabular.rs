use std::collections::HashMap;

use serde::{Deserialize, Serialize};
use thiserror::Error;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ImportFormat {
    Csv,
    Tsv,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ParsedCard {
    pub front: String,
    pub back: String,
    pub hint: Option<String>,
    pub topic_id: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ParseResult {
    pub cards: Vec<ParsedCard>,
    pub skipped: usize,
}

#[derive(Debug, Clone, PartialEq, Eq, Error)]
pub enum ImportError {
    #[error("missing required column \"{column}\" (found: {found})")]
    MissingRequiredColumn { column: &'static str, found: String },
}

const REQUIRED_COLUMNS: [&str; 2] = ["front", "back"];

fn parse_rows(text: &str, delimiter: char) -> Vec<Vec<String>> {
    let chars: Vec<char> = text.chars().collect();
    let mut rows: Vec<Vec<String>> = Vec::new();
    let mut cells: Vec<String> = Vec::new();
    let mut current = String::new();
    let mut quoted = false;

    let push_cell = |cells: &mut Vec<String>, current: &mut String| {
        cells.push(current.trim().to_string());
        current.clear();
    };

    let push_row = |rows: &mut Vec<Vec<String>>, cells: &mut Vec<String>, current: &mut String| {
        push_cell(cells, current);
        if cells.iter().any(|cell| !cell.is_empty()) {
            rows.push(std::mem::take(cells));
        } else {
            cells.clear();
        }
    };

    let mut i = 0;
    while i < chars.len() {
        let ch = chars[i];
        if quoted {
            if ch == '"' {
                if chars.get(i + 1) == Some(&'"') {
                    current.push('"');
                    i += 2;
                    continue;
                }
                quoted = false;
            } else {
                current.push(ch);
            }
            i += 1;
            continue;
        }

        if ch == '"' {
            quoted = true;
        } else if ch == delimiter {
            push_cell(&mut cells, &mut current);
        } else if ch == '\r' && chars.get(i + 1) == Some(&'\n') {
            push_row(&mut rows, &mut cells, &mut current);
            i += 2;
            continue;
        } else if ch == '\n' || ch == '\r' {
            push_row(&mut rows, &mut cells, &mut current);
        } else {
            current.push(ch);
        }
        i += 1;
    }

    if !current.is_empty() || !cells.is_empty() {
        push_row(&mut rows, &mut cells, &mut current);
    }

    rows
}

pub fn parse_tabular(text: &str, format: ImportFormat) -> Result<ParseResult, ImportError> {
    let delimiter = match format {
        ImportFormat::Csv => ',',
        ImportFormat::Tsv => '\t',
    };
    let rows = parse_rows(text, delimiter);
    if rows.is_empty() {
        return Ok(ParseResult {
            cards: Vec::new(),
            skipped: 0,
        });
    }

    let header: Vec<String> = rows[0].iter().map(|c| c.to_lowercase()).collect();
    let mut col_index: HashMap<&str, usize> = HashMap::with_capacity(header.len());
    for (idx, cell) in header.iter().enumerate() {
        col_index.insert(cell.as_str(), idx);
    }

    for required in REQUIRED_COLUMNS {
        if !col_index.contains_key(required) {
            let found = if header.is_empty() {
                "none".to_string()
            } else {
                header.join(", ")
            };
            return Err(ImportError::MissingRequiredColumn {
                column: required,
                found,
            });
        }
    }

    let front_col = col_index["front"];
    let back_col = col_index["back"];
    let hint_col = col_index.get("hint").copied();
    let topic_col = col_index.get("topic").copied();

    let mut cards = Vec::new();
    let mut skipped = 0usize;

    for cells in &rows[1..] {
        let front = cells.get(front_col).map(|s| s.trim()).unwrap_or("");
        let back = cells.get(back_col).map(|s| s.trim()).unwrap_or("");
        if front.is_empty() || back.is_empty() {
            skipped += 1;
            continue;
        }

        let hint = hint_col
            .and_then(|idx| cells.get(idx))
            .map(|s| s.trim())
            .filter(|s| !s.is_empty())
            .map(str::to_string);
        let topic_id = topic_col
            .and_then(|idx| cells.get(idx))
            .map(|s| s.trim())
            .filter(|s| !s.is_empty())
            .map(str::to_string);

        cards.push(ParsedCard {
            front: front.to_string(),
            back: back.to_string(),
            hint,
            topic_id,
        });
    }

    Ok(ParseResult { cards, skipped })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_csv_with_quotes_hints_and_multiline() {
        let result = parse_tabular(
            "front,back,hint\n¿Qué es OSI?,\"Modelo de 7 capas\",\"7 capas, referencia\"\nSimple,Respuesta,",
            ImportFormat::Csv,
        )
        .unwrap();
        assert_eq!(result.cards.len(), 2);
        assert_eq!(
            result.cards[0],
            ParsedCard {
                front: "¿Qué es OSI?".to_string(),
                back: "Modelo de 7 capas".to_string(),
                hint: Some("7 capas, referencia".to_string()),
                topic_id: None,
            }
        );
        assert_eq!(result.cards[1].hint, None);

        let multiline =
            parse_tabular("front,back\n\"line1\nline2\",answer", ImportFormat::Csv).unwrap();
        assert_eq!(multiline.skipped, 0);
        assert_eq!(multiline.cards[0].front, "line1\nline2");
    }

    #[test]
    fn parses_tsv_skips_incomplete_and_rejects_missing_headers() {
        let tsv =
            parse_tabular("front\tback\ttopic\na\tb\td1-osi-tcpip", ImportFormat::Tsv).unwrap();
        assert_eq!(tsv.cards[0].topic_id.as_deref(), Some("d1-osi-tcpip"));

        let skipped =
            parse_tabular("front,back\nok,respuesta\n,sin-front\n", ImportFormat::Csv).unwrap();
        assert_eq!(skipped.cards.len(), 1);
        assert_eq!(skipped.skipped, 1);

        let err = parse_tabular("a,b\n1,2", ImportFormat::Csv).unwrap_err();
        assert!(err
            .to_string()
            .contains("missing required column \"front\""));
    }
}
