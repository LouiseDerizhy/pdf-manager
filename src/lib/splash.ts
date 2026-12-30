// Launch screen (static/splash.css, markup in src/app.html): faded out once the app
// has mounted and painted. There is no minimum time: it only covers the start-up.
import * as cmd from '#lib/ipc/commands.ts';
import { detectPlatform } from '#lib/platform/index.ts';

const FADE_MS = 180;

export function hideSplash(doc: Document = document) {
	const el = doc.getElementById('splash');
	if (!el || el.classList.contains('out')) return;
	const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
	// After the next frame, so the app underneath has painted before it shows through.
	requestAnimationFrame(() => {
		if (reduced) return el.remove();
		el.classList.add('out');
		setTimeout(() => el.remove(), FADE_MS);
	});
}

/**
 * The app has mounted: on desktop, show the window (it starts hidden, see
 * src-tauri/src/window.rs) before the splash fades, because a hidden WebView2 window
 * may not run animation frames, and the fade waits for one.
 */
export function revealApp(doc: Document = document) {
	if (detectPlatform() === 'desktop') void cmd.showMainWindow().catch(() => {});
	hideSplash(doc);
}
