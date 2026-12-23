//! Errors returned to the frontend. PDF errors keep their structured `kind`; file and
//! system errors carry a `code` (what failed) and a `reason` so the UI can word them in
//! the user's language. `message` is the English text, used as a fallback and in logs.

use serde::Serialize;

/// What the app was trying to do.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum IoCode {
    Read,
    Open,
    CreateFolder,
    Write,
    Settings,
    UnknownSetting,
    SettingTooLarge,
    Background,
    // Desktop only: Android has no folder to reveal and receives content URIs only.
    #[cfg_attr(target_os = "android", allow(dead_code))]
    RevealFolder,
    RevealUnsupported,
    #[cfg_attr(target_os = "android", allow(dead_code))]
    UriUnsupported,
    NotOpen,
    BadRange,
    #[cfg_attr(mobile, allow(dead_code))]
    Fullscreen,
    #[cfg_attr(mobile, allow(dead_code))]
    Print,
    // Only the Android file gateway uses the system pickers through a plugin call.
    #[cfg_attr(not(target_os = "android"), allow(dead_code))]
    FilePicker,
    #[cfg_attr(not(target_os = "android"), allow(dead_code))]
    FolderPicker,
}

impl IoCode {
    fn action(self) -> &'static str {
        match self {
            IoCode::Read => "read",
            IoCode::Open => "open",
            IoCode::CreateFolder => "create folder",
            IoCode::Write => "write",
            IoCode::Settings => "use the settings file",
            IoCode::RevealFolder => "open the folder",
            IoCode::FilePicker => "open the file picker",
            IoCode::FolderPicker => "open the folder picker",
            IoCode::Background => "finish the background task",
            IoCode::Print => "open the print dialog",
            _ => "complete the request",
        }
    }
}

/// Why it failed, when the system says so.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum IoReason {
    NotFound,
    PermissionDenied,
    DiskFull,
    Other,
}

#[derive(Debug, Serialize)]
#[serde(untagged)]
pub enum AppError {
    Pdf(pdf_core::PdfError),
    Io {
        code: IoCode,
        reason: IoReason,
        #[serde(skip_serializing_if = "Option::is_none")]
        path: Option<String>,
        /// System detail (untranslated), when there is one.
        #[serde(skip_serializing_if = "Option::is_none")]
        detail: Option<String>,
        message: String,
    },
}

fn reason_of(e: &std::io::Error) -> IoReason {
    match e.kind() {
        std::io::ErrorKind::NotFound => IoReason::NotFound,
        std::io::ErrorKind::PermissionDenied => IoReason::PermissionDenied,
        std::io::ErrorKind::StorageFull => IoReason::DiskFull,
        _ => IoReason::Other,
    }
}

impl AppError {
    /// A file-system error on a path.
    pub fn io(code: IoCode, path: impl AsRef<std::path::Path>, e: std::io::Error) -> Self {
        let path = path.as_ref().display().to_string();
        let reason = reason_of(&e);
        let text = match reason {
            IoReason::NotFound => "it does not exist".to_string(),
            IoReason::PermissionDenied => "permission was denied".to_string(),
            IoReason::DiskFull => "the disk is full".to_string(),
            IoReason::Other => e.to_string(),
        };
        AppError::Io {
            code,
            reason,
            message: format!("Could not {} \"{path}\": {text}.", code.action()),
            path: Some(path),
            detail: (reason == IoReason::Other).then(|| e.to_string()),
        }
    }

    /// An error without a path to show (handles, content URIs, plugins).
    pub fn io_msg(code: IoCode, e: impl std::fmt::Display) -> Self {
        let detail = e.to_string();
        AppError::Io {
            code,
            reason: IoReason::Other,
            path: None,
            message: format!("Could not {}: {detail}.", code.action()),
            detail: Some(detail),
        }
    }

    /// A condition with a fixed explanation.
    pub fn plain(code: IoCode, message: impl Into<String>) -> Self {
        AppError::Io {
            code,
            reason: IoReason::Other,
            path: None,
            detail: None,
            message: message.into(),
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
            AppError::Io { message, .. } => f.write_str(message),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn io_errors_serialize_with_code_and_reason() {
        let e = AppError::io(
            IoCode::Write,
            "/tmp/x.pdf",
            std::io::Error::from(std::io::ErrorKind::PermissionDenied),
        );
        let v = serde_json::to_value(&e).unwrap();
        assert_eq!(v["code"], "write");
        assert_eq!(v["reason"], "permissionDenied");
        assert_eq!(v["path"], "/tmp/x.pdf");
        assert!(v.get("detail").is_none());
        assert_eq!(
            v["message"],
            "Could not write \"/tmp/x.pdf\": permission was denied."
        );
    }

    #[test]
    fn pdf_errors_keep_their_kind() {
        let e: AppError =
            pdf_core::PdfError::from(pdf_core::PlanIssue::PartsTooMany { total: 3 }).into();
        let v = serde_json::to_value(&e).unwrap();
        assert_eq!(v["kind"], "invalidPlan");
        assert_eq!(v["issue"]["code"], "partsTooMany");
        assert_eq!(v["issue"]["total"], 3);
        assert_eq!(
            e.to_string(),
            "This PDF has 3 pages, so it can be split into at most 3 files."
        );
    }
}
