//! Small local preferences (recent files, reading positions, last output folders),
//! kept with tauri-plugin-store in the app data folder. Exposed through two
//! commands so the webview needs no store permission of its own.

use serde_json::{Map, Value};
use tauri::{AppHandle, Runtime};
use tauri_plugin_store::StoreExt;

use crate::error::{AppError, IoCode};

const FILE: &str = "prefs.json";
/// Keys the frontend may write; anything else is refused.
const KEYS: [&str; 4] = ["recent", "outputDirs", "reader", "marks"];
/// A runaway list must not grow the file without bound.
const MAX_VALUE_BYTES: usize = 512 * 1024;

fn err(e: impl std::fmt::Display) -> AppError {
    AppError::io_msg(IoCode::Settings, e)
}

#[tauri::command]
pub fn prefs_get<R: Runtime>(app: AppHandle<R>) -> Result<Map<String, Value>, AppError> {
    let store = app.store(FILE).map_err(err)?;
    Ok(store.entries().into_iter().collect())
}

#[tauri::command]
pub fn prefs_set<R: Runtime>(app: AppHandle<R>, key: String, value: Value) -> Result<(), AppError> {
    if !KEYS.contains(&key.as_str()) {
        return Err(AppError::plain(
            IoCode::UnknownSetting,
            format!("Unknown setting \"{key}\"."),
        ));
    }
    if value.to_string().len() > MAX_VALUE_BYTES {
        return Err(AppError::plain(
            IoCode::SettingTooLarge,
            "This setting is too large to save.",
        ));
    }
    let store = app.store(FILE).map_err(err)?;
    store.set(key, value);
    store.save().map_err(err)
}
