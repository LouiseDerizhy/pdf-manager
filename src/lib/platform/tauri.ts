import * as cmd from '#lib/ipc/commands.ts';
import type { FileRef, PickedFile } from '#lib/ipc/types.ts';
import type { FileGateway, PlatformKind, RangeSource } from './FileGateway.ts';

/** Gateway for the Tauri app. Desktop and Android share the same Rust commands. */
export function createTauriGateway(kind: Exclude<PlatformKind, 'browser'>): FileGateway {
	return {
		kind,
		canReveal: kind === 'desktop',
		hasDefaultOutputDir: kind === 'desktop',
		pickPdfs: (multiple) => cmd.pickPdfs(multiple),
		pickOutputDir: () => cmd.pickOutputDir(),
		defaultOutputDir: (file: FileRef) => cmd.defaultOutputDir(file),
		openRange: (file: FileRef) => openTauriRange(file),
		reveal: (file: FileRef) => cmd.revealFile(file),
		async onDrop(onFiles, onHover) {
			if (kind !== 'desktop') return () => {};
			const { getCurrentWebview } = await import('@tauri-apps/api/webview');
			return getCurrentWebview().onDragDropEvent(async (e) => {
				const p = e.payload;
				if (p.type === 'enter' || p.type === 'over') onHover?.(true);
				else if (p.type === 'leave') onHover?.(false);
				else if (p.type === 'drop') {
					onHover?.(false);
					const files: PickedFile[] = await cmd.describePaths(p.paths);
					if (files.length) onFiles(files);
				}
			});
		},
		async onOpenFiles(onFiles) {
			if (kind !== 'desktop') return () => {};
			const { listen } = await import('@tauri-apps/api/event');
			// The Rust side queues the files; drain on every event and once now, for the
			// files given at start-up (or that arrived before this listener existed).
			const drain = async () => {
				const files = await cmd.takeLaunchFiles();
				if (files.length) onFiles(files);
			};
			const off = await listen('open-files', () => void drain());
			await drain();
			return off;
		},
		adoptDroppedFiles: () => []
	};
}

/** Range reads through the Rust `open_reader` / `read_range` commands. */
async function openTauriRange(file: FileRef): Promise<RangeSource> {
	let opened = await cmd.openReader(file);
	return {
		length: opened.length,
		async read(start, end) {
			try {
				return new Uint8Array(await cmd.readRange(opened.handle, start, end));
			} catch {
				// The handle may have been evicted (many files open): reopen once and retry.
				opened = await cmd.openReader(file);
				return new Uint8Array(await cmd.readRange(opened.handle, start, end));
			}
		},
		close: () => void cmd.closeReader(opened.handle).catch(() => {})
	};
}
