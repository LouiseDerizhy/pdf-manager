//! Thin Tauri layer: commands forward arguments to `pdf-core`, report progress
//! and handle platform file I/O. No PDF logic lives here.

mod commands;
mod error;
mod files;
mod jobs;
mod prefs;
mod reader;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default().plugin(tauri_plugin_store::Builder::new().build());

    #[cfg(desktop)]
    let builder = builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init());

    #[cfg(target_os = "android")]
    let builder = builder.plugin(tauri_plugin_android_fs::init());

    builder
        .manage(jobs::Jobs::default())
        .manage(reader::Readers::default())
        .invoke_handler(tauri::generate_handler![
            commands::pick_pdfs,
            commands::describe_paths,
            commands::pick_output_dir,
            commands::default_output_dir,
            commands::inspect_file,
            commands::size_groups,
            commands::analyze_compress,
            commands::compress_files,
            commands::preview_book_layout,
            commands::save_book_layout,
            commands::preview_merge,
            commands::merge_files,
            commands::split_groups,
            commands::preview_names,
            commands::preview_split,
            commands::fill_names,
            commands::cancel_job,
            commands::reveal_file,
            commands::set_fullscreen,
            reader::open_reader,
            reader::read_range,
            reader::close_reader,
            prefs::prefs_get,
            prefs::prefs_set,
        ])
        .run(tauri::generate_context!())
        .expect("error while running PDF Manager");
}
