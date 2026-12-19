// Human-readable texts for errors and warnings returned by the Rust commands, in the
// current UI language. Rust sends structured data (kind / code + fields); the words live
// in src/lib/i18n.
import { t } from '#lib/i18n/index.svelte.ts';
import type {
	AppError,
	IoError,
	MergeWarning,
	NamingWarning,
	PlanIssue,
	PlanWarning,
	RangeErrorKind
} from './types.ts';

export function rangeMessage(e: RangeErrorKind, token: string): string {
	const r = t().errors.range;
	switch (e.kind) {
		case 'empty':
			return r.empty;
		case 'pageZero':
			return r.pageZero;
		case 'outOfBounds':
			return r.outOfBounds(e.page, e.total);
		case 'endOffsetTooLarge':
			return r.endOffsetTooLarge(e.offset, e.total);
		case 'unknownToken':
			return r.unknownToken(token);
		case 'missingBound':
			return r.missingBound(token);
		case 'noMatchingPages':
			return r.noMatchingPages(token);
	}
}

export function planIssueMessage(i: PlanIssue): string {
	const p = t().errors.plan;
	switch (i.code) {
		case 'pageMissing':
			return p.pageMissing(i.page);
		case 'pageOutOfRange':
			return p.pageOutOfRange(i.page, i.total);
		case 'partsTooMany':
			return p.partsTooMany(i.total);
		case 'cutIsRange':
			return p.cutIsRange(i.text);
		case 'listLineNoPages':
			return p.listLineNoPages(i.line, i.name);
		case 'noBookmarksAtLevel':
			return p.noBookmarksAtLevel(i.level);
		default:
			return p[i.code];
	}
}

function ioMessage(e: IoError): string {
	const io = t().errors.io;
	switch (e.code) {
		case 'unknownSetting':
		case 'settingTooLarge':
		case 'revealUnsupported':
		case 'uriUnsupported':
		case 'notOpen':
		case 'badRange':
			return io[e.code];
	}
	const action = io[e.code] ?? e.message;
	const why =
		e.reason === 'other'
			? (e.detail ?? '')
			: io[e.reason as 'notFound' | 'permissionDenied' | 'diskFull'];
	const where = e.path ? ` “${e.path}”` : '';
	return why ? `${action}${where}: ${why}` : `${action}${where}.`;
}

type PdfAppError = Exclude<AppError, IoError | { message: string }>;

/** Human-readable text for any error a command can return. */
export function errorMessage(err: unknown): string {
	const m = t().errors;
	if (typeof err === 'string') return err;
	if (err instanceof Error) return err.message || m.unexpected;
	if (!err || typeof err !== 'object') return m.unexpected;
	const any = err as AppError;
	if ('code' in any && 'reason' in any) return ioMessage(any);
	if (!('kind' in any)) return 'message' in any ? any.message : m.unexpected;
	const e = any as PdfAppError;
	switch (e.kind) {
		case 'emptyFile':
			return m.emptyFile;
		case 'notAPdf':
			return m.notAPdf;
		case 'corrupt':
			return m.corrupt(e.detail);
		case 'noPages':
			return m.noPages;
		case 'passwordRequired':
			return m.passwordRequired;
		case 'wrongPassword':
			return m.wrongPassword;
		case 'unsupportedEncryption':
			return m.unsupportedEncryption(e.detail);
		case 'range':
			return rangeMessage(e.error, e.token);
		case 'lineRange':
			return m.line(e.line, rangeMessage(e.range.error, e.range.token));
		case 'invalidPlan':
			return planIssueMessage(e.issue);
		case 'inFile':
			return m.inFile(e.name, errorMessage(e.error));
		case 'cancelled':
			return m.cancelled;
		case 'read':
			return m.read(e.detail);
		case 'write':
			return m.write(e.detail);
		case 'internal':
			return m.internal(e.detail);
		default:
			return m.unexpected;
	}
}

export function isKind(err: unknown, kind: string): boolean {
	return (
		!!err && typeof err === 'object' && 'kind' in err && (err as { kind: string }).kind === kind
	);
}

export function namingWarningMessage(w: NamingWarning): string {
	const n = t().errors.naming;
	switch (w.kind) {
		case 'defaultNamesUsed':
			return n.defaultNamesUsed(w.count);
		case 'unusedLines':
			return n.unusedLines(w.lines.length);
		case 'duplicatesRenamed':
			return n.duplicatesRenamed(w.count);
		case 'unknownPlaceholder':
			return n.unknownPlaceholder(w.placeholder);
		case 'emptyName':
			return n.emptyName(w.line);
		case 'sanitized':
			return n.sanitized(w.count);
	}
}

export function planWarningMessage(w: PlanWarning): string {
	const m = t().errors.warning;
	switch (w.source) {
		case 'range':
			return m.backwards(w.text);
		case 'cutIgnored':
			return m.cutIgnored(w.page);
		case 'naming':
			return namingWarningMessage(w);
	}
}

export function mergeWarningMessage(w: MergeWarning, names: string[]): string {
	const m = t().errors.warning;
	switch (w.kind) {
		case 'range':
			return m.mergeBackwards(names[w.file] ?? m.fileN(w.file + 1), w.warning.text);
		case 'annotationsDropped':
			return m.annotationsDropped;
	}
}
