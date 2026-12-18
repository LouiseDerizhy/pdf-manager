//! Errors returned to the frontend. PDF errors keep their structured `kind`.

use serde::Serialize;

#[derive(Debug, Serialize)]
#[serde(untagged)]
pub enum AppError {
    Pdf(pdf_core::PdfError),
    Io { message: String },
}

impl AppError {
    pub fn io(action: &str, path: impl AsRef<std::path::Path>, e: std::io::Error) -> Self {
        let path = path.as_ref().display();
        let reason = match e.kind() {
            std::io::ErrorKind::NotFound => "it does not exist".to_string(),
            std::io::ErrorKind::PermissionDenied => "permission was denied".to_string(),
            std::io::ErrorKind::StorageFull => "the disk is full".to_string(),
            _ => e.to_string(),
        };
        AppError::Io {
            message: format!("Could not {action} \"{path}\": {reason}."),
        }
    }
}

impl AppError {
    /// An I/O error without a path to show (handles, content URIs).
    pub fn io_msg(action: &str, e: impl std::fmt::Display) -> Self {
        AppError::Io {
            message: format!("Could not {action}: {e}."),
        }
    }
}

impl From<pdf_core::PdfError> for AppError {
    fn from(e: pdf_core::PdfError) -> Self {
        AppError::Pdf(e)
    }
}

impl std::fmt::Display for AppError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            AppError::Pdf(e) => write!(f, "{e}"),
            AppError::Io { message } => f.write_str(message),
        }
    }
}
