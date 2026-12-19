//! Errors that can be shown to a person.
//!
//! Every variant carries the data the UI needs to build a translated message
//! (`kind` + fields when serialized); `Display` gives a readable English text.

use serde::Serialize;

use crate::ranges::RangeError;

pub type Result<T, E = PdfError> = std::result::Result<T, E>;

/// Why a plan or option set cannot be used. Serialized with a `code` so the UI can
/// show it in the user's language; `Display` is the English text.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error, Serialize)]
#[serde(
    tag = "code",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum PlanIssue {
    #[error("Page {page} does not exist in this PDF.")]
    PageMissing { page: u32 },
    #[error("Page {page} does not exist: this PDF has {total} pages.")]
    PageOutOfRange { page: u32, total: u32 },
    #[error("An output needs at least one page.")]
    EmptyOutput,
    #[error("Every file needs at least one page.")]
    EmptyGroup,
    #[error("Nothing to split: the plan has no outputs.")]
    NoOutputs,
    #[error("No pages selected.")]
    NoPages,
    #[error("Enter a maximum size of at least 10 KB.")]
    MaxSizeTooSmall,
    #[error("The file list changed. Try again.")]
    FileListChanged,
    #[error("Each output needs exactly one file name.")]
    NamesMismatch,
    #[error("Add at least one PDF to merge.")]
    NoFiles,
    #[error("Rotation must be 0, 90, 180 or 270 degrees.")]
    BadRotation,
    #[error("Enter a page size between 1 and 5080 mm on each side.")]
    BadPageSize,
    #[error("The margin cannot be negative.")]
    NegativeMargin,
    #[error("The margin is too large for this page size: nothing would be left to print on.")]
    MarginTooLarge,
    #[error("Enter how many pages each file should have (1 or more).")]
    EveryNTooSmall,
    #[error("Enter how many files to make (1 or more).")]
    PartsTooFew,
    #[error("This PDF has {total} pages, so it can be split into at most {total} files.")]
    PartsTooMany { total: u32 },
    #[error("\"{text}\" is a range. List single pages to cut after, for example 3, 7.")]
    CutIsRange { text: String },
    #[error("Write one line per file, for example: Chapter 1 | 1-12")]
    ListEmpty,
    #[error(
        "Line {line} has no pages. Add them after a | , for example: {} | 1-5",
        if .name.is_empty() { "Name" } else { .name.as_str() }
    )]
    ListLineNoPages { line: usize, name: String },
    #[error("This PDF has no bookmarks. Choose another way to split.")]
    NoBookmarks,
    #[error("This PDF has no bookmarks at level {level} or above.")]
    NoBookmarksAtLevel { level: u32 },
    #[error("Target resolution must be between 36 and 1200 DPI.")]
    BadTargetDpi,
    #[error("Only downsample above must be at least the target resolution.")]
    BadThresholdDpi,
    #[error("JPEG quality must be between 1 and 100.")]
    BadQuality,
}

impl From<PlanIssue> for PdfError {
    fn from(issue: PlanIssue) -> Self {
        PdfError::InvalidPlan { issue }
    }
}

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

    /// An error in one input of a multi-file operation (merge, batch compress).
    #[error("{name}: {error}")]
    InFile {
        /// 0-based index of the file in the request.
        file: usize,
        name: String,
        error: Box<PdfError>,
    },

    /// The request cannot be carried out as given (bad numbers, empty plan, …).
    #[error("{issue}")]
    InvalidPlan { issue: PlanIssue },

    #[error("The operation was cancelled.")]
    Cancelled,

    /// The caller could not supply an input's bytes (file moved, permission lost, ...).
    #[error("Could not read the file ({detail}).")]
    Read { detail: String },

    #[error("Could not write the PDF ({detail}).")]
    Write { detail: String },

    /// A bug or an input lopdf could not cope with (caught panic). Never expected.
    #[error("Unexpected internal error: {detail}")]
    Internal { detail: String },
}

impl PdfError {
    /// Attach the file an error came from.
    pub fn in_file(self, file: usize, name: &str) -> Self {
        match self {
            // Cancelling is not a property of a file.
            PdfError::Cancelled | PdfError::InFile { .. } => self,
            error => PdfError::InFile {
                file,
                name: name.to_string(),
                error: Box::new(error),
            },
        }
    }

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
