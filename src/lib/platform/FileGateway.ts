import type { DirRef, FileRef, PickedFile } from '#lib/ipc/types.ts';

export type PlatformKind = 'desktop' | 'android' | 'browser';

/**
 * Platform-neutral file access. Desktop works with paths, Android with SAF content URIs,
 * and the browser build (dev server, Playwright) with in-memory `File`s.
 * PDF processing itself always happens in Rust; the gateway only picks and reads files.
 */
export interface FileGateway {
	readonly kind: PlatformKind;
	/** Can the result folder be shown in a file manager? */
	readonly canReveal: boolean;
	/** Is there a sensible default output folder (the source file's folder)? */
	readonly hasDefaultOutputDir: boolean;

	pickPdfs(multiple: boolean): Promise<PickedFile[]>;
	pickOutputDir(): Promise<DirRef | null>;
	defaultOutputDir(file: FileRef): Promise<DirRef | null>;
	/** Whole file as bytes, for PDF.js rendering. */
	readBytes(file: FileRef): Promise<ArrayBuffer>;
	reveal(file: FileRef): Promise<void>;
	/**
	 * Listen for files dropped onto the window. Returns an unsubscribe function.
	 * `onHover` reports whether a drag is over the window.
	 */
	onDrop(
		onFiles: (files: PickedFile[]) => void,
		onHover?: (over: boolean) => void
	): Promise<() => void>;
	/** Files dropped through HTML5 drag & drop (browser only; Tauri gives paths instead). */
	adoptDroppedFiles(files: File[]): PickedFile[];
}

/** Human label for where a folder is, e.g. the last path segment. */
export function dirLabel(dir: DirRef | null): string {
	if (!dir) return 'Not chosen';
	if (dir.kind === 'path') return dir.path;
	if (dir.kind === 'uri') {
		const raw = decodeURIComponent(dir.uri);
		return raw.split(/[/:]/).filter(Boolean).pop() ?? raw;
	}
	return 'Browser downloads';
}
