import type { HandleClientError } from '@sveltejs/kit/hooks';
import { describeError } from '#lib/errors/report.ts';

// Unexpected errors while a page loads or renders: keep what was thrown, so the error
// page can show it instead of a bare "500 Internal Error". Errors SvelteKit makes
// itself (a 404) keep their defaults.
export const handleError: HandleClientError = ({ kind, error }) => {
	if (kind !== 'unknown') return;
	console.error(error);
	return describeError(error);
};
