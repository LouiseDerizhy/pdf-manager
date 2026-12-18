//! Errors that can be shown to a person.
//!
//! Every variant carries the data the UI needs to build a translated message
//! (`kind` + fields when serialized); `Display` gives a readable English text.

use serde::Serialize;

use crate::ranges::RangeError;

pub type Result<T, E = PdfError> = std::result::Result<T, E>;

#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error, Serialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum PdfError {
    #[error("The file is empty.")]
    EmptyFile,

    #[error("This file is not a PDF.")]
    NotAPdf,

    #[error("This PDF is damaged and could not be read ({detail}).")]
    Corrupt { detail: String },

    #[error("This PDF has no pages.")]
    NoPages,

    #[error("This PDF is password-protected. Enter its password to open it.")]
    PasswordRequired,

    #[error("The password is incorrect.")]
    WrongPassword,

    #[error("This PDF uses an encryption method that is not supported ({detail}).")]
    UnsupportedEncryption { detail: String },

    #[error("{0}")]
    Range(#[from] RangeError),

    /// A range error on one line of the names textarea ("List" split mode).
    #[error("Line {line}: {range}")]
    LineRange { line: usize, range: RangeError },

    #[error("{message}")]
    InvalidPlan { message: String },

    #[error("The operation was cancelled.")]
    Cancelled,

    #[error("Could not write the PDF ({detail}).")]
    Write { detail: String },

    /// A bug or an input lopdf could not cope with (caught panic). Never expected.
    #[error("Unexpected internal error: {detail}")]
    Internal { detail: String },
}

impl PdfError {
    pub(crate) fn corrupt(detail: impl std::fmt::Display) -> Self {
        PdfError::Corrupt {
            detail: detail.to_string(),
        }
    }

    /// Map a lopdf load error to a user-facing error.
    pub(crate) fn from_load(err: lopdf::Error) -> Self {
        use lopdf::Error as E;
        match err {
            E::InvalidPassword => PdfError::WrongPassword,
            E::Decryption(d) => PdfError::UnsupportedEncryption {
                detail: d.to_string(),
            },
            E::Unimplemented(what) if what.contains("encrypt") => PdfError::UnsupportedEncryption {
                detail: what.to_string(),
            },
            other => PdfError::corrupt(other),
        }
    }
}

/// Run `f`, turning a panic inside lopdf into `PdfError::Internal`
/// so a damaged file can never crash the app.
pub(crate) fn guard<T>(f: impl FnOnce() -> Result<T>) -> Result<T> {
    match std::panic::catch_unwind(std::panic::AssertUnwindSafe(f)) {
        Ok(r) => r,
        Err(payload) => {
            let detail = payload
                .downcast_ref::<&str>()
                .map(|s| s.to_string())
                .or_else(|| payload.downcast_ref::<String>().cloned())
                .unwrap_or_else(|| "panic while processing the PDF".into());
            Err(PdfError::Internal { detail })
        }
    }
}
