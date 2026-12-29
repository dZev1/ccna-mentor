pub mod generators;
pub mod registry;
pub mod types;

pub use registry::{
    build_solved_exercise, generate_show_exercise, solve_show_exercise, validate_show_answer,
    ShowError,
};
pub use types::{
    RawShowScenario, ShowExercise, ShowExerciseType, ShowGenerationOptions, ShowOption,
    ShowOptionId, ShowScenarioType, ShowStats, ShowTypeStats, ShowValidationInput,
    ShowValidationResult, SolvedShowExercise, SHOW_EXERCISE_TYPES, SHOW_OPTION_IDS,
    SHOW_SCENARIO_TYPES,
};
