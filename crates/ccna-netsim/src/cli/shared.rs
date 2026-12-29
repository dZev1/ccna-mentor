use crate::types::{CliMode, DeviceRole, DeviceState};

pub fn well_known_port(name: &str) -> Option<u16> {
    match name {
        "ftp" => Some(21),
        "ssh" => Some(22),
        "telnet" => Some(23),
        "smtp" => Some(25),
        "domain" | "dns" => Some(53),
        "www" | "http" => Some(80),
        "pop3" => Some(110),
        "ntp" => Some(123),
        "snmp" => Some(161),
        "https" => Some(443),
        _ => None,
    }
}

pub fn is_safe_record_key(key: &str) -> bool {
    !key.is_empty() && !matches!(key, "__proto__" | "constructor" | "prototype")
}

pub fn get_prompt(device: &DeviceState) -> String {
    if device.role == DeviceRole::Pc {
        return format!("{}> ", device.hostname);
    }
    let suffix = match device.cli_mode {
        CliMode::UserExec => ">",
        CliMode::PrivExec => "#",
        CliMode::GlobalConfig => "(config)#",
        CliMode::IfConfig => "(config-if)#",
        CliMode::SubifConfig => "(config-subif)#",
        CliMode::RouterOspf => "(config-router)#",
        CliMode::RouterOspfv3 => "(config-rtr)#",
        CliMode::VlanConfig => "(config-vlan)#",
        CliMode::LineConfig => "(config-line)#",
        CliMode::StdNacl => "(config-std-nacl)#",
        CliMode::ExtNacl => "(config-ext-nacl)#",
        CliMode::DhcpConfig => "(dhcp-config)#",
    };
    format!("{}{suffix}", device.hostname)
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum KeywordMatch<'a> {
    Ok(&'a str),
    Ambiguous(Vec<&'a str>),
    None,
}

pub fn match_keyword<'a>(token: &str, candidates: &[&'a str]) -> KeywordMatch<'a> {
    let low = token.to_ascii_lowercase();
    if let Some(&exact) = candidates.iter().find(|&&c| c.to_ascii_lowercase() == low) {
        return KeywordMatch::Ok(exact);
    }
    let matches: Vec<&'a str> = candidates
        .iter()
        .copied()
        .filter(|c| c.to_ascii_lowercase().starts_with(&low))
        .collect();
    match matches.len() {
        1 => KeywordMatch::Ok(matches[0]),
        0 => KeywordMatch::None,
        _ => KeywordMatch::Ambiguous(matches),
    }
}

pub fn invalid_at(raw: &str, token_index: usize) -> Vec<String> {
    let parts: Vec<&str> = raw.split_whitespace().collect();
    let mut offset = 0usize;
    for part in parts.iter().take(token_index) {
        offset += part.chars().count() + 1;
    }
    vec![
        format!("{}^", " ".repeat(offset)),
        "% Invalid input detected at '^' marker.".to_string(),
    ]
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PipeSpec {
    pub op: String,
    pub arg: String,
}

pub fn split_pipe(raw: &str) -> (String, Option<PipeSpec>) {
    let Some((left, right)) = raw.split_once('|') else {
        return (raw.trim().to_string(), None);
    };
    let cmd = left.trim().to_string();
    let mut rest = right.split_whitespace();
    let op = rest.next().unwrap_or("").to_string();
    let arg = rest.collect::<Vec<_>>().join(" ");
    (cmd, Some(PipeSpec { op, arg }))
}

pub fn apply_pipe(lines: Vec<String>, pipe: Option<&PipeSpec>) -> Vec<String> {
    let Some(pipe) = pipe else {
        return lines;
    };
    if pipe.op.is_empty() {
        return lines;
    }
    let op = match match_keyword(&pipe.op, &["include", "exclude", "begin", "section"]) {
        KeywordMatch::Ok(v) => v,
        _ => {
            return vec![
                "% Invalid output modifier (use include, exclude, begin, section)".to_string(),
            ]
        }
    };
    let needle = pipe.arg.to_lowercase();
    if needle.is_empty() {
        return vec!["% Incomplete command.".to_string()];
    }

    match op {
        "include" => lines
            .into_iter()
            .filter(|l| l.to_lowercase().contains(&needle))
            .collect(),
        "exclude" => lines
            .into_iter()
            .filter(|l| !l.to_lowercase().contains(&needle))
            .collect(),
        "begin" => {
            let start = lines
                .iter()
                .position(|l| l.to_lowercase().contains(&needle));
            match start {
                Some(idx) => lines.into_iter().skip(idx).collect(),
                None => Vec::new(),
            }
        }
        _ => {
            // section
            let mut out = Vec::new();
            let mut in_section = false;
            for line in lines {
                let is_top_level = !line.is_empty() && !line.starts_with(' ') && line != "!";
                if is_top_level {
                    in_section = line.to_lowercase().contains(&needle);
                }
                if in_section {
                    out.push(line);
                }
            }
            out
        }
    }
}

pub enum IosExecOutput {
    Lines(Vec<String>),
    Clear,
}
