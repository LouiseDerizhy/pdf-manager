//! Thin Tauri layer: commands forward arguments to `pdf-core`, report progress
//! and handle platform file I/O. No PDF logic lives here.

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![])
        .run(tauri::generate_context!())
        .expect("error while running PDF Manager");
}
