//! The main window starts hidden (`visible: false` in tauri.conf.json) and is shown
//! once the app has mounted: a WebView2 window is otherwise white for up to a second
//! on a cold start, before the page (and its launch screen) can paint. Android has no
//! window to hide (tao ignores `visible` there); it uses the system splash instead.

#[cfg(desktop)]
use std::time::Duration;
use tauri::{AppHandle, Runtime};
#[cfg(desktop)]
use tauri::{Manager, Theme, window::Color};

#[cfg(desktop)]
const MAIN: &str = "main";
/// Shown anyway after this long, if the page never says it is ready (a script failed).
#[cfg(desktop)]
const FAILSAFE: Duration = Duration::from_secs(4);

/// Called by the frontend when the app has mounted.
#[tauri::command]
pub fn show_main_window<R: Runtime>(app: AppHandle<R>) {
    show(&app);
}

#[cfg(desktop)]
fn show<R: Runtime>(app: &AppHandle<R>) {
    let Some(window) = app.get_webview_window(MAIN) else {
        return;
    };
    if window.is_visible().unwrap_or(false) {
        return;
    }
    let _ = window.show();
    let _ = window.set_focus();
}

#[cfg(not(desktop))]
fn show<R: Runtime>(_app: &AppHandle<R>) {}

/// At start-up: paint the window in the theme's background, so a frame shown before the
/// page has painted is black in dark mode rather than white, and arm the fail-safe.
#[cfg(desktop)]
pub fn prepare<R: Runtime>(app: &AppHandle<R>) {
    if let Some(window) = app.get_webview_window(MAIN) {
        let dark = matches!(window.theme(), Ok(Theme::Dark));
        let background = if dark {
            Color(0, 0, 0, 255)
        } else {
            Color(255, 255, 255, 255)
        };
        let _ = window.set_background_color(Some(background));
    }
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(FAILSAFE);
        show(&app);
    });
}
