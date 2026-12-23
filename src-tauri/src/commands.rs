//! Tauri commands. They only move data between the UI, the file system and `pdf-core`.

use pdf_core::extract::ExtractOptions;
use pdf_core::{FnSink, PdfInfo, Progress};
use serde::{Deserialize, Serialize};
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager, Runtime, State};

use crate::error::{AppError, IoCode};
use crate::files::{self, ConflictPolicy, DirRef, FileRef, PickedFile, WrittenFile};
use crate::jobs::Jobs;

type CmdResult<T> = Result<T, AppError>;

/// Run blocking work off the main thread.
async fn blocking<T: Send + 'static>(
    f: impl FnOnce() -> CmdResult<T> + Send + 'static,
) -> CmdResult<T> {
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|e| AppError::io_msg(IoCode::Background, e))?
}

#[tauri::command]
pub async fn pick_pdfs<R: Runtime>(
    app: AppHandle<R>,
    multiple: bool,
) -> CmdResult<Vec<PickedFile>> {
    blocking(move || {
        if cfg!(target_os = "android") {
            return files::android_pick_pdfs(&app, multiple);
        }
        pick_pdfs_desktop(&app, multiple)
    })
    .await
}

#[cfg(desktop)]
fn pick_pdfs_desktop<R: Runtime>(app: &AppHandle<R>, multiple: bool) -> CmdResult<Vec<PickedFile>> {
    use tauri_plugin_dialog::DialogExt;
    let dialog = app.dialog().file().add_filter("PDF", &["pdf"]);
    let picked = if multiple {
        dialog.blocking_pick_files().unwrap_or_default()
    } else {
        dialog.blocking_pick_file().into_iter().collect()
    };
    Ok(picked
        .into_iter()
        .filter_map(|fp| fp.into_path().ok())
        .filter_map(|p| PickedFile::from_path(&p))
        .collect())
}

#[cfg(mobile)]
fn pick_pdfs_desktop<R: Runtime>(_: &AppHandle<R>, _: bool) -> CmdResult<Vec<PickedFile>> {
    Ok(Vec::new())
}

/// Describe files dropped onto the window (desktop gives paths).
#[tauri::command]
pub async fn describe_paths(paths: Vec<String>) -> CmdResult<Vec<PickedFile>> {
    Ok(paths
        .into_iter()
        .filter(|p| p.to_lowercase().ends_with(".pdf"))
        .filter_map(|p| PickedFile::from_path(std::path::Path::new(&p)))
        .collect())
}

#[tauri::command]
pub async fn pick_output_dir<R: Runtime>(app: AppHandle<R>) -> CmdResult<Option<DirRef>> {
    blocking(move || {
        if cfg!(target_os = "android") {
            return files::android_pick_dir(&app);
        }
        pick_dir_desktop(&app)
    })
    .await
}

#[cfg(desktop)]
fn pick_dir_desktop<R: Runtime>(app: &AppHandle<R>) -> CmdResult<Option<DirRef>> {
    use tauri_plugin_dialog::DialogExt;
    Ok(app
        .dialog()
        .file()
        .blocking_pick_folder()
        .and_then(|fp| fp.into_path().ok())
        .map(|p| FileRef::Path {
            path: p.to_string_lossy().into_owned(),
        }))
}

#[cfg(mobile)]
fn pick_dir_desktop<R: Runtime>(_: &AppHandle<R>) -> CmdResult<Option<DirRef>> {
    Ok(None)
}

/// Default output folder for a file: its own folder on desktop, `Documents/PDF Manager`
/// on Android.
#[tauri::command]
pub fn default_output_dir(file: FileRef) -> Option<DirRef> {
    files::default_output_dir(&file)
}

#[tauri::command]
pub async fn inspect_file<R: Runtime>(
    app: AppHandle<R>,
    file: FileRef,
    password: Option<String>,
) -> CmdResult<PdfInfo> {
    blocking(move || {
        let bytes = files::read_bytes(&app, &file)?;
        Ok(pdf_core::inspect(&bytes, password.as_deref())?)
    })
    .await
}

/// Page groups for "split by maximum size" (estimated; see `pdf_core::size`).
#[tauri::command]
pub async fn size_groups<R: Runtime>(
    app: AppHandle<R>,
    file: FileRef,
    password: Option<String>,
    max_bytes: u64,
) -> CmdResult<pdf_core::SizeGroups> {
    blocking(move || {
        let bytes = files::read_bytes(&app, &file)?;
        Ok(pdf_core::size_groups(
            &bytes,
            password.as_deref(),
            max_bytes,
            &pdf_core::NoProgress,
        )?)
    })
    .await
}

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "event", rename_all = "camelCase")]
pub enum JobEvent {
    Started { job_id: u32 },
    Progress(Progress),
    Written(WrittenFile),
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SplitGroupsArgs {
    pub input: FileRef,
    pub password: Option<String>,
    /// 1-based pages per output.
    pub groups: Vec<Vec<u32>>,
    /// Final file names, one per group (already sanitized by the naming preview).
    pub names: Vec<String>,
    pub output_dir: DirRef,
    pub sub_dir: Option<String>,
    #[serde(default)]
    pub conflict: ConflictPolicy,
    #[serde(default)]
    pub keep_metadata: bool,
    #[serde(default)]
    pub keep_bookmarks: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct JobResult {
    pub written: Vec<WrittenFile>,
}

/// Execute a split: one output per group. Progress and each written file are streamed
/// on `channel`; the job can be cancelled with `cancel_job`.
#[tauri::command]
pub async fn split_groups<R: Runtime>(
    app: AppHandle<R>,
    args: SplitGroupsArgs,
    channel: Channel<JobEvent>,
) -> CmdResult<JobResult> {
    if args.names.len() != args.groups.len() {
        return Err(pdf_core::PdfError::from(pdf_core::PlanIssue::NamesMismatch).into());
    }
    blocking(move || {
        let jobs = app.state::<Jobs>();
        let job = jobs.start();
        let _ = channel.send(JobEvent::Started { job_id: job.id });
        let bytes = files::read_bytes(&app, &args.input)?;
        let ch = channel.clone();
        let sink = FnSink::new(
            move |p: Progress| {
                let _ = ch.send(JobEvent::Progress(p));
            },
            Some(job.token.clone()),
        );
        let mut written = Vec::new();
        let protected = [args.input.clone()];
        pdf_core::split_groups(
            &bytes,
            args.password.as_deref(),
            &args.groups,
            ExtractOptions {
                keep_metadata: args.keep_metadata,
                keep_bookmarks: args.keep_bookmarks,
            },
            &sink,
            &mut |i, out| {
                let w = files::write_output(
                    &app,
                    &args.output_dir,
                    args.sub_dir.as_deref(),
                    &args.names[i],
                    &out,
                    args.conflict,
                    &protected,
                )
                .map_err(|e| pdf_core::PdfError::Write {
                    detail: e.to_string(),
                })?;
                let _ = channel.send(JobEvent::Written(w.clone()));
                written.push(w);
                Ok(())
            },
        )?;
        Ok(JobResult { written })
    })
    .await
}

/// Build a merge plan from the inputs' page information. Pure and fast.
#[tauri::command]
pub fn preview_merge(
    pages: Vec<Vec<pdf_core::PageInfo>>,
    request: pdf_core::MergeRequest,
) -> CmdResult<pdf_core::MergePlan> {
    Ok(pdf_core::preview_merge(&pages, &request)?)
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MergeArgs {
    pub inputs: Vec<FileRef>,
    #[serde(default)]
    pub passwords: Vec<Option<String>>,
    /// The plan shown to the user (from `preview_merge`).
    pub plan: pdf_core::MergePlan,
    pub output_dir: DirRef,
    pub file_name: String,
    #[serde(default)]
    pub conflict: ConflictPolicy,
}

/// Execute a merge plan into one new file. Inputs are read one at a time.
#[tauri::command]
pub async fn merge_files<R: Runtime>(
    app: AppHandle<R>,
    args: MergeArgs,
    channel: Channel<JobEvent>,
) -> CmdResult<JobResult> {
    if args.inputs.len() != args.plan.files.len() {
        return Err(pdf_core::PdfError::from(pdf_core::PlanIssue::FileListChanged).into());
    }
    blocking(move || {
        let jobs = app.state::<Jobs>();
        let job = jobs.start();
        let _ = channel.send(JobEvent::Started { job_id: job.id });
        let ch = channel.clone();
        let sink = FnSink::new(
            move |p: Progress| {
                let _ = ch.send(JobEvent::Progress(p));
            },
            Some(job.token.clone()),
        );
        let bytes = pdf_core::merge(
            &args.plan,
            &args.passwords,
            &mut |i| {
                files::read_bytes(&app, &args.inputs[i]).map_err(|e| match e {
                    crate::error::AppError::Pdf(p) => p,
                    other => pdf_core::PdfError::Read {
                        detail: other.to_string(),
                    },
                })
            },
            &sink,
        )?;
        let name = pdf_core::naming::sanitize_file_name(&args.file_name);
        let w = files::write_output(
            &app,
            &args.output_dir,
            None,
            &name,
            &bytes,
            args.conflict,
            &args.inputs,
        )?;
        let _ = channel.send(JobEvent::Written(w.clone()));
        Ok(JobResult { written: vec![w] })
    })
    .await
}

/// Build a split plan (SPEC G2: preview before running). Pure and fast: called while typing.
#[tauri::command]
pub fn preview_split(
    page_count: u32,
    outline: Vec<pdf_core::OutlineEntry>,
    request: pdf_core::SplitRequest,
) -> CmdResult<pdf_core::SplitPlan> {
    Ok(pdf_core::preview_split(page_count, &outline, &request)?)
}

/// Resolve output file names from the naming textarea (SPEC 1.3). Pure, no I/O.
#[tauri::command]
pub fn preview_names(
    text: String,
    outputs: Vec<pdf_core::naming::OutputInfo>,
    ctx: pdf_core::naming::NamingContext,
) -> pdf_core::naming::NamingResult {
    pdf_core::naming::resolve_names(&text, &outputs, &ctx)
}

/// "Fill from pattern": one line per output generated from `pattern`.
#[tauri::command]
pub fn fill_names(
    pattern: String,
    outputs: Vec<pdf_core::naming::OutputInfo>,
    ctx: pdf_core::naming::NamingContext,
) -> String {
    pdf_core::naming::fill_from_pattern(&pattern, &outputs, &ctx)
}

#[tauri::command]
pub fn cancel_job(jobs: State<'_, Jobs>, job_id: u32) -> bool {
    jobs.cancel(job_id)
}

/// Show a written file in the system file manager (desktop).
#[tauri::command]
pub fn reveal_file<R: Runtime>(app: AppHandle<R>, file: FileRef) -> CmdResult<()> {
    match file {
        #[cfg(desktop)]
        FileRef::Path { path } => {
            use tauri_plugin_opener::OpenerExt;
            app.opener()
                .reveal_item_in_dir(&path)
                .map_err(|e| AppError::io_msg(IoCode::RevealFolder, e))
        }
        _ => {
            let _ = app;
            Err(AppError::plain(
                IoCode::RevealUnsupported,
                "Opening the folder is not supported on this device.",
            ))
        }
    }
}

/// Fullscreen for reading and presenting. On phones the window is already the whole
/// screen, so there is nothing to change.
#[tauri::command]
pub fn set_fullscreen<R: Runtime>(window: tauri::WebviewWindow<R>, on: bool) -> CmdResult<()> {
    #[cfg(desktop)]
    window
        .set_fullscreen(on)
        .map_err(|e| AppError::io_msg(IoCode::Fullscreen, e))?;
    #[cfg(mobile)]
    let _ = (window, on);
    Ok(())
}

/// Open the print dialog on the page as it prints (the Reader has put the PDF's pages
/// there). Windows: the system Print dialog, through WebView2, instead of the Edge
/// print preview, so printers show their real state. macOS and Linux: the webview's
/// print, which is the system dialog there. Phones cannot print a page.
/// Async: a sync command runs on the main thread, which `with_webview` needs free.
#[tauri::command]
pub async fn print_page<R: Runtime>(window: tauri::WebviewWindow<R>) -> CmdResult<()> {
    #[cfg(windows)]
    return print_windows(&window);
    #[cfg(all(desktop, not(windows)))]
    return window
        .print()
        .map_err(|e| AppError::io_msg(IoCode::Print, e));
    #[cfg(mobile)]
    {
        let _ = window;
        Err(AppError::io_msg(
            IoCode::Print,
            "printing is not available on this device",
        ))
    }
}

#[cfg(windows)]
fn print_windows<R: Runtime>(window: &tauri::WebviewWindow<R>) -> CmdResult<()> {
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        COREWEBVIEW2_PRINT_DIALOG_KIND_SYSTEM, ICoreWebView2_16,
    };
    use windows_core::Interface;

    let (tx, rx) = std::sync::mpsc::channel();
    window
        .with_webview(move |webview| {
            // SAFETY: COM calls on the webview's own thread, which runs this closure.
            let shown = unsafe {
                webview
                    .controller()
                    .CoreWebView2()
                    .and_then(|core| core.cast::<ICoreWebView2_16>())
                    .and_then(|core| core.ShowPrintUI(COREWEBVIEW2_PRINT_DIALOG_KIND_SYSTEM))
            };
            let _ = tx.send(shown.map_err(|e| e.message()));
        })
        .map_err(|e| AppError::io_msg(IoCode::Print, e))?;
    // The dialog opens without blocking: the answer comes back at once.
    rx.recv_timeout(std::time::Duration::from_secs(10))
        .map_err(|e| AppError::io_msg(IoCode::Print, e))?
        .map_err(|e| AppError::io_msg(IoCode::Print, e))
}

// ---- compress ------------------------------------------------------------------------

/// What a PDF holds before compressing (images, resolution, extras). Read-only.
#[tauri::command]
pub async fn analyze_compress<R: Runtime>(
    app: AppHandle<R>,
    file: FileRef,
    password: Option<String>,
    options: pdf_core::CompressOptions,
) -> CmdResult<pdf_core::CompressAnalysis> {
    blocking(move || {
        let bytes = files::read_bytes(&app, &file)?;
        Ok(pdf_core::analyze(&bytes, password.as_deref(), &options)?)
    })
    .await
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CompressArgs {
    pub inputs: Vec<FileRef>,
    /// Display names of the inputs (for messages).
    pub names: Vec<String>,
    pub passwords: Vec<Option<String>>,
    /// Output file name per input.
    pub file_names: Vec<String>,
    pub options: pdf_core::CompressOptions,
    pub output_dir: DirRef,
    #[serde(default)]
    pub conflict: ConflictPolicy,
}

#[derive(Debug, Serialize)]
#[serde(
    tag = "event",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum CompressEvent {
    Started {
        job_id: u32,
    },
    Progress(Progress),
    /// One input finished. `written` is `None` when the original was kept (not smaller).
    Done {
        index: usize,
        report: pdf_core::CompressReport,
        written: Option<WrittenFile>,
    },
    /// One input failed; the batch goes on with the next file.
    Failed {
        index: usize,
        error: AppError,
    },
}

/// Compress files one after another (only one is in memory at a time). Per-file results
/// are streamed on `channel`; cancelling stops the batch.
#[tauri::command]
pub async fn compress_files<R: Runtime>(
    app: AppHandle<R>,
    args: CompressArgs,
    channel: Channel<CompressEvent>,
) -> CmdResult<()> {
    let n = args.inputs.len();
    if args.names.len() != n || args.passwords.len() != n || args.file_names.len() != n {
        return Err(pdf_core::PdfError::from(pdf_core::PlanIssue::FileListChanged).into());
    }
    if let Some(img) = &args.options.images {
        img.validate()?;
    }
    blocking(move || {
        let jobs = app.state::<Jobs>();
        let job = jobs.start();
        let _ = channel.send(CompressEvent::Started { job_id: job.id });
        for i in 0..n {
            let ch = channel.clone();
            let sink = FnSink::new(
                move |mut p: Progress| {
                    p.output = Some(i);
                    let _ = ch.send(CompressEvent::Progress(p));
                },
                Some(job.token.clone()),
            );
            let result = (|| -> CmdResult<CompressEvent> {
                let bytes = files::read_bytes(&app, &args.inputs[i])?;
                let (out, report) =
                    pdf_core::compress(&bytes, args.passwords[i].as_deref(), &args.options, &sink)?;
                drop(bytes);
                let written = match out {
                    Some(out) => Some(files::write_output(
                        &app,
                        &args.output_dir,
                        None,
                        &pdf_core::naming::sanitize_file_name(&args.file_names[i]),
                        &out,
                        args.conflict,
                        &args.inputs,
                    )?),
                    None => None,
                };
                Ok(CompressEvent::Done {
                    index: i,
                    report,
                    written,
                })
            })();
            match result {
                Ok(ev) => {
                    let _ = channel.send(ev);
                }
                Err(AppError::Pdf(pdf_core::PdfError::Cancelled)) => {
                    return Err(pdf_core::PdfError::Cancelled.into());
                }
                Err(error) => {
                    let error = match error {
                        AppError::Pdf(e) => AppError::Pdf(e.in_file(i, &args.names[i])),
                        other => other,
                    };
                    let _ = channel.send(CompressEvent::Failed { index: i, error });
                }
            }
        }
        Ok(())
    })
    .await
}

// ---- book view -----------------------------------------------------------------------

/// What "Save as book view" would change in `file`. Read-only.
#[tauri::command]
pub async fn preview_book_layout<R: Runtime>(
    app: AppHandle<R>,
    file: FileRef,
    password: Option<String>,
) -> CmdResult<pdf_core::BookLayoutPlan> {
    blocking(move || {
        let bytes = files::read_bytes(&app, &file)?;
        Ok(pdf_core::preview_book_layout(&bytes, password.as_deref())?)
    })
    .await
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BookLayoutArgs {
    pub input: FileRef,
    pub password: Option<String>,
    pub output_dir: DirRef,
    pub file_name: String,
    #[serde(default)]
    pub conflict: ConflictPolicy,
}

/// Write a copy of the PDF that opens as a two-page spread with the cover alone.
#[tauri::command]
pub async fn save_book_layout<R: Runtime>(
    app: AppHandle<R>,
    args: BookLayoutArgs,
) -> CmdResult<WrittenFile> {
    blocking(move || {
        let bytes = files::read_bytes(&app, &args.input)?;
        let out = pdf_core::save_book_layout(&bytes, args.password.as_deref())?;
        drop(bytes);
        files::write_output(
            &app,
            &args.output_dir,
            None,
            &pdf_core::naming::sanitize_file_name(&args.file_name),
            &out,
            args.conflict,
            std::slice::from_ref(&args.input),
        )
    })
    .await
}
