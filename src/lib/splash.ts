// Launch screen (static/splash.css, markup in src/app.html): faded out once the app
// has mounted and painted. There is no minimum time: it only covers the start-up.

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
