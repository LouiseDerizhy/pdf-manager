import * as cmd from '#lib/ipc/commands.ts';
import type { FileRef, PickedFile } from '#lib/ipc/types.ts';
import type { FileGateway, PlatformKind } from './FileGateway.ts';

/** Gateway for the Tauri app. Desktop and Android share the same Rust commands. */
export function createTauriGateway(kind: Exclude<PlatformKind, 'browser'>): FileGateway {
	return {
		kind,
		canReveal: kind === 'desktop',
		hasDefaultOutputDir: kind === 'desktop',
		pickPdfs: (multiple) => cmd.pickPdfs(multiple),
		pickOutputDir: () => cmd.pickOutputDir(),
		defaultOutputDir: (file: FileRef) => cmd.defaultOutputDir(file),
		readBytes: (file: FileRef) => cmd.readFile(file),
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
		adoptDroppedFiles: () => []
	};
}
