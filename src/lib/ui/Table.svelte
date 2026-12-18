<script lang="ts" generics="Row">
	import type { Snippet } from 'svelte';

	interface Column {
		key: string;
		label: string;
		align?: 'start' | 'end';
		mono?: boolean;
		width?: string;
	}

	interface Props {
		caption: string;
		columns: Column[];
		rows: Row[];
		rowKey: (row: Row, index: number) => string | number;
		/** Render a cell. Receives the row, the column key and the row index. */
		cell: Snippet<[Row, string, number]>;
		/** Rows that should be visually flagged (warnings). */
		flagged?: (row: Row) => boolean;
	}

	let { caption, columns, rows, rowKey, cell, flagged }: Props = $props();
</script>

<div class="scroll">
	<table>
		<caption class="visually-hidden">{caption}</caption>
		<thead>
			<tr>
				{#each columns as c (c.key)}
					<th scope="col" class:end={c.align === 'end'} style:width={c.width}>{c.label}</th>
				{/each}
			</tr>
		</thead>
		<tbody>
			{#each rows as row, i (rowKey(row, i))}
				<tr class:flag={flagged?.(row)}>
					{#each columns as c (c.key)}
						<td class:end={c.align === 'end'} class:mono={c.mono}>{@render cell(row, c.key, i)}</td>
					{/each}
				</tr>
			{/each}
		</tbody>
	</table>
</div>

<style>
	.scroll {
		overflow: auto;
		border: var(--border-w) solid var(--border);
		border-radius: var(--radius-lg);
	}
	table {
		width: 100%;
		border-collapse: collapse;
		font-size: var(--text-sm);
	}
	th {
		position: sticky;
		top: 0;
		padding: var(--space-2) var(--space-3);
		background: var(--surface);
		border-bottom: var(--border-w) solid var(--border);
		text-align: start;
		font-weight: 600;
		color: var(--fg-soft);
		white-space: nowrap;
	}
	td {
		padding: var(--space-2) var(--space-3);
		border-bottom: var(--border-w) solid var(--border);
		vertical-align: middle;
	}
	tr:last-child td {
		border-bottom: 0;
	}
	.end {
		text-align: end;
	}
	tr.flag td {
		font-weight: 650;
	}
	tr.flag td:first-child {
		box-shadow: inset 3px 0 0 var(--fg);
	}
</style>
