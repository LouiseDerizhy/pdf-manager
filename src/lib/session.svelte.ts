import type { DirRef, PickedFile } from '#lib/ipc/types.ts';

/** Hand-off between features within one session (e.g. "Open in Reader"). */
class Session {
	/** A file another feature asked the Reader to open. */
	readerFile = $state<PickedFile | null>(null);
}

export const session = new Session();

// ---- preferences ----------------------------------------------------------
// TODO(Phase 5): move to tauri-plugin-store together with recent files.

const OUT_KEY = (feature: string) => `pdfm.outdir.${feature}`;

/** Output folder the user chose last time for this feature (SPEC G4), if any. */
export function rememberedOutputDir(feature: string): DirRef | null {
	try {
		const v = localStorage.getItem(OUT_KEY(feature));
		return v ? (JSON.parse(v) as DirRef) : null;
	} catch {
		return null;
	}
}

export function rememberOutputDir(feature: string, dir: DirRef | null) {
	if (dir) localStorage.setItem(OUT_KEY(feature), JSON.stringify(dir));
	else localStorage.removeItem(OUT_KEY(feature));
}
