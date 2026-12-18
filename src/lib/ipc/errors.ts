import type {
	AppError,
	MergeWarning,
	NamingWarning,
	PlanWarning,
	RangeErrorKind
} from './types.ts';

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
		case 'lineRange':
			return `Line ${e.line}: ${rangeMessage(e.range.error, e.range.token)}`;
		case 'invalidPlan':
			return e.message;
		case 'inFile':
			return `${e.name}: ${errorMessage(e.error)}`;
		case 'cancelled':
			return 'Cancelled.';
		case 'read':
			return `Could not read the file (${e.detail}).`;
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

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

export function namingWarningMessage(w: NamingWarning): string {
	switch (w.kind) {
		case 'defaultNamesUsed':
			return `${w.count} ${plural(w.count, 'file uses', 'files use')} the default name.`;
		case 'unusedLines':
			return `${w.lines.length} ${plural(w.lines.length, 'line is', 'lines are')} not used: there are more names than files.`;
		case 'duplicatesRenamed':
			return `${w.count} duplicate ${plural(w.count, 'name', 'names')} got a number added.`;
		case 'unknownPlaceholder':
			return `{${w.placeholder}} is not a known placeholder and was kept as text.`;
		case 'emptyName':
			return `Line ${w.line} has no usable name, so the default name is used.`;
		case 'sanitized':
			return `${w.count} ${plural(w.count, 'name was', 'names were')} changed to be a valid file name.`;
	}
}

export function planWarningMessage(w: PlanWarning): string {
	switch (w.source) {
		case 'range':
			return `"${w.text}" goes backwards, so its pages come out in reverse order.`;
		case 'cutIgnored':
			return `Cutting after page ${w.page} does nothing: it is the last page.`;
		case 'naming':
			return namingWarningMessage(w);
	}
}

export function mergeWarningMessage(w: MergeWarning, names: string[]): string {
	switch (w.kind) {
		case 'range':
			return `${names[w.file] ?? `File ${w.file + 1}`}: "${w.warning.text}" runs backwards, so its pages come out in reverse order.`;
		case 'annotationsDropped':
			return 'With one page size, links, comments and form fields are removed: they cannot be scaled with the page.';
	}
}
