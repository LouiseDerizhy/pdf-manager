// Typed wrappers around the Rust commands in src-tauri/src/commands.rs.
import { Channel, invoke } from '@tauri-apps/api/core';
import type {
	BookLayoutPlan,
	CompressAnalysis,
	CompressEvent,
	CompressOptions,
	ConflictPolicy,
	DirRef,
	FileRef,
	JobEvent,
	MergePlan,
	MergeRequest,
	PageInfo,
	NamingContext,
	NamingResult,
	OutlineEntry,
	OutputInfo,
	PdfInfo,
	PickedFile,
	SizeGroups,
	SplitPlan,
	SplitRequest,
	WrittenFile
} from './types.ts';

export const pickPdfs = (multiple: boolean) => invoke<PickedFile[]>('pick_pdfs', { multiple });
export const describePaths = (paths: string[]) => invoke<PickedFile[]>('describe_paths', { paths });
/** PDFs from "Open with" queued since the last call (desktop). */
export const takeLaunchFiles = () => invoke<PickedFile[]>('take_launch_files');
export const pickOutputDir = () => invoke<DirRef | null>('pick_output_dir');
export const defaultOutputDir = (file: FileRef) =>
	invoke<DirRef | null>('default_output_dir', { file });
export const openReader = (file: FileRef) =>
	invoke<{ handle: number; length: number }>('open_reader', { file });
export const readRange = (handle: number, start: number, end: number) =>
	invoke<ArrayBuffer>('read_range', { handle, start, end });
export const closeReader = (handle: number) => invoke<void>('close_reader', { handle });
export const prefsGet = () => invoke<Record<string, unknown>>('prefs_get');
export const prefsSet = (key: string, value: unknown) => invoke<void>('prefs_set', { key, value });
export const inspectFile = (file: FileRef, password?: string | null) =>
	invoke<PdfInfo>('inspect_file', { file, password: password ?? null });
export const previewNames = (text: string, outputs: OutputInfo[], ctx: NamingContext) =>
	invoke<NamingResult>('preview_names', { text, outputs, ctx });
export const cancelJob = (jobId: number) => invoke<boolean>('cancel_job', { jobId });
export const revealFile = (file: FileRef) => invoke<void>('reveal_file', { file });
export const setFullscreen = (on: boolean) => invoke<void>('set_fullscreen', { on });
/** The system print dialog on the page as it prints (desktop). */
export const printPage = () => invoke<void>('print_page');
/** Desktop: the main window starts hidden and is shown once the app has mounted. */
export const showMainWindow = () => invoke<void>('show_main_window');

export interface SplitGroupsArgs {
	input: FileRef;
	password?: string | null;
	groups: number[][];
	names: string[];
	outputDir: DirRef;
	subDir?: string | null;
	conflict?: ConflictPolicy;
	keepMetadata?: boolean;
	keepBookmarks?: boolean;
}

/** Run a split job. `onEvent` receives start (with job id), progress and each written file. */
export function splitGroups(args: SplitGroupsArgs, onEvent: (e: JobEvent) => void) {
	const channel = new Channel<JobEvent>();
	channel.onmessage = onEvent;
	return invoke<{ written: WrittenFile[] }>('split_groups', { args, channel });
}

export const previewSplit = (pageCount: number, outline: OutlineEntry[], request: SplitRequest) =>
	invoke<SplitPlan>('preview_split', { pageCount, outline, request });
export const sizeGroups = (file: FileRef, password: string | null, maxBytes: number) =>
	invoke<SizeGroups>('size_groups', { file, password, maxBytes });
export const fillNames = (pattern: string, outputs: OutputInfo[], ctx: NamingContext) =>
	invoke<string>('fill_names', { pattern, outputs, ctx });

export const previewMerge = (pages: PageInfo[][], request: MergeRequest) =>
	invoke<MergePlan>('preview_merge', { pages, request });

export interface MergeArgs {
	inputs: FileRef[];
	passwords: (string | null)[];
	plan: MergePlan;
	outputDir: DirRef;
	fileName: string;
	conflict?: ConflictPolicy;
}

/** Run a merge job; events as for splitGroups. */
export function mergeFiles(args: MergeArgs, onEvent: (e: JobEvent) => void) {
	const channel = new Channel<JobEvent>();
	channel.onmessage = onEvent;
	return invoke<{ written: WrittenFile[] }>('merge_files', { args, channel });
}

export const analyzeCompress = (file: FileRef, password: string | null, options: CompressOptions) =>
	invoke<CompressAnalysis>('analyze_compress', { file, password, options });

export interface CompressArgs {
	inputs: FileRef[];
	names: string[];
	passwords: (string | null)[];
	fileNames: string[];
	options: CompressOptions;
	outputDir: DirRef;
	conflict: ConflictPolicy;
}

export function compressFiles(args: CompressArgs, onEvent: (e: CompressEvent) => void) {
	const channel = new Channel<CompressEvent>();
	channel.onmessage = onEvent;
	return invoke<void>('compress_files', { args, channel });
}

export const previewBookLayout = (file: FileRef, password: string | null) =>
	invoke<BookLayoutPlan>('preview_book_layout', { file, password });

export interface BookLayoutArgs {
	input: FileRef;
	password: string | null;
	outputDir: DirRef;
	fileName: string;
	conflict: ConflictPolicy;
}

export const saveBookLayout = (args: BookLayoutArgs) =>
	invoke<WrittenFile>('save_book_layout', { args });
