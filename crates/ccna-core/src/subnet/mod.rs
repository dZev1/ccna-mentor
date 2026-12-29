pub mod generate;
pub mod solve;
pub mod types;
pub mod validate;

pub use generate::{generate_exercise, render_prompt};
pub use solve::{solve, SubnetError};
pub use types::{
    GenerationOptions, SolveResult, SubnetExercise, SubnetExerciseType, SubnetInput,
    ValidateResult, VlsmRequirement, SUBNET_EXERCISE_TYPES,
};
pub use validate::validate_answer;
