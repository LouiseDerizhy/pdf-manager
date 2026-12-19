//! Platform file access. Desktop uses paths; Android uses Storage Access Framework URIs.
//!
//! The rest of the app only sees [`FileRef`] / [`DirRef`] and bytes, so `pdf-core`
//! never touches the file system.

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::error::{AppError, IoCode};

/// A file chosen by the user.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, Hash)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum FileRef {
    Path {
        path: String,
    },
    /// Android content URI (shape of `tauri_plugin_android_fs::FsUri`).
    #[serde(rename_all = "camelCase")]
    Uri {
        uri: String,
        document_top_tree_uri: Option<String>,
    },
    /// Android only, as an output folder: `Documents/PDF Manager` in shared storage,
    /// written through MediaStore. Needs no folder picker, so it works on devices whose
    /// system folder picker is broken; it is the default output folder on Android.
    AppDocuments,
}

/// Folder inside the shared Documents folder for [`FileRef::AppDocuments`].
pub const APP_DOCUMENTS_FOLDER: &str = "PDF Manager";

/// An output folder chosen by the user (or derived from the input file on desktop).
pub type DirRef = FileRef;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PickedFile {
    pub file: FileRef,
    pub name: String,
    pub size: u64,
    /// Last modified, in milliseconds since the Unix epoch (for "sort by date").
    pub modified: Option<u64>,
}

/// Milliseconds since the Unix epoch.
pub fn epoch_ms(t: std::time::SystemTime) -> Option<u64> {
    t.duration_since(std::time::UNIX_EPOCH)
        .ok()
        .map(|d| d.as_millis() as u64)
}

impl PickedFile {
    /// Describe a file on disk; `None` if it is not a readable regular file.
    pub fn from_path(path: &std::path::Path) -> Option<Self> {
        let meta = std::fs::metadata(path).ok()?;
        meta.is_file().then(|| PickedFile {
            name: path
                .file_name()
                .map(|n| n.to_string_lossy().into_owned())
                .unwrap_or_default(),
            size: meta.len(),
            modified: meta.modified().ok().and_then(epoch_ms),
            file: FileRef::Path {
                path: path.to_string_lossy().into_owned(),
            },
        })
    }
}

#[derive(Debug, Clone, Copy, Default, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum ConflictPolicy {
    /// Add ` (2)`, ` (3)`, ... (default, SPEC G5).
    #[default]
    Rename,
    Overwrite,
    Skip,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WrittenFile {
    pub file: Option<FileRef>,
    pub name: String,
    pub bytes: u64,
    /// `true` when the file was not written because of [`ConflictPolicy::Skip`].
    pub skipped: bool,
}

pub fn read_bytes<R: tauri::Runtime>(
    app: &tauri::AppHandle<R>,
    file: &FileRef,
) -> Result<Vec<u8>, AppError> {
    match file {
        FileRef::Path { path } => {
            std::fs::read(path).map_err(|e| AppError::io(IoCode::Read, path, e))
        }
        FileRef::Uri { .. } => android::read(app, file),
        FileRef::AppDocuments => Err(not_a_file(IoCode::Read)),
    }
}

/// Open a file for random access (Reader range requests).
pub fn open_readable<R: tauri::Runtime>(
    app: &tauri::AppHandle<R>,
    file: &FileRef,
) -> Result<std::fs::File, AppError> {
    match file {
        FileRef::Path { path } => {
            std::fs::File::open(path).map_err(|e| AppError::io(IoCode::Open, path, e))
        }
        FileRef::Uri { .. } => android::open_readable(app, file),
        FileRef::AppDocuments => Err(not_a_file(IoCode::Open)),
    }
}

fn not_a_file(code: IoCode) -> AppError {
    AppError::plain(
        code,
        format!("Documents/{APP_DOCUMENTS_FOLDER} is a folder, not a file."),
    )
}

/// Default output folder: the folder of the source file on desktop. Android gives no
/// usable parent for a picked file, so there it is `Documents/PDF Manager`.
pub fn default_output_dir(file: &FileRef) -> Option<DirRef> {
    match file {
        FileRef::Path { path } => Path::new(path).parent().map(|p| FileRef::Path {
            path: p.to_string_lossy().into_owned(),
        }),
        FileRef::Uri { .. } => Some(FileRef::AppDocuments),
        FileRef::AppDocuments => None,
    }
}

/// Write `bytes` as `name` inside `dir`, following `policy`.
/// Inputs listed in `protected` are never overwritten, whatever the policy (rule 3).
pub fn write_output<R: tauri::Runtime>(
    app: &tauri::AppHandle<R>,
    dir: &DirRef,
    sub_dir: Option<&str>,
    name: &str,
    bytes: &[u8],
    policy: ConflictPolicy,
    protected: &[FileRef],
) -> Result<WrittenFile, AppError> {
    match dir {
        FileRef::Path { path } => {
            let mut dir = PathBuf::from(path);
            if let Some(sub) = sub_dir {
                dir.push(sub);
                std::fs::create_dir_all(&dir)
                    .map_err(|e| AppError::io(IoCode::CreateFolder, &dir, e))?;
            }
            desktop::write(&dir, name, bytes, policy, protected)
        }
        FileRef::Uri { .. } => android::write(app, dir, sub_dir, name, bytes),
        FileRef::AppDocuments => android::write_app_documents(app, sub_dir, name, bytes),
    }
}

mod desktop {
    use std::io::Write;
    use std::path::{Path, PathBuf};
    use std::sync::atomic::{AtomicU64, Ordering};

    use super::{ConflictPolicy, FileRef, WrittenFile};
    use crate::error::{AppError, IoCode};

    pub fn write(
        dir: &Path,
        name: &str,
        bytes: &[u8],
        policy: ConflictPolicy,
        protected: &[FileRef],
    ) -> Result<WrittenFile, AppError> {
        let is_protected = |p: &Path| {
            protected.iter().any(|f| match f {
                FileRef::Path { path } => same_file(Path::new(path), p),
                _ => false,
            })
        };
        let mut target = dir.join(name);
        if target.exists() {
            match policy {
                ConflictPolicy::Skip if !is_protected(&target) => {
                    return Ok(WrittenFile {
                        file: Some(path_ref(&target)),
                        name: name.to_string(),
                        bytes: 0,
                        skipped: true,
                    });
                }
                ConflictPolicy::Overwrite if !is_protected(&target) => {}
                _ => target = free_name(dir, name),
            }
        }
        atomic_write(&target, bytes).map_err(|e| AppError::io(IoCode::Write, &target, e))?;
        Ok(WrittenFile {
            name: target
                .file_name()
                .map(|n| n.to_string_lossy().into_owned())
                .unwrap_or_default(),
            file: Some(path_ref(&target)),
            bytes: bytes.len() as u64,
            skipped: false,
        })
    }

    fn path_ref(p: &Path) -> FileRef {
        FileRef::Path {
            path: p.to_string_lossy().into_owned(),
        }
    }

    fn same_file(a: &Path, b: &Path) -> bool {
        match (a.canonicalize(), b.canonicalize()) {
            (Ok(a), Ok(b)) => a == b,
            _ => a == b,
        }
    }

    /// `name (2).pdf`, `name (3).pdf`, ... — the first that does not exist.
    pub fn free_name(dir: &Path, name: &str) -> PathBuf {
        let (stem, ext) = match name.rfind('.') {
            Some(i) if i > 0 => (&name[..i], &name[i..]),
            _ => (name, ""),
        };
        (2..)
            .map(|k| dir.join(format!("{stem} ({k}){ext}")))
            .find(|p| !p.exists())
            .expect("unbounded search")
    }

    /// Write to a temporary file in the same folder, flush, then rename over the target,
    /// so a crash or full disk never leaves a half-written PDF under the final name.
    pub fn atomic_write(target: &Path, bytes: &[u8]) -> std::io::Result<()> {
        static COUNTER: AtomicU64 = AtomicU64::new(0);
        let dir = target.parent().unwrap_or(Path::new("."));
        let tmp = dir.join(format!(
            ".pdfm-{}-{}.tmp",
            std::process::id(),
            COUNTER.fetch_add(1, Ordering::Relaxed)
        ));
        let result = (|| {
            let mut f = std::fs::File::create_new(&tmp)?;
            f.write_all(bytes)?;
            f.sync_all()?;
            drop(f);
            std::fs::rename(&tmp, target)
        })();
        if result.is_err() {
            let _ = std::fs::remove_file(&tmp);
        }
        result
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        fn tmpdir(tag: &str) -> PathBuf {
            let d = std::env::temp_dir().join(format!("pdfm-test-{tag}-{}", std::process::id()));
            let _ = std::fs::remove_dir_all(&d);
            std::fs::create_dir_all(&d).unwrap();
            d
        }

        #[test]
        fn rename_policy_adds_suffix() {
            let d = tmpdir("rename");
            std::fs::write(d.join("a.pdf"), b"old").unwrap();
            let w = write(&d, "a.pdf", b"new", ConflictPolicy::Rename, &[]).unwrap();
            assert_eq!(w.name, "a (2).pdf");
            assert_eq!(std::fs::read(d.join("a.pdf")).unwrap(), b"old");
            assert_eq!(std::fs::read(d.join("a (2).pdf")).unwrap(), b"new");
            let w = write(&d, "a.pdf", b"x", ConflictPolicy::Rename, &[]).unwrap();
            assert_eq!(w.name, "a (3).pdf");
        }

        #[test]
        fn overwrite_and_skip() {
            let d = tmpdir("overwrite");
            std::fs::write(d.join("a.pdf"), b"old").unwrap();
            let w = write(&d, "a.pdf", b"new", ConflictPolicy::Overwrite, &[]).unwrap();
            assert_eq!(w.name, "a.pdf");
            assert_eq!(std::fs::read(d.join("a.pdf")).unwrap(), b"new");
            let w = write(&d, "a.pdf", b"newer", ConflictPolicy::Skip, &[]).unwrap();
            assert!(w.skipped);
            assert_eq!(std::fs::read(d.join("a.pdf")).unwrap(), b"new");
        }

        #[test]
        fn source_file_is_never_overwritten() {
            let d = tmpdir("protect");
            let src = d.join("in.pdf");
            std::fs::write(&src, b"original").unwrap();
            let protected = [path_ref(&src)];
            for policy in [ConflictPolicy::Overwrite, ConflictPolicy::Skip] {
                let w = write(&d, "in.pdf", b"output", policy, &protected).unwrap();
                assert!(!w.skipped);
                assert_ne!(w.name, "in.pdf");
            }
            assert_eq!(std::fs::read(&src).unwrap(), b"original");
        }

        #[test]
        fn atomic_write_leaves_no_temp_files() {
            let d = tmpdir("atomic");
            atomic_write(&d.join("x.pdf"), b"data").unwrap();
            let names: Vec<_> = std::fs::read_dir(&d)
                .unwrap()
                .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
                .collect();
            assert_eq!(names, vec!["x.pdf"]);
        }
    }
}

#[cfg(target_os = "android")]
mod android {
    use tauri_plugin_android_fs::{AndroidFsExt, FsUri, PublicGeneralPurposeDir};

    use super::{APP_DOCUMENTS_FOLDER, DirRef, FileRef, PickedFile, WrittenFile};
    use crate::error::{AppError, IoCode};

    pub fn to_fs_uri(f: &FileRef) -> Option<FsUri> {
        match f {
            FileRef::Uri {
                uri,
                document_top_tree_uri,
            } => Some(FsUri {
                uri: uri.clone(),
                document_top_tree_uri: document_top_tree_uri.clone(),
            }),
            _ => None,
        }
    }

    pub fn from_fs_uri(u: FsUri) -> FileRef {
        FileRef::Uri {
            uri: u.uri,
            document_top_tree_uri: u.document_top_tree_uri,
        }
    }

    fn err(code: IoCode, e: impl std::fmt::Display) -> AppError {
        AppError::io_msg(code, e)
    }

    pub fn read<R: tauri::Runtime>(
        app: &tauri::AppHandle<R>,
        f: &FileRef,
    ) -> Result<Vec<u8>, AppError> {
        let uri = to_fs_uri(f).ok_or_else(|| err(IoCode::Read, "not a content URI"))?;
        app.android_fs()
            .read(&uri)
            .map_err(|e| err(IoCode::Read, e))
    }

    pub fn open_readable<R: tauri::Runtime>(
        app: &tauri::AppHandle<R>,
        f: &FileRef,
    ) -> Result<std::fs::File, AppError> {
        let uri = to_fs_uri(f).ok_or_else(|| err(IoCode::Open, "not a content URI"))?;
        app.android_fs()
            .open_file_readable(&uri)
            .map_err(|e| err(IoCode::Open, e))
    }

    pub fn write<R: tauri::Runtime>(
        app: &tauri::AppHandle<R>,
        dir: &DirRef,
        sub_dir: Option<&str>,
        name: &str,
        bytes: &[u8],
    ) -> Result<WrittenFile, AppError> {
        let dir = to_fs_uri(dir).ok_or_else(|| err(IoCode::Open, "not a content URI"))?;
        let fs = app.android_fs();
        let rel = match sub_dir {
            Some(s) => format!("{s}/{name}"),
            None => name.to_string(),
        };
        // SAF providers pick a free name themselves (usually "name (1).pdf").
        let uri = fs
            .create_new_file(&dir, &rel, Some("application/pdf"))
            .map_err(|e| err(IoCode::Write, e))?;
        if let Err(e) = fs.write(&uri, bytes) {
            let _ = fs.remove_file(&uri);
            return Err(err(IoCode::Write, e));
        }
        let final_name = fs.get_name(&uri).unwrap_or_else(|_| name.to_string());
        Ok(WrittenFile {
            file: Some(from_fs_uri(uri)),
            name: final_name,
            bytes: bytes.len() as u64,
            skipped: false,
        })
    }

    /// Write into `Documents/PDF Manager[/sub_dir]` through MediaStore. The file stays
    /// pending (invisible to other apps) until it is complete, and is removed on failure,
    /// so a half-written PDF never shows up under its name. MediaStore picks a free name.
    pub fn write_app_documents<R: tauri::Runtime>(
        app: &tauri::AppHandle<R>,
        sub_dir: Option<&str>,
        name: &str,
        bytes: &[u8],
    ) -> Result<WrittenFile, AppError> {
        let fs = app.android_fs();
        let public = fs.public_storage();
        // Android 9 and older need the storage permission; newer versions always pass.
        if !public.check_permission().unwrap_or(false)
            && !public
                .request_permission()
                .map_err(|e| err(IoCode::Write, e))?
        {
            return Err(AppError::plain(
                IoCode::Write,
                "Storage permission was not granted.",
            ));
        }
        let mut rel = std::path::PathBuf::from(APP_DOCUMENTS_FOLDER);
        if let Some(s) = sub_dir {
            rel.push(s);
        }
        rel.push(name);
        let uri = public
            .create_new_file_with_pending(
                None,
                PublicGeneralPurposeDir::Documents,
                &rel,
                Some("application/pdf"),
            )
            .map_err(|e| err(IoCode::Write, e))?;
        let done = fs
            .write(&uri, bytes)
            .and_then(|_| public.set_pending(&uri, false));
        if let Err(e) = done {
            let _ = fs.remove_file(&uri);
            return Err(err(IoCode::Write, e));
        }
        let final_name = fs.get_name(&uri).unwrap_or_else(|_| name.to_string());
        Ok(WrittenFile {
            file: Some(from_fs_uri(uri)),
            name: final_name,
            bytes: bytes.len() as u64,
            skipped: false,
        })
    }

    pub fn pick_pdfs<R: tauri::Runtime>(
        app: &tauri::AppHandle<R>,
        multiple: bool,
    ) -> Result<Vec<PickedFile>, AppError> {
        let picker = app.android_fs().picker();
        let uris = if multiple {
            picker.pick_files(None, &["application/pdf"], false)
        } else {
            picker
                .pick_file(None, &["application/pdf"], false)
                .map(|o| o.into_iter().collect())
        }
        .map_err(|e| err(IoCode::FilePicker, e))?;
        let fs = app.android_fs();
        Ok(uris
            .into_iter()
            .map(|u| {
                // Keep read access after a restart so the Reader's recent list can reopen it.
                let _ = picker.persist_uri_permission(&u);
                let modified = match fs.get_metadata(&u) {
                    Ok(tauri_plugin_android_fs::Entry::File { last_modified, .. }) => {
                        super::epoch_ms(last_modified)
                    }
                    _ => None,
                };
                PickedFile {
                    name: fs.get_name_or_last_path_segment(&u),
                    size: fs.get_len(&u).unwrap_or(0),
                    modified,
                    file: from_fs_uri(u),
                }
            })
            .collect())
    }

    /// Describe a content URI another app handed over ("Open with"); `None` if it is not
    /// a readable PDF.
    pub fn describe_uri<R: tauri::Runtime>(
        app: &tauri::AppHandle<R>,
        uri: &str,
    ) -> Option<PickedFile> {
        let u = FsUri {
            uri: uri.to_string(),
            document_top_tree_uri: None,
        };
        let fs = app.android_fs();
        let name = fs.get_name_or_last_path_segment(&u);
        let is_pdf = fs.get_mime_type(&u).is_ok_and(|m| m == "application/pdf")
            || name.to_lowercase().ends_with(".pdf");
        if !is_pdf {
            return None;
        }
        // Fails when the grant does not allow reading.
        let size = fs.get_len(&u).ok()?;
        // The grant usually lasts only while the app runs; keep it when the sender allows.
        let _ = fs.picker().persist_uri_permission(&u);
        let modified = match fs.get_metadata(&u) {
            Ok(tauri_plugin_android_fs::Entry::File { last_modified, .. }) => {
                super::epoch_ms(last_modified)
            }
            _ => None,
        };
        Some(PickedFile {
            name,
            size,
            modified,
            file: from_fs_uri(u),
        })
    }

    pub fn pick_dir<R: tauri::Runtime>(
        app: &tauri::AppHandle<R>,
    ) -> Result<Option<DirRef>, AppError> {
        let picker = app.android_fs().picker();
        let dir = picker
            .pick_dir(None, false)
            .map_err(|e| err(IoCode::FolderPicker, e))?;
        // Remember access across restarts: the folder is reused as the default (SPEC G4).
        if let Some(d) = &dir {
            let _ = picker.persist_uri_permission(d);
        }
        Ok(dir.map(from_fs_uri))
    }
}

#[cfg(not(target_os = "android"))]
mod android {
    use super::{DirRef, FileRef, PickedFile, WrittenFile};
    use crate::error::{AppError, IoCode};

    fn unsupported() -> AppError {
        AppError::plain(
            IoCode::UriUnsupported,
            "Content URIs are only supported on Android.",
        )
    }
    pub fn read<R: tauri::Runtime>(
        _: &tauri::AppHandle<R>,
        _: &FileRef,
    ) -> Result<Vec<u8>, AppError> {
        Err(unsupported())
    }
    pub fn open_readable<R: tauri::Runtime>(
        _: &tauri::AppHandle<R>,
        _: &FileRef,
    ) -> Result<std::fs::File, AppError> {
        Err(unsupported())
    }
    pub fn write<R: tauri::Runtime>(
        _: &tauri::AppHandle<R>,
        _: &DirRef,
        _: Option<&str>,
        _: &str,
        _: &[u8],
    ) -> Result<WrittenFile, AppError> {
        Err(unsupported())
    }
    pub fn write_app_documents<R: tauri::Runtime>(
        _: &tauri::AppHandle<R>,
        _: Option<&str>,
        _: &str,
        _: &[u8],
    ) -> Result<WrittenFile, AppError> {
        Err(unsupported())
    }
    #[allow(dead_code)]
    pub fn pick_pdfs<R: tauri::Runtime>(
        _: &tauri::AppHandle<R>,
        _: bool,
    ) -> Result<Vec<PickedFile>, AppError> {
        Err(unsupported())
    }
    #[allow(dead_code)]
    pub fn pick_dir<R: tauri::Runtime>(
        _: &tauri::AppHandle<R>,
    ) -> Result<Option<DirRef>, AppError> {
        Err(unsupported())
    }
}

#[cfg(target_os = "android")]
pub use android::describe_uri as android_describe_uri;
pub use android::{pick_dir as android_pick_dir, pick_pdfs as android_pick_pdfs};

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn app_documents_serializes_as_a_bare_kind() {
        let json = serde_json::to_string(&FileRef::AppDocuments).unwrap();
        assert_eq!(json, r#"{"kind":"appDocuments"}"#);
        let back: FileRef = serde_json::from_str(&json).unwrap();
        assert_eq!(back, FileRef::AppDocuments);
    }

    #[test]
    fn default_output_dir_per_platform() {
        let uri = FileRef::Uri {
            uri: "content://x/document/1".into(),
            document_top_tree_uri: None,
        };
        assert_eq!(default_output_dir(&uri), Some(FileRef::AppDocuments));
        let dir = std::env::temp_dir();
        let file = FileRef::Path {
            path: dir.join("a.pdf").to_string_lossy().into_owned(),
        };
        assert_eq!(
            default_output_dir(&file),
            Some(FileRef::Path {
                path: dir
                    .to_string_lossy()
                    .trim_end_matches(['\\', '/'])
                    .to_string()
            })
        );
        assert_eq!(default_output_dir(&FileRef::AppDocuments), None);
    }
}
