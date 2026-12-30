//! Thin Tauri layer: commands forward arguments to `pdf-core`, report progress
//! and handle platform file I/O. No PDF logic lives here.

mod commands;
mod error;
mod files;
mod jobs;
mod launch;
mod prefs;
mod reader;
mod window;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[cfg(not(desktop))]
    let builder = tauri::Builder::default().plugin(tauri_plugin_store::Builder::new().build());

    // Registered first, as the plugin asks: a second launch ("Open with" while the app
    // runs) hands its files to this instance and exits.
    #[cfg(desktop)]
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(launch::second_instance))
        .plugin(tauri_plugin_store::Builder::new().build());

    #[cfg(desktop)]
    let builder = builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init());

    #[cfg(target_os = "android")]
    let builder = builder.plugin(tauri_plugin_android_fs::init());

    // PDFs given on the command line at start-up (desktop "Open with").
    let queued = launch::LaunchFiles::default();
    #[cfg(desktop)]
    if let Ok(cwd) = std::env::current_dir() {
        queued.push(launch::pdfs_from_args(std::env::args().skip(1), &cwd));
    }

    builder
        .manage(queued)
        .manage(jobs::Jobs::default())
        .manage(reader::Readers::default())
        .setup(|_app| {
            #[cfg(desktop)]
            window::prepare(_app.handle());
            Ok(())
        })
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
            commands::print_page,
            launch::take_launch_files,
            reader::open_reader,
            reader::read_range,
            reader::close_reader,
            prefs::prefs_get,
            prefs::prefs_set,
            window::show_main_window,
        ])
        .build(tauri::generate_context!())
        .expect("error while building PDF Manager")
        .run(|_app, _event| {
            // Android "Open with": the VIEW intent's content URI.
            #[cfg(target_os = "android")]
            if let tauri::RunEvent::Opened { urls } = _event {
                launch::opened(_app, urls);
            }
        });
}
