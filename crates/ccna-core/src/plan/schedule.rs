use std::borrow::Cow;

use crate::civil_time::{format_date_days, js_round, parse_date_days};

use super::allocation::allocate_domain_minutes;
use super::types::{
    AllocationOptions, Block, BlockKind, DomainInput, Plan, PlanConfig, PlanDay, PlanDayKind,
};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct DayTemplate {
    pub review_minutes: u32,
    pub subnet_minutes: u32,
    pub read_minutes: u32,
    pub cards_minutes: u32,
}

struct TileCaps {
    review: u32,
    subnet: u32,
    read: u32,
    cards: u32,
}

fn tile_caps(minutes_per_day: u32) -> TileCaps {
    let m = f64::from(minutes_per_day);
    TileCaps {
        review: 30.min(js_round(m * 0.22) as u32),
        subnet: 15.min(js_round(m * 0.14) as u32),
        read: 12.min(js_round(m * 0.16) as u32),
        cards: 1.max(js_round(m * 0.14) as u32),
    }
}

pub fn day_template(minutes_per_day: u32, config: &PlanConfig) -> DayTemplate {
    let new_cards_per_day = config.new_cards_per_day.unwrap_or(20).max(1);
    let caps = tile_caps(minutes_per_day);
    let m = f64::from(minutes_per_day);

    let mut review = (js_round(m * 0.2) as u32).min(caps.review);
    let mut subnet = (js_round(m * 0.12) as u32).min(caps.subnet);
    let mut read = (js_round(m * 0.15) as u32).min(caps.read);
    let mut cards = (js_round(m * 0.12) as u32)
        .min(new_cards_per_day)
        .min(caps.cards);

    let fixed = review + subnet + read + cards;
    if fixed > minutes_per_day {
        let factor = f64::from(minutes_per_day) / f64::from(fixed);
        review = (f64::from(review) * factor).floor() as u32;
        subnet = (f64::from(subnet) * factor).floor() as u32;
        read = (f64::from(read) * factor).floor() as u32;
        cards = (f64::from(cards) * factor).floor() as u32;
    }

    DayTemplate {
        review_minutes: review,
        subnet_minutes: subnet,
        read_minutes: read,
        cards_minutes: cards,
    }
}

fn quiz_minutes(minutes_per_day: u32, template: DayTemplate) -> u32 {
    minutes_per_day.saturating_sub(
        template.review_minutes
            + template.subnet_minutes
            + template.read_minutes
            + template.cards_minutes,
    )
}

fn share_domain_id(id: &str) -> Cow<'static, str> {
    match id {
        "1.0" => Cow::Borrowed("1.0"),
        "2.0" => Cow::Borrowed("2.0"),
        "3.0" => Cow::Borrowed("3.0"),
        "4.0" => Cow::Borrowed("4.0"),
        "5.0" => Cow::Borrowed("5.0"),
        "6.0" => Cow::Borrowed("6.0"),
        other => Cow::Owned(other.to_string()),
    }
}

fn pick_focus_idx(remaining: &[u32]) -> Option<usize> {
    let mut best: Option<usize> = None;
    let mut best_value: i64 = -1;
    for (idx, &minutes) in remaining.iter().enumerate() {
        if i64::from(minutes) > best_value {
            best_value = i64::from(minutes);
            best = Some(idx);
        }
    }
    best
}

pub fn compute_plan(config: &PlanConfig, domains: &[DomainInput]) -> Plan {
    let Ok(now_days) = parse_date_days(&config.now) else {
        return Plan {
            days: Vec::new(),
            allocation: Vec::new(),
            learning_minutes: 0,
            study_days: 0,
            exam_days: 0,
            daily_minutes: 0,
        };
    };
    let Ok(exam_days_epoch) = parse_date_days(&config.exam_date) else {
        return Plan {
            days: Vec::new(),
            allocation: Vec::new(),
            learning_minutes: 0,
            study_days: 0,
            exam_days: 0,
            daily_minutes: 0,
        };
    };

    let diff = exam_days_epoch - now_days;
    let days_total = (diff + 1).max(0) as usize;
    if days_total == 0 {
        return Plan {
            days: Vec::new(),
            allocation: Vec::new(),
            learning_minutes: 0,
            study_days: 0,
            exam_days: 0,
            daily_minutes: 0,
        };
    }

    let minutes_per_day = config.minutes_per_day;
    let exam_every = config.exam_every_days.unwrap_or(7).max(2);
    let final_week = config.final_week_days.unwrap_or(7).max(1).min(days_total);
    let final_week_start = days_total - final_week;

    let mut exam_count = 0usize;
    for i in 0..days_total {
        if i >= final_week_start || (i + 1) % exam_every == 0 {
            exam_count += 1;
        }
    }
    let study_count = days_total - exam_count;
    let learning_minutes = (study_count as u32) * minutes_per_day;

    let allocation =
        allocate_domain_minutes(domains, learning_minutes, AllocationOptions::default());
    let mut remaining: Vec<u32> = allocation.iter().map(|a| a.minutes).collect();

    let template = day_template(minutes_per_day, config);
    let quiz = quiz_minutes(minutes_per_day, template);
    let mut days = Vec::with_capacity(days_total);

    for i in 0..days_total {
        let date = format_date_days(now_days + i as i64);
        let in_final_week = i >= final_week_start;
        let exam_day = in_final_week || (i + 1) % exam_every == 0;

        if exam_day {
            let is_final = in_final_week;
            let blocks = if is_final {
                let exam_mins = js_round(f64::from(minutes_per_day) * 0.65) as u32;
                vec![
                    Block {
                        kind: BlockKind::Exam,
                        minutes: exam_mins,
                        label: Cow::Borrowed("Simulacro completo"),
                        domain_id: None,
                    },
                    Block {
                        kind: BlockKind::ReviewErrors,
                        minutes: minutes_per_day.saturating_sub(exam_mins),
                        label: Cow::Borrowed("Repaso de errores"),
                        domain_id: None,
                    },
                ]
            } else {
                vec![Block {
                    kind: BlockKind::Exam,
                    minutes: minutes_per_day,
                    label: Cow::Borrowed("Simulacro completo"),
                    domain_id: None,
                }]
            };

            days.push(PlanDay {
                date,
                minutes: minutes_per_day,
                kind: PlanDayKind::Exam,
                label: Cow::Borrowed(if is_final {
                    "Simulacro + errores"
                } else {
                    "Simulacro"
                }),
                focus: None,
                is_final_week: is_final,
                blocks,
            });
            continue;
        }

        let focus = if let Some(focus_idx) = pick_focus_idx(&remaining) {
            let spend = quiz + template.cards_minutes + template.read_minutes;
            remaining[focus_idx] = remaining[focus_idx].saturating_sub(spend);
            Some(share_domain_id(&allocation[focus_idx].domain_id))
        } else {
            None
        };

        let is_lab_day = i % 3 == 1 && quiz >= 20;
        let lab_minutes = if is_lab_day {
            20.min(js_round(f64::from(quiz) * 0.45) as u32)
        } else {
            0
        };
        let effective_quiz = quiz - lab_minutes;

        let mut blocks = Vec::with_capacity(if lab_minutes > 0 { 6 } else { 5 });
        blocks.push(Block {
            kind: BlockKind::Review,
            minutes: template.review_minutes,
            label: Cow::Borrowed("Cola de repaso"),
            domain_id: None,
        });
        blocks.push(Block {
            kind: BlockKind::Cards,
            minutes: template.cards_minutes,
            label: Cow::Borrowed("Tarjetas nuevas"),
            domain_id: focus.clone(),
        });
        blocks.push(Block {
            kind: BlockKind::Quiz,
            minutes: effective_quiz,
            label: Cow::Borrowed("Quiz"),
            domain_id: focus.clone(),
        });
        if lab_minutes > 0 {
            blocks.push(Block {
                kind: BlockKind::Lab,
                minutes: lab_minutes,
                label: Cow::Borrowed("Lab de troubleshooting"),
                domain_id: focus.clone(),
            });
        }
        blocks.push(Block {
            kind: BlockKind::Subnet,
            minutes: template.subnet_minutes,
            label: Cow::Borrowed("Drill de subnetting"),
            domain_id: None,
        });
        blocks.push(Block {
            kind: BlockKind::Read,
            minutes: template.read_minutes,
            label: Cow::Borrowed("Lectura"),
            domain_id: focus.clone(),
        });

        days.push(PlanDay {
            date,
            minutes: minutes_per_day,
            kind: PlanDayKind::Study,
            label: Cow::Borrowed("Estudio"),
            focus,
            is_final_week: false,
            blocks,
        });
    }

    Plan {
        days,
        allocation,
        learning_minutes,
        study_days: study_count,
        exam_days: exam_count,
        daily_minutes: minutes_per_day,
    }
}
