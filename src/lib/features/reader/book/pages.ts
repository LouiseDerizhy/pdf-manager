// Page images for book view. PDF.js renders each page to a canvas at the size it is
// shown (times devicePixelRatio), the canvas becomes a blob URL, and the image is
// released as soon as the page leaves the render window. Only one page renders at a
// time, so turning pages stays responsive and memory stays bounded.
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist';

export interface PageColors {
	background: string;
	foreground: string;
}

/** Image width steps: small resizes reuse the image already shown. */
const STEP = 160;
/** Sharper than this costs memory without a visible gain. */
const MAX_DPR = 3;

export interface PageImages {
	/** Ask for these pages (0-based, most important first); others are released. */
	want(order: number[], cssWidth: number, cssHeight: number): void;
	destroy(): void;
}

interface Slot {
	url: string | null;
	/** Device-pixel box the image was rendered for. */
	box: number;
}

export function createPageImages(
	doc: PDFDocumentProxy,
	images: HTMLImageElement[],
	colors: PageColors | null,
	onrendered?: (page: number) => void
): PageImages {
	const slots: Slot[] = images.map(() => ({ url: null, box: 0 }));
	let queue: number[] = [];
	let wanted = new Set<number>();
	let box = { w: 0, h: 0 };
	let running = false;
	let task: RenderTask | null = null;
	let dead = false;

	function release(i: number) {
		const s = slots[i]!;
		if (!s.url) return;
		images[i]!.removeAttribute('src');
		URL.revokeObjectURL(s.url);
		s.url = null;
		s.box = 0;
	}

	async function render(i: number, w: number, h: number) {
		const page = await doc.getPage(i + 1);
		try {
			const base = page.getViewport({ scale: 1 });
			const scale = Math.min(w / base.width, h / base.height);
			const viewport = page.getViewport({ scale });
			const canvas = document.createElement('canvas');
			canvas.width = Math.max(1, Math.round(viewport.width));
			canvas.height = Math.max(1, Math.round(viewport.height));
			task = page.render({ canvas, viewport, pageColors: colors ?? undefined });
			await task.promise;
			task = null;
			// WebP keeps text crisp at a fraction of PNG's encoding time; browsers without it
			// fall back to PNG.
			const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/webp', 0.92));
			canvas.width = canvas.height = 0;
			// Left the window while rendering: drop it.
			if (!blob || dead || !wanted.has(i)) return;
			const s = slots[i]!;
			const old = s.url;
			s.url = URL.createObjectURL(blob);
			s.box = w;
			images[i]!.src = s.url;
			if (old) URL.revokeObjectURL(old);
			onrendered?.(i);
		} finally {
			page.cleanup();
		}
	}

	async function pump() {
		if (running) return;
		running = true;
		try {
			while (!dead && queue.length) {
				const i = queue.shift()!;
				const { w, h } = box;
				if (slots[i]!.box >= w) continue;
				try {
					await render(i, w, h);
				} catch (e) {
					task = null;
					if ((e as { name?: string })?.name !== 'RenderingCancelledException')
						console.warn(`Book view: page ${i + 1} did not render`, e);
				}
			}
		} finally {
			running = false;
		}
	}

	return {
		want(order, cssWidth, cssHeight) {
			if (dead || cssWidth <= 0 || cssHeight <= 0) return;
			const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
			const w = Math.ceil((cssWidth * dpr) / STEP) * STEP;
			box = { w, h: Math.ceil((w * cssHeight) / cssWidth) };
			wanted = new Set(order);
			for (let i = 0; i < slots.length; i++) if (!wanted.has(i)) release(i);
			queue = order.filter((i) => slots[i]!.box < box.w);
			void pump();
		},
		destroy() {
			dead = true;
			queue = [];
			task?.cancel();
			for (let i = 0; i < slots.length; i++) release(i);
		}
	};
}
