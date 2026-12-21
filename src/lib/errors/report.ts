// What the error page shows about an unexpected error. SvelteKit hands `handleError`
// anything that was thrown; this turns it into text a person can read and copy into
// a bug report. Nothing leaves the device: the app is offline.

/** Stack lines kept: enough to find the place, short enough to read on a phone. */
export const MAX_STACK_LINES = 12;

export interface ErrorReport {
	/** `Name: message`, e.g. `TypeError: x is undefined`. */
	detail: string;
	stack?: string;
}

export function describeError(error: unknown): ErrorReport {
	if (error instanceof Error) {
		const detail = error.message ? `${error.name}: ${error.message}` : error.name;
		// The stack's first line repeats name and message.
		const lines = (error.stack ?? '')
			.split('\n')
			.map((l) => l.trim())
			.filter((l) => l && !detail.includes(l));
		const stack = lines.slice(0, MAX_STACK_LINES).join('\n') || undefined;
		return stack ? { detail, stack } : { detail };
	}
	if (typeof error === 'string') return { detail: error || 'Unknown error' };
	if (error && typeof error === 'object' && 'message' in error) {
		const m = (error as { message: unknown }).message;
		if (typeof m === 'string' && m) return { detail: m };
	}
	try {
		return { detail: JSON.stringify(error) ?? String(error) };
	} catch {
		return { detail: String(error) };
	}
}

/** Plain-text report for the clipboard. */
export function reportText(r: {
	status: number;
	path: string;
	version: string;
	detail?: string;
	stack?: string;
}): string {
	return [
		`PDF Manager ${r.version}`,
		`${r.status} at ${r.path}`,
		r.detail,
		r.stack,
		typeof navigator === 'undefined' ? undefined : navigator.userAgent
	]
		.filter(Boolean)
		.join('\n');
}
