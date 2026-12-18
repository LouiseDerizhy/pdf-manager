// Applies the stored theme before first paint to avoid a flash. Kept as a file (not inline) so CSP can stay 'self'.
try {
	var t = localStorage.getItem('pdfm.theme');
	if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t;
} catch {
	/* storage unavailable: follow system */
}
