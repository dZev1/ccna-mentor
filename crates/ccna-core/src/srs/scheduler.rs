use serde::{Deserialize, Serialize};

use super::fsrs::{
    FsrsCard, FsrsEngine, FsrsError, FsrsParameters, Rating, DEFAULT_REQUEST_RETENTION,
};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(into = "u8", try_from = "u8")]
#[repr(u8)]
pub enum UiGrade {
    Again = 0,
    Hard = 1,
    Good = 2,
    Easy = 3,
}

impl UiGrade {
    pub const fn to_rating(self) -> Rating {
        match self {
            Self::Again => Rating::Again,
            Self::Hard => Rating::Hard,
            Self::Good => Rating::Good,
            Self::Easy => Rating::Easy,
        }
    }
}

impl From<UiGrade> for u8 {
    fn from(value: UiGrade) -> Self {
        value as u8
    }
}

impl TryFrom<u8> for UiGrade {
    type Error = FsrsError;

    fn try_from(value: u8) -> Result<Self, Self::Error> {
        match value {
            0 => Ok(Self::Again),
            1 => Ok(Self::Hard),
            2 => Ok(Self::Good),
            3 => Ok(Self::Easy),
            _ => Err(FsrsError(format!("invalid UI grade: {value}"))),
        }
    }
}

pub const GRADES: [Rating; 4] = [Rating::Again, Rating::Hard, Rating::Good, Rating::Easy];

#[derive(Debug, Clone, PartialEq)]
pub struct GradeResult {
    pub card: FsrsCard,
    pub rating: Rating,
    pub scheduled_days: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Default)]
pub struct SchedulerOptions {
    pub desired_retention: Option<f64>,
}

#[derive(Debug, Clone)]
pub struct Scheduler {
    pub desired_retention: f64,
    engine: FsrsEngine,
}

impl Scheduler {
    pub fn empty_card(&self, now_ms: i64) -> FsrsCard {
        FsrsCard::empty(now_ms)
    }

    pub fn grade(&self, card: &FsrsCard, grade: UiGrade, now_ms: i64) -> GradeResult {
        let rating = grade.to_rating();
        let next_card = self.engine.next(card, now_ms, rating);
        let scheduled_days = next_card.scheduled_days;
        GradeResult {
            card: next_card,
            rating,
            scheduled_days,
        }
    }

    pub fn retrievability(&self, card: &FsrsCard, now_ms: i64) -> f64 {
        self.engine.retrievability(card, now_ms)
    }

    pub fn engine(&self) -> &FsrsEngine {
        &self.engine
    }
}

pub fn create_scheduler(options: SchedulerOptions) -> Scheduler {
    let desired_retention = options
        .desired_retention
        .unwrap_or(DEFAULT_REQUEST_RETENTION);
    let params = FsrsParameters {
        request_retention: desired_retention,
        ..FsrsParameters::default()
    };
    Scheduler {
        desired_retention,
        engine: FsrsEngine::new(params),
    }
}
