// Types mirrored from src-tauri (serde camelCase). Keep in sync with the Rust structs.

export type FileRef =
	| { kind: 'path'; path: string }
	| { kind: 'uri'; uri: string; documentTopTreeUri: string | null }
	/** Android output folder: Documents/PDF Manager, written without a folder picker. */
	| { kind: 'appDocuments' }
	/** Browser/dev only: a File held in memory by the browser gateway. */
	| { kind: 'memory'; id: string };

export type DirRef = FileRef;

export interface PickedFile {
	file: FileRef;
	name: string;
	size: number;
	/** Last modified, ms since the Unix epoch, when known. */
	modified?: number | null;
}

export type Rect = [number, number, number, number];

export interface PageInfo {
	number: number;
	mediaBox: Rect;
	cropBox: Rect;
	rotate: 0 | 90 | 180 | 270;
	width: number;
	height: number;
}

export interface OutlineEntry {
	level: number;
	title: string;
	page: number;
}

export interface PdfInfo {
	pageCount: number;
	pages: PageInfo[];
	outline: OutlineEntry[];
	encrypted: boolean;
	version: string;
	title: string | null;
	author: string | null;
	byteLen: number;
	hasForms: boolean;
	hasAnnotations: boolean;
}

export interface Progress {
	done: number;
	total: number;
	stage: string;
	output: number | null;
}

export interface WrittenFile {
	file: FileRef | null;
	name: string;
	bytes: number;
	skipped: boolean;
}

export type JobEvent =
	| { event: 'started'; jobId: number }
	| ({ event: 'progress' } & Progress)
	| ({ event: 'written' } & WrittenFile);

export type ConflictPolicy = 'rename' | 'overwrite' | 'skip';

export interface OutputInfo {
	start: number;
	end: number;
	pages: number;
	bookmark?: string | null;
}

export interface NamingContext {
	original: string;
	date: string;
	defaultPattern: string;
}

export interface ResolvedName {
	fileName: string;
	line: number | null;
	sanitized: boolean;
	deduplicated: boolean;
}

export type NamingWarning =
	| { kind: 'defaultNamesUsed'; count: number }
	| { kind: 'unusedLines'; lines: number[] }
	| { kind: 'duplicatesRenamed'; count: number }
	| { kind: 'unknownPlaceholder'; placeholder: string }
	| { kind: 'emptyName'; line: number }
	| { kind: 'sanitized'; count: number };

export interface NamingResult {
	names: ResolvedName[];
	warnings: NamingWarning[];
}

export type RangeErrorKind =
	| { kind: 'empty' }
	| { kind: 'pageZero' }
	| { kind: 'outOfBounds'; page: number; total: number }
	| { kind: 'endOffsetTooLarge'; offset: number; total: number }
	| { kind: 'unknownToken' }
	| { kind: 'missingBound' }
	| { kind: 'noMatchingPages' };

/** Error returned by any command: a structured PDF error, or an I/O message. */
export type AppError =
	| { kind: 'emptyFile' }
	| { kind: 'notAPdf' }
	| { kind: 'corrupt'; detail: string }
	| { kind: 'noPages' }
	| { kind: 'passwordRequired' }
	| { kind: 'wrongPassword' }
	| { kind: 'unsupportedEncryption'; detail: string }
	| { kind: 'range'; error: RangeErrorKind; token: string; start: number; end: number }
	| {
			kind: 'lineRange';
			line: number;
			range: { error: RangeErrorKind; token: string; start: number; end: number };
	  }
	| { kind: 'invalidPlan'; issue: PlanIssue }
	| { kind: 'inFile'; file: number; name: string; error: AppError }
	| { kind: 'cancelled' }
	| { kind: 'read'; detail: string }
	| { kind: 'write'; detail: string }
	| { kind: 'internal'; detail: string }
	| IoError
	| { message: string };

/** Why a plan or option set cannot be used (pdf_core::PlanIssue). */
export type PlanIssue =
	| { code: 'pageMissing'; page: number }
	| { code: 'pageOutOfRange'; page: number; total: number }
	| { code: 'partsTooMany'; total: number }
	| { code: 'cutIsRange'; text: string }
	| { code: 'listLineNoPages'; line: number; name: string }
	| { code: 'noBookmarksAtLevel'; level: number }
	| {
			code:
				| 'emptyOutput'
				| 'emptyGroup'
				| 'noOutputs'
				| 'noPages'
				| 'maxSizeTooSmall'
				| 'fileListChanged'
				| 'namesMismatch'
				| 'noFiles'
				| 'badRotation'
				| 'badPageSize'
				| 'negativeMargin'
				| 'marginTooLarge'
				| 'everyNTooSmall'
				| 'partsTooFew'
				| 'listEmpty'
				| 'noBookmarks'
				| 'badTargetDpi'
				| 'badThresholdDpi'
				| 'badQuality';
	  };

/** File-system or system error (src-tauri AppError::Io). */
export interface IoError {
	code:
		| 'read'
		| 'open'
		| 'createFolder'
		| 'write'
		| 'settings'
		| 'unknownSetting'
		| 'settingTooLarge'
		| 'background'
		| 'revealFolder'
		| 'revealUnsupported'
		| 'uriUnsupported'
		| 'notOpen'
		| 'badRange'
		| 'fullscreen'
		| 'print'
		| 'filePicker'
		| 'folderPicker';
	reason: 'notFound' | 'permissionDenied' | 'diskFull' | 'other';
	path?: string;
	detail?: string;
	message: string;
}

export type SplitMode =
	| { mode: 'ranges'; ranges: string }
	| { mode: 'extract'; ranges: string }
	| { mode: 'everyN'; n: number }
	| { mode: 'equalParts'; parts: number }
	| { mode: 'cutAfter'; pages: string }
	| { mode: 'perPage' }
	| { mode: 'bookmarks'; level: number }
	| { mode: 'list' }
	| { mode: 'groups'; groups: number[][] };

export type SplitModeName = SplitMode['mode'];

/** Result of size_groups: estimated groups for "split by maximum size". */
export interface SizeGroups {
	groups: number[][];
	estimates: number[];
	oversized: number[];
}

export interface SplitRequest {
	mode: SplitMode;
	names: string;
	naming: NamingContext;
}

export interface PlannedOutput {
	pages: number[];
	start: number;
	end: number;
	pageCount: number;
	fileName: string;
	line: number | null;
	sanitized: boolean;
	deduplicated: boolean;
	bookmark: string | null;
}

export type RangeWarning = { kind: 'reversed'; text: string; start: number; end: number };

export type PlanWarning =
	| ({ source: 'range' } & RangeWarning)
	| ({ source: 'naming' } & NamingWarning)
	| { source: 'cutIgnored'; page: number };

export interface SplitPlan {
	outputs: PlannedOutput[];
	warnings: PlanWarning[];
	totalPages: number;
}

// ---- merge ------------------------------------------------------------------

export type TargetSize =
	| { kind: 'a4' | 'letter' | 'legal' | 'a3' | 'a5' | 'firstPage' | 'largest' }
	| { kind: 'custom'; widthMm: number; heightMm: number };

export type Scaling = 'fit' | 'fill';
export type Orientation = 'portrait' | 'landscape' | 'majority';

export type PageSizeMode =
	| { mode: 'keep' }
	| {
			mode: 'uniform';
			target: TargetSize;
			scaling: Scaling;
			autoRotate: boolean;
			orientation: Orientation;
			marginMm: number;
	  };

export interface MergeFileSpec {
	name: string;
	ranges: string;
	rotate: 0 | 90 | 180 | 270;
}

export interface MergeRequest {
	files: MergeFileSpec[];
	size: PageSizeMode;
	blankAfterOdd: boolean;
	fileBookmarks: boolean;
	keepBookmarks: boolean;
}

export interface Placement {
	x: number;
	y: number;
	width: number;
	height: number;
	rotation: number;
	clip: Rect | null;
}

export interface PlannedPage {
	file: number | null;
	page: number;
	width: number;
	height: number;
	placement: Placement | null;
	autoRotated: boolean;
	extraRotate: number;
}

export interface PlannedFile {
	name: string;
	pageCount: number;
	firstOutputPage: number;
}

export type MergeWarning =
	{ kind: 'range'; file: number; warning: RangeWarning } | { kind: 'annotationsDropped' };

export interface MergePlan {
	pages: PlannedPage[];
	files: PlannedFile[];
	warnings: MergeWarning[];
	fileBookmarks: boolean;
	keepBookmarks: boolean;
}

// ---- compress (pdf-core::compress) ---------------------------------------------------

export type Preset = 'lossless' | 'balanced' | 'strong' | 'custom';

export interface ImageOptions {
	targetDpi: number;
	thresholdDpi: number;
	quality: number;
	grayscale: boolean;
}

export interface StripOptions {
	metadata: boolean;
	thumbnails: boolean;
	attachments: boolean;
	javascript: boolean;
}

export interface CompressOptions {
	/** null: lossless only. */
	images: ImageOptions | null;
	strip: StripOptions;
}

export interface SkippedImages {
	cmyk: number;
	jbig2: number;
	jpx: number;
	fax: number;
	indexed: number;
	masked: number;
	tooLarge: number;
	unsupported: number;
}

export interface CompressAnalysis {
	byteLen: number;
	pageCount: number;
	imageCount: number;
	imageBytes: number;
	toDownsample: number;
	eligible: number;
	/** Resolution of each re-encodable image with a known placement. */
	eligibleDpi: number[];
	skipped: SkippedImages;
	maxDpi: number | null;
	hasMetadata: boolean;
	hasThumbnails: boolean;
	hasAttachments: boolean;
	hasJavascript: boolean;
	encrypted: boolean;
}

export interface CompressReport {
	before: number;
	after: number;
	keptOriginal: boolean;
	imagesFound: number;
	imagesDownsampled: number;
	imagesRecompressed: number;
	skipped: SkippedImages;
	duplicatesMerged: number;
	unusedRemoved: number;
	removed: { metadata: boolean; thumbnails: number; attachments: number; javascript: number };
	encrypted: boolean;
}

export type CompressEvent =
	| { event: 'started'; jobId: number }
	| ({ event: 'progress' } & Progress)
	| { event: 'done'; index: number; report: CompressReport; written: WrittenFile | null }
	| { event: 'failed'; index: number; error: AppError };

/** What "Save as book view" would change (pdf_core::BookLayoutPlan). */
export interface BookLayoutPlan {
	pageLayout: string | null;
	pageMode: string | null;
	hasOutlines: boolean;
	already: boolean;
	incremental: boolean;
	encrypted: boolean;
	pageCount: number;
}
