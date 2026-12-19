import { t } from '#lib/i18n/index.svelte.ts';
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
	/**
	 * Is the default output folder the source file's own folder? (Android's default is
	 * Documents/PDF Manager instead, so "use the source folder" is not offered there.)
	 */
	readonly hasDefaultOutputDir: boolean;

	pickPdfs(multiple: boolean): Promise<PickedFile[]>;
	pickOutputDir(): Promise<DirRef | null>;
	defaultOutputDir(file: FileRef): Promise<DirRef | null>;
	/** Random access to a file, for PDF.js range loading (never the whole file at once). */
	openRange(file: FileRef): Promise<RangeSource>;
	reveal(file: FileRef): Promise<void>;
	/**
	 * Listen for files dropped onto the window. Returns an unsubscribe function.
	 * `onHover` reports whether a drag is over the window.
	 */
	onDrop(
		onFiles: (files: PickedFile[]) => void,
		onHover?: (over: boolean) => void
	): Promise<() => void>;
	/**
	 * Listen for PDFs the system asks the app to open ("Open with", double click once the
	 * file association is installed), including those given at start-up. On Android these
	 * are content URIs from another app's "Open with".
	 */
	onOpenFiles(onFiles: (files: PickedFile[]) => void): Promise<() => void>;
	/** Files dropped through HTML5 drag & drop (browser only; Tauri gives paths instead). */
	adoptDroppedFiles(files: File[]): PickedFile[];
}

/** Byte-range reader over one file. */
export interface RangeSource {
	readonly length: number;
	/** Bytes `[start, end)`. */
	read(start: number, end: number): Promise<Uint8Array>;
	close(): void;
}

/** Human label for where a folder is, e.g. the last path segment. */
export function dirLabel(dir: DirRef | null): string {
	if (!dir) return t().common.notChosen;
	if (dir.kind === 'path') return dir.path;
	if (dir.kind === 'appDocuments') return t().common.appDocuments;
	if (dir.kind === 'uri') {
		const raw = decodeURIComponent(dir.uri);
		return raw.split(/[/:]/).filter(Boolean).pop() ?? raw;
	}
	return t().common.browserDownloads;
}
