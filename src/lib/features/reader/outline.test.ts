import { describe, expect, it } from 'vitest';
import { buildOutline, flattenOutline } from './outline.ts';

const item = (title: string, dest: string | unknown[] | null, items: never[] | unknown[] = []) =>
	({ title, dest, items }) as never;

describe('outline', () => {
	it('resolves pages, keeps broken entries and nests ids', async () => {
		const raw = [
			item('Intro', [0]),
			item('Part', 'named', [item('Chapter', [{ num: 9, gen: 0 }]), item('Broken', 'missing')]),
			item('  ', null)
		];
		const tree = await buildOutline(raw, async (d) =>
			Array.isArray(d) ? (typeof d[0] === 'number' ? d[0] + 1 : 7) : d === 'named' ? 3 : null
		);
		expect(tree.map((n) => [n.id, n.title, n.page])).toEqual([
			['0', 'Intro', 1],
			['1', 'Part', 3],
			['2', 'Untitled', null]
		]);
		expect(tree[1]!.children.map((n) => [n.id, n.page])).toEqual([
			['1.0', 7],
			['1.1', null]
		]);
	});

	it('flattens only expanded branches', async () => {
		const tree = await buildOutline(
			[item('A', [0], [item('A1', [1], [item('A1a', [2])])]), item('B', [3])],
			async (d) => (d as number[])[0]! + 1
		);
		const titles = (open: string[]) =>
			flattenOutline(tree, new Set(open)).map((r) => `${r.depth}:${r.node.title}`);
		expect(titles([])).toEqual(['0:A', '0:B']);
		expect(titles(['0'])).toEqual(['0:A', '1:A1', '0:B']);
		expect(titles(['0', '0.0'])).toEqual(['0:A', '1:A1', '2:A1a', '0:B']);
		// A collapsed parent hides open grandchildren.
		expect(titles(['0.0'])).toEqual(['0:A', '0:B']);
	});
});
