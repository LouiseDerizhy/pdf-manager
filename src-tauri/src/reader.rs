//! Random access to an opened PDF for the Reader (PDF.js range transport).
//!
//! The webview never gets a path-based read primitive: it asks to open a
//! `FileRef` the user chose (picker, drop, recent list) and then reads byte
//! ranges of *that* handle only. Large files are never loaded whole.

use std::collections::HashMap;
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::sync::Mutex;
use std::sync::atomic::{AtomicU32, Ordering};

use serde::Serialize;
use tauri::ipc::Response;
use tauri::{AppHandle, Runtime, State};

use crate::error::{AppError, IoCode};
use crate::files::{self, FileRef};

/// Largest range served in one call (PDF.js asks for 64 KiB – a few MiB).
const MAX_RANGE: u64 = 16 * 1024 * 1024;
/// Open handles kept at most (thumbnails in Split/Merge open several files).
const MAX_OPEN: usize = 32;

#[derive(Default)]
pub struct Readers {
    next: AtomicU32,
    open: Mutex<HashMap<u32, (File, u64)>>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenedFile {
    pub handle: u32,
    pub length: u64,
}

type CmdResult<T> = Result<T, AppError>;

#[tauri::command]
pub async fn open_reader<R: Runtime>(
    app: AppHandle<R>,
    readers: State<'_, Readers>,
    file: FileRef,
) -> CmdResult<OpenedFile> {
    let f = files::open_readable(&app, &file)?;
    let length = f
        .metadata()
        .map(|m| m.len())
        .map_err(|e| AppError::io_msg(IoCode::Read, e))?;
    let handle = readers.next.fetch_add(1, Ordering::Relaxed) + 1;
    let mut open = readers.open.lock().expect("readers lock");
    if open.len() >= MAX_OPEN {
        // Drop the oldest handle; the frontend reopens on demand.
        if let Some(&oldest) = open.keys().min() {
            open.remove(&oldest);
        }
    }
    open.insert(handle, (f, length));
    Ok(OpenedFile { handle, length })
}

/// Bytes `[start, end)` of an opened file, as a binary IPC response.
#[tauri::command]
pub async fn read_range(
    readers: State<'_, Readers>,
    handle: u32,
    start: u64,
    end: u64,
) -> CmdResult<Response> {
    let mut open = readers.open.lock().expect("readers lock");
    let (file, length) = open.get_mut(&handle).ok_or_else(|| {
        AppError::plain(
            IoCode::NotOpen,
            "This file is no longer open. Open it again.",
        )
    })?;
    let end = end.min(*length);
    if start > end || end - start > MAX_RANGE {
        return Err(AppError::plain(
            IoCode::BadRange,
            format!("Invalid read range {start}..{end}."),
        ));
    }
    let mut buf = vec![0; (end - start) as usize];
    file.seek(SeekFrom::Start(start))
        .and_then(|_| file.read_exact(&mut buf))
        .map_err(|e| AppError::io_msg(IoCode::Read, e))?;
    Ok(Response::new(buf))
}

#[tauri::command]
pub fn close_reader(readers: State<'_, Readers>, handle: u32) {
    readers.open.lock().expect("readers lock").remove(&handle);
}
