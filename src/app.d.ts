// See https://svelte.dev/docs/kit/types#app.d.ts
declare global {
	namespace App {
		interface PageState {
			/** The Reader is presenting or full screen; the back button ends it. */
			immersive?: boolean;
		}
	}
	/** The app version from package.json, set by Vite at build time. */
	const __APP_VERSION__: string;
}

export {};
