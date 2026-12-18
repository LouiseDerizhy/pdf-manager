import type { FileGateway, PlatformKind } from './FileGateway.ts';
import { createBrowserGateway } from './browser.ts';
import { createTauriGateway } from './tauri.ts';

export type { FileGateway, PlatformKind } from './FileGateway.ts';
export { dirLabel } from './FileGateway.ts';

export function detectPlatform(): PlatformKind {
	if (typeof window === 'undefined' || !('__TAURI_INTERNALS__' in window)) return 'browser';
	return /android/i.test(navigator.userAgent) ? 'android' : 'desktop';
}

let gateway: FileGateway | null = null;

/** The file gateway for the current platform (created once). */
export function files(): FileGateway {
	if (!gateway) {
		const kind = detectPlatform();
		gateway = kind === 'browser' ? createBrowserGateway() : createTauriGateway(kind);
	}
	return gateway;
}
