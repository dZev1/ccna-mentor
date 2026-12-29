pub mod allocation;
pub mod readiness;
pub mod schedule;
pub mod types;

pub use allocation::{
    allocate_domain_minutes, min_allocation_minutes, sum_allocation_minutes, DomainAllocation,
};
pub use readiness::compute_readiness;
pub use schedule::{compute_plan, day_template, DayTemplate};
pub use types::{
    AllocationOptions, Block, BlockKind, DomainInput, Plan, PlanConfig, PlanDay, PlanDayKind,
    Readiness, ReadinessInput,
};
