use crate::show::registry::ShowError;

pub fn take_three_distinct(
    correct: &str,
    pool: &[String],
    generator_name: &str,
) -> Result<[String; 3], ShowError> {
    let mut out: Vec<String> = Vec::with_capacity(3);
    for item in pool {
        if item == correct || out.iter().any(|existing| existing == item) {
            continue;
        }
        out.push(item.clone());
        if out.len() == 3 {
            break;
        }
    }
    let [d1, d2, d3]: [String; 3] = out.try_into().map_err(|_| {
        ShowError(format!(
            "{generator_name} generator could not assemble 3 unique distractors"
        ))
    })?;
    Ok([d1, d2, d3])
}
