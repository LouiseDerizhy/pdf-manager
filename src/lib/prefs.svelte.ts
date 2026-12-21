// Local preferences: recent files with their reading position, last output folders
// and Reader view settings. Stored with tauri-plugin-store (Rust side, `prefs.json`
// in the app data folder); the browser build falls back to localStorage.
import * as cmd from '#lib/ipc/commands.ts';
import { fileKey, isFileRef, sameFile } from '#lib/ipc/fileref.ts';
import type { DirRef, FileRef } from '#lib/ipc/types.ts';
import { detectPlatform } from '#lib/platform/index.ts';
import {
	marksFor,
	normalizeMarkSets,
	removeMark,
	setNote,
	toggleMark,
	type Mark,
	type MarkSet
} from '#lib/features/reader/marks.ts';

export interface RecentFile {
	file: FileRef;
	name: string;
	size: number;
	/** ms since epoch */
	openedAt: number;
	page: number;
	pageCount: number;
}

export type ScrollKind = 'continuous' | 'single';
export type SpreadKind = 'none' | 'spread' | 'cover';
export type SidebarKind = 'thumbs' | 'outline' | 'marks' | null;

export interface ReaderPrefs {
	scroll: ScrollKind;
	spread: SpreadKind;
	sidebar: SidebarKind;
	/** PDF.js scale value: 'page-width', 'page-fit', 'auto' or a number as text. */
	zoom: string;
	night: boolean;
	/** Book view (page turning) instead of the PDF.js layouts; scroll/spread are kept. */
	book: boolean;
}

export interface Prefs {
	recent: RecentFile[];
	outputDirs: Record<string, DirRef>;
	reader: ReaderPrefs;
	/** Personal bookmarks and notes per file (SPEC R9). */
	marks: MarkSet[];
}

export const MAX_RECENT = 20;

export const defaultPrefs = (): Prefs => ({
	recent: [],
	marks: [],
	outputDirs: {},
	reader: {
		scroll: 'continuous',
		spread: 'none',
		sidebar: 'thumbs',
		zoom: 'auto',
		night: false,
		book: false
	}
});

const LS_KEY = 'pdfm.prefs';
const LEGACY_OUT = 'pdfm.outdir.';

/** Recent list with `entry` first, without duplicates, capped. Pure. */
export function withRecent(list: RecentFile[], entry: RecentFile): RecentFile[] {
	return [entry, ...list.filter((r) => !sameFile(r.file, entry.file))].slice(0, MAX_RECENT);
}

/**
 * Stored recent list, cleaned: unusable entries dropped and each file kept once (the
 * first, newest, entry wins). Earlier versions compared files by field order, and the
 * store sorts the fields, so a settings file can hold the same file twice; a duplicate
 * broke the Reader's keyed recent list on every start. Pure.
 */
export function normalizeRecent(raw: unknown): RecentFile[] {
	if (!Array.isArray(raw)) return [];
	// A plain object: this .svelte.ts file is linted for reactive Sets.
	const seen: Record<string, true> = {};
	const out: RecentFile[] = [];
	for (const r of raw as Array<Partial<RecentFile> | null>) {
		if (!r || !isFileRef(r.file)) continue;
		const k = fileKey(r.file);
		if (seen[k]) continue;
		seen[k] = true;
		const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
		out.push({
			file: r.file,
			name: typeof r.name === 'string' ? r.name : '',
			size: num(r.size, 0),
			openedAt: num(r.openedAt, 0),
			page: Math.max(1, Math.trunc(num(r.page, 1))),
			pageCount: Math.max(0, Math.trunc(num(r.pageCount, 0)))
		});
		if (out.length >= MAX_RECENT) break;
	}
	return out;
}

/** Sets and marks in a stored list, to tell whether cleaning it changed anything. */
const countMarks = (sets: unknown[]) =>
	`${sets.length}/${sets.reduce<number>((n, s) => n + ((s as Partial<MarkSet> | null)?.marks?.length ?? 0), 0)}`;

class PrefsStore {
	data = $state<Prefs>(defaultPrefs());
	#loaded: Promise<void> | null = null;
	#timers = new Map<keyof Prefs, ReturnType<typeof setTimeout>>();
	readonly #tauri = detectPlatform() !== 'browser';

	/** Load once; later calls return the same promise. */
	load(): Promise<void> {
		this.#loaded ??= this.#read();
		return this.#loaded;
	}

	async #read() {
		let raw: Partial<Prefs> | null;
		try {
			raw = this.#tauri
				? ((await cmd.prefsGet()) as Partial<Prefs>)
				: (JSON.parse(localStorage.getItem(LS_KEY) ?? '{}') as Partial<Prefs>);
		} catch {
			raw = {};
		}
		if (!raw || typeof raw !== 'object') raw = {};
		const d = defaultPrefs();
		const recent = normalizeRecent(raw.recent);
		const marks = normalizeMarkSets(raw.marks);
		this.data = {
			recent,
			marks,
			outputDirs:
				raw.outputDirs && typeof raw.outputDirs === 'object' && !Array.isArray(raw.outputDirs)
					? raw.outputDirs
					: {},
			reader: {
				...d.reader,
				...(raw.reader && typeof raw.reader === 'object' ? raw.reader : {})
			}
		};
		// Write the cleaned lists back, so a damaged settings file heals once.
		if (Array.isArray(raw.recent) && raw.recent.length !== recent.length)
			this.set('recent', recent);
		if (Array.isArray(raw.marks) && countMarks(raw.marks) !== countMarks(marks))
			this.set('marks', marks);
		this.#migrateLegacy();
	}

	/** Output folders saved by earlier versions in localStorage. */
	#migrateLegacy() {
		try {
			const found: Record<string, DirRef> = {};
			for (let i = 0; i < localStorage.length; i++) {
				const k = localStorage.key(i);
				if (k?.startsWith(LEGACY_OUT))
					found[k.slice(LEGACY_OUT.length)] = JSON.parse(localStorage.getItem(k)!);
			}
			const keys = Object.keys(found);
			if (!keys.length) return;
			this.set('outputDirs', { ...found, ...this.data.outputDirs });
			for (const k of keys) localStorage.removeItem(LEGACY_OUT + k);
		} catch {
			// Nothing to migrate.
		}
	}

	set<K extends keyof Prefs>(key: K, value: Prefs[K]) {
		this.data[key] = value;
		clearTimeout(this.#timers.get(key));
		this.#timers.set(
			key,
			setTimeout(() => void this.#write(key), 300)
		);
	}

	async #write(key: keyof Prefs) {
		const value = $state.snapshot(this.data[key]);
		try {
			if (this.#tauri) await cmd.prefsSet(key, value);
			else localStorage.setItem(LS_KEY, JSON.stringify($state.snapshot(this.data)));
		} catch (e) {
			console.warn('Could not save settings', e);
		}
	}

	// ---- helpers --------------------------------------------------------------

	outputDir(feature: string): DirRef | null {
		return this.data.outputDirs[feature] ?? null;
	}

	setOutputDir(feature: string, dir: DirRef | null) {
		const next = { ...this.data.outputDirs };
		if (dir) next[feature] = dir;
		else delete next[feature];
		this.set('outputDirs', next);
	}

	recentFor(file: FileRef): RecentFile | undefined {
		return this.data.recent.find((r) => sameFile(r.file, file));
	}

	touchRecent(entry: RecentFile) {
		this.set('recent', withRecent(this.data.recent, entry));
	}

	forgetRecent(file: FileRef) {
		this.set(
			'recent',
			this.data.recent.filter((r) => !sameFile(r.file, file))
		);
	}

	marksFor(file: FileRef): Mark[] {
		return marksFor(this.data.marks, file);
	}

	toggleMark(file: FileRef, page: number) {
		this.set('marks', toggleMark(this.data.marks, file, page, Date.now()));
	}

	setNote(file: FileRef, page: number, note: string) {
		this.set('marks', setNote(this.data.marks, file, page, note, Date.now()));
	}

	removeMark(file: FileRef, page: number) {
		this.set('marks', removeMark(this.data.marks, file, page));
	}

	setReader(patch: Partial<ReaderPrefs>) {
		this.set('reader', { ...this.data.reader, ...patch });
	}
}

export const prefs = new PrefsStore();
