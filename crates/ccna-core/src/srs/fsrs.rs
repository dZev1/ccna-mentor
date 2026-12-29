use serde::{Deserialize, Serialize};
use thiserror::Error;

use crate::civil_time::{js_round, utc_day_from_ms, DAY_MS, MINUTE_MS};

pub const DEFAULT_REQUEST_RETENTION: f64 = 0.9;
pub const DEFAULT_MAXIMUM_INTERVAL: i64 = 36_500;
pub const DEFAULT_ENABLE_FUZZ: bool = false;
pub const DEFAULT_ENABLE_SHORT_TERM: bool = true;
pub const FSRS6_DEFAULT_DECAY: f64 = 0.1542;
pub const S_MIN: f64 = 1e-3;
pub const S_MAX: f64 = 36_500.0;

/// Exact FSRS-6.0 21 default weights from `ts-fsrs@5.4.2`.
pub const DEFAULT_W: [f64; 21] = [
    0.212,
    1.2931,
    2.3065,
    8.2956,
    6.4133,
    0.8334,
    3.0194,
    1e-3,
    1.8722,
    0.1666,
    0.796,
    1.4835,
    0.0614,
    0.2629,
    1.6483,
    0.6014,
    1.8729,
    0.5425,
    0.0912,
    0.0658,
    FSRS6_DEFAULT_DECAY,
];

/// Default learning steps in minutes: `["1m", "10m"]`.
pub const DEFAULT_LEARNING_STEPS_MIN: [i64; 2] = [1, 10];
/// Default relearning steps in minutes: `["10m"]`.
pub const DEFAULT_RELEARNING_STEPS_MIN: [i64; 1] = [10];

#[derive(Debug, Clone, PartialEq, Eq, Error)]
#[error("{0}")]
pub struct FsrsError(pub String);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(into = "u8", try_from = "u8")]
#[repr(u8)]
pub enum State {
    New = 0,
    Learning = 1,
    Review = 2,
    Relearning = 3,
}

impl From<State> for u8 {
    fn from(value: State) -> Self {
        value as u8
    }
}

impl TryFrom<u8> for State {
    type Error = FsrsError;

    fn try_from(value: u8) -> Result<Self, Self::Error> {
        match value {
            0 => Ok(Self::New),
            1 => Ok(Self::Learning),
            2 => Ok(Self::Review),
            3 => Ok(Self::Relearning),
            _ => Err(FsrsError(format!("invalid FSRS state: {value}"))),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(into = "u8", try_from = "u8")]
#[repr(u8)]
pub enum Rating {
    Manual = 0,
    Again = 1,
    Hard = 2,
    Good = 3,
    Easy = 4,
}

impl From<Rating> for u8 {
    fn from(value: Rating) -> Self {
        value as u8
    }
}

impl TryFrom<u8> for Rating {
    type Error = FsrsError;

    fn try_from(value: u8) -> Result<Self, Self::Error> {
        match value {
            0 => Ok(Self::Manual),
            1 => Ok(Self::Again),
            2 => Ok(Self::Hard),
            3 => Ok(Self::Good),
            4 => Ok(Self::Easy),
            _ => Err(FsrsError(format!("invalid FSRS rating: {value}"))),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct FsrsCard {
    /// Epoch milliseconds UTC.
    pub due: i64,
    pub stability: f64,
    pub difficulty: f64,
    pub elapsed_days: i64,
    pub scheduled_days: i64,
    pub learning_steps: usize,
    pub reps: u64,
    pub lapses: u64,
    pub state: State,
    /// Epoch milliseconds UTC, or `None` if never reviewed.
    pub last_review: Option<i64>,
}

impl FsrsCard {
    pub fn empty(now_ms: i64) -> Self {
        Self {
            due: now_ms,
            stability: 0.0,
            difficulty: 0.0,
            elapsed_days: 0,
            scheduled_days: 0,
            learning_steps: 0,
            reps: 0,
            lapses: 0,
            state: State::New,
            last_review: None,
        }
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct FsrsParameters {
    pub request_retention: f64,
    pub maximum_interval: i64,
    pub w: [f64; 21],
    pub enable_fuzz: bool,
    pub enable_short_term: bool,
    pub learning_steps_min: Vec<i64>,
    pub relearning_steps_min: Vec<i64>,
}

impl Default for FsrsParameters {
    fn default() -> Self {
        Self {
            request_retention: DEFAULT_REQUEST_RETENTION,
            maximum_interval: DEFAULT_MAXIMUM_INTERVAL,
            w: DEFAULT_W,
            enable_fuzz: DEFAULT_ENABLE_FUZZ,
            enable_short_term: DEFAULT_ENABLE_SHORT_TERM,
            learning_steps_min: DEFAULT_LEARNING_STEPS_MIN.to_vec(),
            relearning_steps_min: DEFAULT_RELEARNING_STEPS_MIN.to_vec(),
        }
    }
}

#[inline]
pub fn round_to(num: f64, decimals: i32) -> f64 {
    let factor = 10_f64.powi(decimals);
    js_round(num * factor) / factor
}

#[inline]
fn clamp_f64(value: f64, min: f64, max: f64) -> f64 {
    value.max(min).min(max)
}

#[inline]
fn compute_decay_factor(w20: f64) -> (f64, f64) {
    let decay = -w20;
    let factor = (decay.powi(-1) * 0.9_f64.ln()).exp() - 1.0;
    (decay, round_to(factor, 8))
}

#[inline]
pub fn forgetting_curve(w20: f64, elapsed_days: f64, stability: f64) -> f64 {
    let (decay, factor) = compute_decay_factor(w20);
    round_to((1.0 + factor * elapsed_days / stability).powf(decay), 8)
}

#[inline]
fn date_diff_in_days(last_ms: i64, cur_ms: i64) -> i64 {
    utc_day_from_ms(cur_ms) - utc_day_from_ms(last_ms)
}

#[inline]
fn date_diff_days_floor(now_ms: i64, pre_ms: i64) -> i64 {
    (now_ms - pre_ms).div_euclid(DAY_MS)
}

#[inline]
fn date_scheduler(now_ms: i64, t: i64, is_day: bool) -> i64 {
    if is_day {
        now_ms + t * DAY_MS
    } else {
        now_ms + t * MINUTE_MS
    }
}

#[derive(Debug, Clone, Copy)]
struct StepOutcome {
    scheduled_minutes: i64,
    next_step: usize,
}

#[derive(Debug, Clone)]
pub struct FsrsEngine {
    params: FsrsParameters,
    interval_modifier: f64,
}

impl FsrsEngine {
    pub fn new(params: FsrsParameters) -> Self {
        let interval_modifier = Self::calculate_interval_modifier(
            params.w[20],
            if params.request_retention > 0.0 && params.request_retention <= 1.0 {
                params.request_retention
            } else {
                DEFAULT_REQUEST_RETENTION
            },
        );
        Self {
            params,
            interval_modifier,
        }
    }

    pub fn parameters(&self) -> &FsrsParameters {
        &self.params
    }

    fn calculate_interval_modifier(w20: f64, request_retention: f64) -> f64 {
        let (decay, factor) = compute_decay_factor(w20);
        round_to((request_retention.powf(1.0 / decay) - 1.0) / factor, 8)
    }

    fn init_stability(&self, g: Rating) -> f64 {
        let idx = (u8::from(g) - 1) as usize;
        self.params.w[idx].max(0.1)
    }

    fn init_difficulty(&self, g: Rating) -> f64 {
        let w = &self.params.w;
        let d = w[4] - ((f64::from(u8::from(g)) - 1.0) * w[5]).exp() + 1.0;
        round_to(d, 8)
    }

    fn next_interval(&self, s: f64) -> i64 {
        let rounded = js_round(s * self.interval_modifier) as i64;
        rounded.clamp(1, self.params.maximum_interval)
    }

    fn linear_damping(delta_d: f64, old_d: f64) -> f64 {
        round_to(delta_d * (10.0 - old_d) / 9.0, 8)
    }

    fn mean_reversion(&self, init: f64, current: f64) -> f64 {
        let w7 = self.params.w[7];
        round_to(w7 * init + (1.0 - w7) * current, 8)
    }

    fn next_difficulty(&self, d: f64, g: Rating) -> f64 {
        let delta_d = -self.params.w[6] * (f64::from(u8::from(g)) - 3.0);
        let next_d = d + Self::linear_damping(delta_d, d);
        clamp_f64(
            self.mean_reversion(self.init_difficulty(Rating::Easy), next_d),
            1.0,
            10.0,
        )
    }

    fn next_recall_stability(&self, d: f64, s: f64, r: f64, g: Rating) -> f64 {
        let w = &self.params.w;
        let hard_penalty = if g == Rating::Hard { w[15] } else { 1.0 };
        let easy_bound = if g == Rating::Easy { w[16] } else { 1.0 };
        let factor = 1.0
            + w[8].exp()
                * (11.0 - d)
                * s.powf(-w[9])
                * (((1.0 - r) * w[10]).exp() - 1.0)
                * hard_penalty
                * easy_bound;
        round_to(clamp_f64(s * factor, S_MIN, S_MAX), 8)
    }

    fn next_forget_stability(&self, d: f64, s: f64, r: f64) -> f64 {
        let w = &self.params.w;
        let val =
            w[11] * d.powf(-w[12]) * ((s + 1.0).powf(w[13]) - 1.0) * ((1.0 - r) * w[14]).exp();
        round_to(clamp_f64(val, S_MIN, S_MAX), 8)
    }

    fn next_short_term_stability(&self, s: f64, g: Rating) -> f64 {
        let w = &self.params.w;
        let sinc = s.powf(-w[19]) * (w[17] * (f64::from(u8::from(g)) - 3.0 + w[18])).exp();
        let masked_sinc = if u8::from(g) >= u8::from(Rating::Hard) {
            sinc.max(1.0)
        } else {
            sinc
        };
        round_to(clamp_f64(s * masked_sinc, S_MIN, S_MAX), 8)
    }

    fn next_memory_state(&self, d: f64, s: f64, t: f64, g: Rating, r: Option<f64>) -> (f64, f64) {
        if d == 0.0 && s == 0.0 {
            return (
                clamp_f64(self.init_difficulty(g), 1.0, 10.0),
                self.init_stability(g),
            );
        }
        if g == Rating::Manual {
            return (d, s);
        }
        let r_val = r.unwrap_or_else(|| forgetting_curve(self.params.w[20], t, s));
        let new_s = if t == 0.0 && self.params.enable_short_term {
            self.next_short_term_stability(s, g)
        } else if g == Rating::Again {
            let s_after_fail = self.next_forget_stability(d, s, r_val);
            let (w17, w18) = if self.params.enable_short_term {
                (self.params.w[17], self.params.w[18])
            } else {
                (0.0, 0.0)
            };
            let next_s_min = s / (w17 * w18).exp();
            clamp_f64(round_to(next_s_min, 8), S_MIN, s_after_fail)
        } else {
            self.next_recall_stability(d, s, r_val, g)
        };
        let new_d = self.next_difficulty(d, g);
        (new_d, new_s)
    }

    fn learning_step_outcome(&self, state: State, cur_step: usize, grade: Rating) -> StepOutcome {
        let steps = match state {
            State::Relearning | State::Review => &self.params.relearning_steps_min,
            State::New | State::Learning => &self.params.learning_steps_min,
        };
        let steps_len = steps.len();
        if steps_len == 0 || cur_step >= steps_len {
            return StepOutcome {
                scheduled_minutes: 0,
                next_step: 0,
            };
        }
        let first_step = steps[0];

        if state == State::Review {
            if grade == Rating::Again {
                return StepOutcome {
                    scheduled_minutes: steps[cur_step].max(0),
                    next_step: 0,
                };
            }
            return StepOutcome {
                scheduled_minutes: 0,
                next_step: 0,
            };
        }

        match grade {
            Rating::Again => StepOutcome {
                scheduled_minutes: first_step.max(0),
                next_step: 0,
            },
            Rating::Hard => {
                let mins = if steps_len == 1 {
                    js_round((first_step as f64) * 1.5) as i64
                } else {
                    js_round(((first_step + steps[1]) as f64) / 2.0) as i64
                };
                StepOutcome {
                    scheduled_minutes: mins.max(0),
                    next_step: cur_step,
                }
            }
            Rating::Good => {
                if let Some(&next_min) = steps.get(cur_step + 1) {
                    if next_min > 0 {
                        return StepOutcome {
                            scheduled_minutes: next_min,
                            next_step: cur_step + 1,
                        };
                    }
                }
                StepOutcome {
                    scheduled_minutes: 0,
                    next_step: 0,
                }
            }
            Rating::Easy | Rating::Manual => StepOutcome {
                scheduled_minutes: 0,
                next_step: 0,
            },
        }
    }

    fn apply_learning_steps(
        &self,
        current: &FsrsCard,
        next_card: &mut FsrsCard,
        grade: Rating,
        to_state: State,
        review_time_ms: i64,
    ) {
        let outcome = self.learning_step_outcome(current.state, current.learning_steps, grade);
        if outcome.scheduled_minutes > 0 && outcome.scheduled_minutes < 1440 {
            next_card.learning_steps = outcome.next_step;
            next_card.scheduled_days = 0;
            next_card.state = to_state;
            next_card.due = date_scheduler(review_time_ms, outcome.scheduled_minutes, false);
        } else {
            next_card.state = State::Review;
            if outcome.scheduled_minutes >= 1440 {
                next_card.learning_steps = outcome.next_step;
                next_card.due = date_scheduler(review_time_ms, outcome.scheduled_minutes, false);
                next_card.scheduled_days = outcome.scheduled_minutes / 1440;
            } else {
                next_card.learning_steps = 0;
                let interval = self.next_interval(next_card.stability);
                next_card.scheduled_days = interval;
                next_card.due = date_scheduler(review_time_ms, interval, true);
            }
        }
    }

    fn next_ds(&self, current: &FsrsCard, t: f64, g: Rating, r: Option<f64>) -> FsrsCard {
        let (new_d, new_s) = self.next_memory_state(current.difficulty, current.stability, t, g, r);
        let mut next = current.clone();
        next.difficulty = new_d;
        next.stability = new_s;
        next
    }

    pub fn next(&self, card: &FsrsCard, now_ms: i64, rating: Rating) -> FsrsCard {
        let last_state = card.state;
        let elapsed_days = if card.state != State::New {
            card.last_review
                .map_or(0, |last| date_diff_in_days(last, now_ms))
        } else {
            0
        };

        let mut current = card.clone();
        current.last_review = Some(now_ms);
        current.elapsed_days = elapsed_days;
        current.reps += 1;

        match last_state {
            State::New => {
                let mut next = self.next_ds(&current, elapsed_days as f64, rating, None);
                self.apply_learning_steps(&current, &mut next, rating, State::Learning, now_ms);
                next
            }
            State::Learning | State::Relearning => {
                let mut next = self.next_ds(&current, elapsed_days as f64, rating, None);
                self.apply_learning_steps(&current, &mut next, rating, last_state, now_ms);
                next
            }
            State::Review => {
                let interval = elapsed_days as f64;
                let retrievability =
                    forgetting_curve(self.params.w[20], interval, current.stability);

                if rating == Rating::Again {
                    let mut next_again =
                        self.next_ds(&current, interval, Rating::Again, Some(retrievability));
                    self.apply_learning_steps(
                        &current,
                        &mut next_again,
                        Rating::Again,
                        State::Relearning,
                        now_ms,
                    );
                    next_again.lapses += 1;
                    return next_again;
                }

                let mut next_hard =
                    self.next_ds(&current, interval, Rating::Hard, Some(retrievability));
                let mut next_good =
                    self.next_ds(&current, interval, Rating::Good, Some(retrievability));
                let mut next_easy =
                    self.next_ds(&current, interval, Rating::Easy, Some(retrievability));

                let mut hard_interval = self.next_interval(next_hard.stability);
                let mut good_interval = self.next_interval(next_good.stability);
                hard_interval = hard_interval.min(good_interval);
                good_interval = good_interval.max(hard_interval + 1);
                let easy_interval = self
                    .next_interval(next_easy.stability)
                    .max(good_interval + 1);

                match rating {
                    Rating::Hard => {
                        next_hard.scheduled_days = hard_interval;
                        next_hard.due = date_scheduler(now_ms, hard_interval, true);
                        next_hard.state = State::Review;
                        next_hard.learning_steps = 0;
                        next_hard
                    }
                    Rating::Good => {
                        next_good.scheduled_days = good_interval;
                        next_good.due = date_scheduler(now_ms, good_interval, true);
                        next_good.state = State::Review;
                        next_good.learning_steps = 0;
                        next_good
                    }
                    Rating::Easy => {
                        next_easy.scheduled_days = easy_interval;
                        next_easy.due = date_scheduler(now_ms, easy_interval, true);
                        next_easy.state = State::Review;
                        next_easy.learning_steps = 0;
                        next_easy
                    }
                    Rating::Again | Rating::Manual => unreachable!(),
                }
            }
        }
    }

    pub fn retrievability(&self, card: &FsrsCard, now_ms: i64) -> f64 {
        if card.state == State::New {
            return 0.0;
        }
        let Some(last_review) = card.last_review else {
            return 0.0;
        };
        let t = date_diff_days_floor(now_ms, last_review).max(0) as f64;
        forgetting_curve(self.params.w[20], t, round_to(card.stability, 8))
    }
}
