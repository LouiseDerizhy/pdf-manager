import type { FileRef, PickedFile } from '#lib/ipc/types.ts';
import type { FileGateway } from './FileGateway.ts';

/**
 * Gateway for running the UI in a plain browser (vite dev server, Playwright).
 * Files live in memory; nothing can be written, so jobs must be mocked in tests.
 */
export function createBrowserGateway(): FileGateway {
	const files = new Map<string, File>();
	let next = 1;

	const adopt = (list: File[]): PickedFile[] =>
		list.map((f) => {
			const id = `mem-${next++}`;
			files.set(id, f);
			return { file: { kind: 'memory', id }, name: f.name, size: f.size, modified: f.lastModified };
		});

	const pick = (multiple: boolean) =>
		new Promise<PickedFile[]>((resolve) => {
			const input = document.createElement('input');
			input.type = 'file';
			input.accept = 'application/pdf,.pdf';
			input.multiple = multiple;
			input.onchange = () => resolve(adopt(Array.from(input.files ?? [])));
			input.oncancel = () => resolve([]);
			input.click();
		});

	return {
		kind: 'browser',
		canReveal: false,
		hasDefaultOutputDir: true,
		pickPdfs: pick,
		pickOutputDir: async () => ({ kind: 'memory', id: 'downloads' }),
		defaultOutputDir: async () => ({ kind: 'memory', id: 'downloads' }),
		async openRange(file: FileRef) {
			if (file.kind !== 'memory') throw { message: 'Only in-memory files exist in the browser.' };
			const f = files.get(file.id);
			if (!f) throw { message: 'The file is no longer available. Choose it again.' };
			return {
				length: f.size,
				read: async (start: number, end: number) =>
					new Uint8Array(await f.slice(start, end).arrayBuffer()),
				close: () => {}
			};
		},
		reveal: async () => {},
		onDrop: async () => () => {},
		onOpenFiles: async () => () => {},
		adoptDroppedFiles: adopt
	};
}
