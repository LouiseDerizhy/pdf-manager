import type { AppError, RangeErrorKind } from './types.ts';

export function rangeMessage(e: RangeErrorKind, token: string): string {
	switch (e.kind) {
		case 'empty':
			return 'Enter at least one page or range, for example 1-3, 5.';
		case 'pageZero':
			return 'Page 0 does not exist. Pages start at 1.';
		case 'outOfBounds':
			return `Page ${e.page} is past the end: this PDF has ${e.total} pages.`;
		case 'endOffsetTooLarge':
			return `"end-${e.offset}" is before page 1: this PDF has ${e.total} pages.`;
		case 'unknownToken':
			return `"${token}" is not a page or range. Use numbers like 1-3, 5, 8-end, odd or even.`;
		case 'missingBound':
			return `"${token}" is incomplete. A range needs a page on at least one side of the dash.`;
		case 'noMatchingPages':
			return `"${token}" selects no pages in this PDF.`;
	}
}

/** Human-readable text for any error a command can return. */
export function errorMessage(err: unknown): string {
	if (typeof err === 'string') return err;
	if (!err || typeof err !== 'object') return 'Something unexpected happened.';
	const e = err as AppError;
	if ('message' in e && !('kind' in e)) return e.message;
	if (!('kind' in e)) return 'Something unexpected happened.';
	switch (e.kind) {
		case 'emptyFile':
			return 'The file is empty.';
		case 'notAPdf':
			return 'This file is not a PDF.';
		case 'corrupt':
			return `This PDF is damaged and could not be read (${e.detail}).`;
		case 'noPages':
			return 'This PDF has no pages.';
		case 'passwordRequired':
			return 'This PDF is password-protected. Enter its password to open it.';
		case 'wrongPassword':
			return 'The password is incorrect.';
		case 'unsupportedEncryption':
			return `This PDF uses an encryption method that is not supported (${e.detail}).`;
		case 'range':
			return rangeMessage(e.error, e.token);
		case 'invalidPlan':
			return e.message;
		case 'cancelled':
			return 'Cancelled.';
		case 'write':
			return `Could not write the PDF (${e.detail}).`;
		case 'internal':
			return `Unexpected internal error: ${e.detail}`;
	}
}

export function isKind(err: unknown, kind: string): boolean {
	return (
		!!err && typeof err === 'object' && 'kind' in err && (err as { kind: string }).kind === kind
	);
}
