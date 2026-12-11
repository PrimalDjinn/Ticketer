//! Errors the pages see: a `kind` they can act on and a message for people.

use serde::Serialize;

#[derive(Debug, Clone, Serialize, thiserror::Error)]
#[serde(rename_all = "camelCase")]
#[error("{message}")]
pub struct AppError {
    /// `signed_out` (sign in again), `network`, `server`, `invalid` (what was entered), `cancelled`, `storage`.
    pub kind: &'static str,
    pub message: String,
}

impl AppError {
    pub fn new(kind: &'static str, message: impl Into<String>) -> Self {
        Self {
            kind,
            message: message.into(),
        }
    }
    pub fn signed_out(message: impl Into<String>) -> Self {
        Self::new("signed_out", message)
    }
    pub fn network(error: impl std::fmt::Display) -> Self {
        Self::new("network", format!("Couldn't reach the server: {error}"))
    }
    pub fn server(message: impl Into<String>) -> Self {
        Self::new("server", message)
    }
    pub fn invalid(message: impl Into<String>) -> Self {
        Self::new("invalid", message)
    }
    pub fn storage(error: impl std::fmt::Display) -> Self {
        Self::new(
            "storage",
            format!("This device's secure storage isn't available: {error}"),
        )
    }
}

pub type AppResult<T> = Result<T, AppError>;
