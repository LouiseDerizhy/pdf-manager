// See https://svelte.dev/docs/kit/types#app.d.ts
declare global {
	namespace App {
		/** What `handleError` (src/hooks.client.ts) keeps of an unexpected error. */
		interface Error {
			/** `Name: message` of what was thrown. */
			detail?: string;
			stack?: string;
		}
		interface PageState {
			/** A dialog or overlay is open; the back button closes it (see ui/backLayer.ts). */
			layer?: boolean;
		}
	}
	/** The app version from package.json, set by Vite at build time. */
	const __APP_VERSION__: string;
}

export {};
