import type { DirRef, PickedFile } from '#lib/ipc/types.ts';
import type { Tabs } from '#lib/features/reader/tabs.ts';
import { prefs } from '#lib/prefs.svelte.ts';

/** Hand-off between features within one session (e.g. "Open in Reader"). */
class Session {
	/** Files another feature, or the system ("Open with"), asked the Reader to open as tabs. */
	readerFiles = $state<PickedFile[]>([]);
	/** Reader tabs, kept while the user visits other features. */
	readerTabs = $state<Tabs>({ list: [], active: -1 });
	/** Reader quick action "Split from here": the file and the page to cut before. */
	splitFile = $state<{ file: PickedFile; from: number } | null>(null);
	/** Reader quick actions "Send to Merge" and "Compress". */
	mergeFiles = $state<PickedFile[]>([]);
	compressFiles = $state<PickedFile[]>([]);
	/** Fullscreen or presentation: the app navigation is hidden. */
	immersive = $state(false);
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
