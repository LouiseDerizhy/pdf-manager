// The PDF's own table of contents (outline), resolved to page numbers for display.
import type { PDFDocumentProxy } from 'pdfjs-dist';

export interface OutlineNode {
	id: string;
	title: string;
	/** Destination to hand to the link service; null when the entry points nowhere. */
	dest: unknown;
	/** 1-based page the entry points to, when it can be resolved. */
	page: number | null;
	children: OutlineNode[];
}

interface RawItem {
	title: string;
	dest: string | unknown[] | null;
	items: RawItem[];
}

type Resolver = (dest: string | unknown[]) => Promise<number | null>;

/** Upper bound on entries we resolve, so a pathological outline cannot stall the UI. */
const MAX_ENTRIES = 5000;

export async function resolveOutline(doc: PDFDocumentProxy): Promise<OutlineNode[]> {
	const raw = ((await doc.getOutline()) ?? []) as unknown as RawItem[];
	const resolve: Resolver = async (dest) => {
		try {
			const explicit = typeof dest === 'string' ? await doc.getDestination(dest) : dest;
			const target = explicit?.[0];
			if (typeof target === 'number') return target + 1;
			if (target && typeof target === 'object') {
				return (await doc.getPageIndex(target as { num: number; gen: number })) + 1;
			}
		} catch {
			// Broken destination: shown, but without a page number.
		}
		return null;
	};
	return buildOutline(raw, resolve);
}

export async function buildOutline(raw: RawItem[], resolve: Resolver): Promise<OutlineNode[]> {
	let count = 0;
	const walk = async (items: RawItem[], prefix: string): Promise<OutlineNode[]> => {
		const out: OutlineNode[] = [];
		for (const [i, item] of items.entries()) {
			if (++count > MAX_ENTRIES) break;
			const id = prefix ? `${prefix}.${i}` : String(i);
			const dest = item.dest ?? null;
			out.push({
				id,
				title: (item.title ?? '').trim() || 'Untitled',
				dest,
				page: dest === null ? null : await resolve(dest),
				children: await walk(item.items ?? [], id)
			});
		}
		return out;
	};
	return walk(raw, '');
}

/** Visible rows of the tree: children of expanded nodes only. */
export function flattenOutline(
	nodes: OutlineNode[],
	open: Set<string>,
	depth = 0
): { node: OutlineNode; depth: number }[] {
	return nodes.flatMap((node) => [
		{ node, depth },
		...(open.has(node.id) ? flattenOutline(node.children, open, depth + 1) : [])
	]);
}
