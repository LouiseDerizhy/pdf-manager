const s = (n: number, one: string, many: string) => (n === 1 ? one : many);

export const split = {
	title: 'Split',
	lede: 'Cut one PDF into several files: by page ranges, every few pages, or one file per page.',
	dropTitle: 'Drop a PDF to split',
	dropTitleAndroid: 'Choose a PDF to split',
	dropHint: 'The original file is never changed. New files are saved next to it.',
	dropHintAndroid: 'The original file is never changed. You choose where the new files go.',
	largeFile: 'This file is larger than 200 MB. Splitting it may run out of memory on this device.',
	passwordHint: 'This PDF is password-protected. The split files are saved without a password.',
	how: 'How to split',
	modeLabel: 'Split mode',
	modes: {
		ranges: { label: 'Ranges', hint: 'One file per range.' },
		extract: { label: 'Extract', hint: 'All chosen pages in one file.' },
		everyN: { label: 'Every N pages', hint: 'Files of the same length.' },
		equalParts: { label: 'Equal parts', hint: 'A set number of files.' },
		cutAfter: { label: 'Cut after', hint: 'Cut after the pages you list.' },
		perPage: { label: 'Each page', hint: 'One file per page.' },
		bookmarks: { label: 'Bookmarks', hint: 'One file per chapter.' },
		maxSize: {
			label: 'Max size',
			hint: 'Files no larger than a size you choose, for email or upload limits.'
		},
		list: { label: 'Name list', hint: 'Each line: name | pages.' }
	},
	pages: 'Pages',
	rangesHint: 'Each range becomes one file. Examples: 1-3, 5, 8-end',
	extractHint: 'Examples: 1-3, 5, 8-end, odd, even, end-2',
	perFile: 'Pages per file',
	parts: 'Number of files',
	partsHint: 'Leftover pages go to the first files.',
	cutAfter: 'Cut after pages',
	cutHint: 'Or click the scissors between the pages below.',
	level: 'Bookmark level',
	level1: 'Chapters (level 1)',
	level2: 'Sections (level 2)',
	level3: 'Subsections (level 3)',
	maxSize: 'Largest file size (MB)',
	maxSizeHint: 'Sizes are estimated before splitting and checked after.',
	oversized: (pages: number[], limit: string) =>
		pages.length === 1
			? `Page ${pages[0]} is larger than ${limit} on its own, so it gets a file that is over the limit.`
			: `Pages ${pages.join(', ')} are larger than ${limit} on their own, so each gets a file that is over the limit.`,
	estimating: 'Estimating sizes…',
	listHint: 'Write the files in the list below, one per line: name | pages.',
	names: 'File names',
	subfolder: 'Put the files in a new folder',
	keepMeta: 'Keep title and author',
	keepMetaHint: 'Copies the document information into every file.',
	keepBookmarks: 'Keep bookmarks',
	keepBookmarksHint: 'Each file gets the bookmarks that point to its pages.',
	useSourceFolder: "Use the PDF's folder",
	run: (n: number) => `Split into ${n} ${s(n, 'file', 'files')}`,
	runIdle: 'Split',
	running: 'Splitting',
	progress: (done: number, total: number) => `${done} of ${total} files written`,
	result: (made: number, skipped: number) =>
		`Split into ${made} ${s(made, 'file', 'files')}.` +
		(skipped ? ` ${skipped} skipped because they already exist.` : ''),
	overLimit: (n: number, limit: string) =>
		`${n} ${s(n, 'file came', 'files came')} out larger than ${limit}. Try a smaller limit.`,
	created: 'Created',
	// Names editor
	namesLabel: 'File names, one per line',
	listLabel: 'Files: one per line, name | pages',
	namesPlaceholder: 'Paste or type names, one per line.\nLeave empty to use the pattern below.',
	listPlaceholder: 'Cover | 1\nChapter 1 | 2-14\nChapter 2 | 15-end',
	namesHint: 'Placeholders: {original} {n} {n:03} {start} {end} {pages} {date} {bookmark}',
	listTabHint: 'A TAB works like |, so you can paste two columns from a spreadsheet.',
	unusedLines: (lines: number[]) =>
		`${s(lines.length, 'Line', 'Lines')} ${lines.join(', ')} not used: there are more names than files.`,
	pattern: 'Pattern for unnamed files',
	fill: 'Fill from pattern',
	clear: 'Clear',
	copyList: 'Copy list',
	tableCaption: 'Files that will be created',
	colPages: 'Pages',
	colCount: 'Count',
	colName: 'File name',
	colStatus: 'Status',
	numberAdded: 'Number added',
	charsReplaced: 'Characters replaced',
	defaultName: 'Default name',
	nameOf: (n: number) => `Name of file ${n}`,
	// Thumbnail strip
	stripLabel: 'Pages',
	fileN: (n: number) => `File ${n}`,
	cutAfterPage: (n: number) => `Cut after page ${n}`
};
