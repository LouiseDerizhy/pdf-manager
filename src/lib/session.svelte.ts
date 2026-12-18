import type { DirRef, PickedFile } from '#lib/ipc/types.ts';
import { prefs } from '#lib/prefs.svelte.ts';

/** Hand-off between features within one session (e.g. "Open in Reader"). */
class Session {
	/** A file another feature asked the Reader to open. */
	readerFile = $state<PickedFile | null>(null);
}

export const session = new Session();

// ---- remembered output folders (SPEC G4), kept in the prefs store ----------

/** Output folder the user chose last time for this feature, if any. */
export function rememberedOutputDir(feature: string): DirRef | null {
	return prefs.outputDir(feature);
}

export function rememberOutputDir(feature: string, dir: DirRef | null) {
	prefs.setOutputDir(feature, dir);
}
