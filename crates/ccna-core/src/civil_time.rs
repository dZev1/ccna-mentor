use thiserror::Error;

pub const DAY_MS: i64 = 86_400_000;
pub const MINUTE_MS: i64 = 60_000;

#[derive(Debug, Clone, PartialEq, Eq, Error)]
#[error("{0}")]
pub struct TimeParseError(pub String);

/// JavaScript `Math.round(x)` semantics: `Math.floor(x + 0.5)` (half toward +infinity).
#[inline]
pub fn js_round(value: f64) -> f64 {
    (value + 0.5).floor()
}

/// Howard Hinnant's `days_from_civil`: converts a proleptic Gregorian `(year, month, day)`
/// to days since 1970-01-01.
pub fn days_from_civil(year: i64, month: u32, day: u32) -> i64 {
    let y = year - i64::from(month <= 2);
    let era = y.div_euclid(400);
    let yoe = (y - era * 400) as u64;
    let m = u64::from(month);
    let d = u64::from(day);
    let doy = (153 * (if m > 2 { m - 3 } else { m + 9 }) + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe as i64 - 719_468
}

/// Howard Hinnant's `civil_from_days`: converts days since 1970-01-01 to `(year, month, day)`.
pub fn civil_from_days(days: i64) -> (i64, u32, u32) {
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe as i64 + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = y + i64::from(m <= 2);
    (y, m as u32, d as u32)
}

fn is_leap_year(year: i64) -> bool {
    (year % 4 == 0 && year % 100 != 0) || (year % 400 == 0)
}

fn days_in_month(year: i64, month: u32) -> u32 {
    match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 => {
            if is_leap_year(year) {
                29
            } else {
                28
            }
        }
        _ => 0,
    }
}

/// Parses `YYYY-MM-DD` into days since 1970-01-01.
pub fn parse_date_days(text: &str) -> Result<i64, TimeParseError> {
    let s = text.trim();
    let bytes = s.as_bytes();
    if bytes.len() != 10 || bytes[4] != b'-' || bytes[7] != b'-' {
        return Err(TimeParseError(format!(
            "invalid YYYY-MM-DD date \"{text}\""
        )));
    }
    let year: i64 = s[0..4]
        .parse()
        .map_err(|_| TimeParseError(format!("invalid year in \"{text}\"")))?;
    let month: u32 = s[5..7]
        .parse()
        .map_err(|_| TimeParseError(format!("invalid month in \"{text}\"")))?;
    let day: u32 = s[8..10]
        .parse()
        .map_err(|_| TimeParseError(format!("invalid day in \"{text}\"")))?;

    if !(1..=12).contains(&month) || day < 1 || day > days_in_month(year, month) {
        return Err(TimeParseError(format!(
            "out-of-range calendar date \"{text}\""
        )));
    }
    Ok(days_from_civil(year, month, day))
}

/// Formats days since 1970-01-01 as `YYYY-MM-DD`.
pub fn format_date_days(days: i64) -> String {
    let (year, month, day) = civil_from_days(days);
    if (0..=9999).contains(&year) {
        let y = year as u32;
        let bytes = [
            b'0' + (y / 1000) as u8,
            b'0' + ((y / 100) % 10) as u8,
            b'0' + ((y / 10) % 10) as u8,
            b'0' + (y % 10) as u8,
            b'-',
            b'0' + (month / 10) as u8,
            b'0' + (month % 10) as u8,
            b'-',
            b'0' + (day / 10) as u8,
            b'0' + (day % 10) as u8,
        ];
        // SAFETY: all 10 bytes are ASCII digits or '-'.
        return String::from_utf8(bytes.to_vec()).expect("valid ASCII date");
    }
    format!("{year:04}-{month:02}-{day:02}")
}

/// UTC calendar day index (`floor(ms / 86_400_000)`).
#[inline]
pub fn utc_day_from_ms(epoch_ms: i64) -> i64 {
    epoch_ms.div_euclid(DAY_MS)
}

/// Parses an ISO-8601 UTC timestamp (`YYYY-MM-DD`, `YYYY-MM-DDTHH:MM:SSZ`,
/// `YYYY-MM-DDTHH:MM:SS.sssZ`, or `+00:00`) into epoch milliseconds.
pub fn parse_iso_utc_ms(text: &str) -> Result<i64, TimeParseError> {
    let s = text.trim();
    if s.len() == 10 {
        return Ok(parse_date_days(s)? * DAY_MS);
    }
    let Some((date_part, rest)) = s.split_once('T') else {
        return Err(TimeParseError(format!(
            "invalid ISO-8601 UTC timestamp \"{text}\""
        )));
    };
    let days = parse_date_days(date_part)?;

    let time_part = if let Some(stripped) = rest.strip_suffix('Z') {
        stripped
    } else if let Some(stripped) = rest.strip_suffix("+00:00") {
        stripped
    } else if let Some(stripped) = rest.strip_suffix("-00:00") {
        stripped
    } else {
        return Err(TimeParseError(format!(
            "unsupported timezone suffix in \"{text}\""
        )));
    };

    let (hms, frac_ms) = match time_part.split_once('.') {
        Some((hms_part, frac_part)) => {
            if frac_part.is_empty() || !frac_part.bytes().all(|b| b.is_ascii_digit()) {
                return Err(TimeParseError(format!(
                    "invalid fractional seconds in \"{text}\""
                )));
            }
            let ms: i64 = match frac_part.len() {
                1 => frac_part.parse::<i64>().unwrap_or(0) * 100,
                2 => frac_part.parse::<i64>().unwrap_or(0) * 10,
                _ => frac_part[0..3].parse::<i64>().unwrap_or(0),
            };
            (hms_part, ms)
        }
        None => (time_part, 0),
    };

    let hms_bytes = hms.as_bytes();
    if hms_bytes.len() != 8 || hms_bytes[2] != b':' || hms_bytes[5] != b':' {
        return Err(TimeParseError(format!(
            "invalid time component in \"{text}\""
        )));
    }
    let hour: i64 = hms[0..2]
        .parse()
        .map_err(|_| TimeParseError(format!("invalid hour in \"{text}\"")))?;
    let minute: i64 = hms[3..5]
        .parse()
        .map_err(|_| TimeParseError(format!("invalid minute in \"{text}\"")))?;
    let second: i64 = hms[6..8]
        .parse()
        .map_err(|_| TimeParseError(format!("invalid second in \"{text}\"")))?;

    if !(0..24).contains(&hour) || !(0..60).contains(&minute) || !(0..60).contains(&second) {
        return Err(TimeParseError(format!(
            "out-of-range time component in \"{text}\""
        )));
    }

    Ok(days * DAY_MS + ((hour * 3600 + minute * 60 + second) * 1000) + frac_ms)
}

/// Formats epoch milliseconds as `YYYY-MM-DDTHH:MM:SS.sssZ`.
pub fn format_iso_utc_ms(epoch_ms: i64) -> String {
    let days = epoch_ms.div_euclid(DAY_MS);
    let rem_ms = epoch_ms.rem_euclid(DAY_MS);
    let (year, month, day) = civil_from_days(days);
    let total_secs = rem_ms / 1000;
    let ms = rem_ms % 1000;
    let hour = total_secs / 3600;
    let minute = (total_secs % 3600) / 60;
    let second = total_secs % 60;
    format!("{year:04}-{month:02}-{day:02}T{hour:02}:{minute:02}:{second:02}.{ms:03}Z")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn roundtrip_epoch_and_leap_years() {
        assert_eq!(parse_date_days("1970-01-01").unwrap(), 0);
        assert_eq!(format_date_days(0), "1970-01-01");
        assert_eq!(
            parse_iso_utc_ms("2026-01-01T00:00:00.000Z").unwrap(),
            1_767_225_600_000
        );
        assert_eq!(
            format_iso_utc_ms(1_767_225_600_000),
            "2026-01-01T00:00:00.000Z"
        );
        assert_eq!(
            parse_date_days("2024-02-29").unwrap() - parse_date_days("2024-02-28").unwrap(),
            1
        );
        assert!(parse_date_days("2026-02-29").is_err());
    }
}
