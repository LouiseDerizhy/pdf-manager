//! PDFs the operating system hands to the app: "Open with", or a double click on a
//! `.pdf` once the installer has registered the file association.
//!
//! On desktop the paths arrive as command-line arguments, at start-up or from a second
//! launch that the single-instance plugin forwards to the running app. On Android they
//! arrive as content URIs in a VIEW intent, which Tauri reports as `RunEvent::Opened`.
//! They are queued here and the frontend drains the queue: once when it starts and again
//! on every `open-files` event, so a file that arrives before the page has loaded is not
//! lost.

use std::sync::Mutex;

use tauri::State;

use crate::files::PickedFile;

/// Emitted (without payload) when new files were queued; the frontend then drains them.
pub const OPEN_FILES_EVENT: &str = "open-files";

#[derive(Default)]
pub struct LaunchFiles(Mutex<Vec<PickedFile>>);

impl LaunchFiles {
    pub fn push(&self, files: Vec<PickedFile>) {
        self.0.lock().expect("launch lock").extend(files);
    }
}

/// The readable PDF files among command-line arguments (without the program name).
/// Flags are skipped and relative paths are resolved against `cwd`.
#[cfg(any(desktop, test))]
pub fn pdfs_from_args<I: IntoIterator<Item = String>>(
    args: I,
    cwd: &std::path::Path,
) -> Vec<PickedFile> {
    args.into_iter()
        .filter(|a| !a.starts_with('-') && a.to_lowercase().ends_with(".pdf"))
        .map(|a| {
            let p = std::path::PathBuf::from(a);
            if p.is_absolute() { p } else { cwd.join(p) }
        })
        .filter_map(|p| PickedFile::from_path(&p))
        .collect()
}

/// Files queued since the last call.
#[tauri::command]
pub fn take_launch_files(state: State<'_, LaunchFiles>) -> Vec<PickedFile> {
    std::mem::take(&mut *state.0.lock().expect("launch lock"))
}

/// A second launch (e.g. "Open with" while the app runs): bring the window forward and
/// queue the files it was given.
#[cfg(desktop)]
pub fn second_instance<R: tauri::Runtime>(
    app: &tauri::AppHandle<R>,
    argv: Vec<String>,
    cwd: String,
) {
    use tauri::{Emitter, Manager};

    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
    let files = pdfs_from_args(argv.into_iter().skip(1), std::path::Path::new(&cwd));
    if !files.is_empty() {
        app.state::<LaunchFiles>().push(files);
        let _ = app.emit(OPEN_FILES_EVENT, ());
    }
}

/// Android "Open with": content URIs from a VIEW intent, at start-up or while running.
#[cfg(target_os = "android")]
pub fn opened<R: tauri::Runtime>(app: &tauri::AppHandle<R>, urls: Vec<tauri::Url>) {
    use tauri::{Emitter, Manager};

    let files: Vec<PickedFile> = urls
        .iter()
        .filter(|u| u.scheme() == "content")
        .filter_map(|u| crate::files::android_describe_uri(app, u.as_str()))
        .collect();
    if !files.is_empty() {
        app.state::<LaunchFiles>().push(files);
        let _ = app.emit(OPEN_FILES_EVENT, ());
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::files::FileRef;
    use std::path::Path;

    #[test]
    fn picks_readable_pdfs_and_resolves_relative_paths() {
        let dir = std::env::temp_dir().join(format!("pdfm-launch-{}", std::process::id()));
        std::fs::create_dir_all(dir.join("sub")).unwrap();
        std::fs::write(dir.join("a.pdf"), b"%PDF-1.7").unwrap();
        std::fs::write(dir.join("sub").join("B.PDF"), b"%PDF-1.7 b").unwrap();
        std::fs::write(dir.join("notes.txt"), b"x").unwrap();

        let args = [
            dir.join("a.pdf").to_string_lossy().into_owned(), // absolute
            "sub/B.PDF".into(),                               // relative, upper case
            "notes.txt".into(),                               // not a PDF
            "missing.pdf".into(),                             // does not exist
            "--flag.pdf".into(),                              // a flag, not a file
        ];
        let files = pdfs_from_args(args.map(String::from), &dir);

        let names: Vec<_> = files.iter().map(|f| f.name.as_str()).collect();
        assert_eq!(names, ["a.pdf", "B.PDF"]);
        assert_eq!(files[1].size, 10);
        match &files[1].file {
            FileRef::Path { path } => assert!(Path::new(path).is_absolute()),
            other => panic!("expected a path, got {other:?}"),
        }
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn take_drains_the_queue() {
        let q = LaunchFiles::default();
        q.push(vec![PickedFile {
            file: FileRef::Path {
                path: "x.pdf".into(),
            },
            name: "x.pdf".into(),
            size: 1,
            modified: None,
        }]);
        assert_eq!(std::mem::take(&mut *q.0.lock().unwrap()).len(), 1);
        assert!(q.0.lock().unwrap().is_empty());
    }
}
