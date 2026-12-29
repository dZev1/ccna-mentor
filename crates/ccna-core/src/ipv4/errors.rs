use thiserror::Error;

#[derive(Debug, Clone, PartialEq, Eq, Error)]
pub enum Ipv4Error {
    #[error("{0}")]
    InvalidAddress(String),
    #[error("invalid prefix {0}: expected an integer between 0 and 32")]
    InvalidPrefix(String),
    #[error("{kind} {value} is not contiguous: a valid {kind} is all 1s followed by all 0s")]
    NonContiguousMask { kind: &'static str, value: String },
    #[error("invalid host count {0}: expected an integer of 1 or more")]
    InvalidHostCount(u64),
    #[error("{0}")]
    Allocation(String),
    #[error("{0}")]
    Other(String),
}
