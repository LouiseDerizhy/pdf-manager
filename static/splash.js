// Safety net for the launch screen: if the app never mounts (a script failed to load),
// take the splash away so the page or its error stays visible. The app itself removes
// it as soon as it has mounted (src/lib/splash.ts). Kept as a file so CSP can stay 'self'.
setTimeout(function () {
	var el = document.getElementById('splash');
	if (el) el.remove();
}, 10000);
