// Error and warning texts. Every error a command can return has a specific message
// (CLAUDE.md rule 7): what went wrong and, where possible, what to do.
const s = (n: number, one: string, many: string) => (n === 1 ? one : many);

export const errors = {
	unexpected: 'Something unexpected happened. Try again; if it keeps happening, restart the app.',
	emptyFile: 'The file is empty.',
	notAPdf: 'This file is not a PDF.',
	corrupt: (detail: string) =>
		`This PDF is damaged and could not be read. Try opening it in another program and saving a new copy. (${detail})`,
	noPages: 'This PDF has no pages.',
	passwordRequired: 'This PDF is password-protected. Enter its password to open it.',
	wrongPassword: 'The password is incorrect.',
	unsupportedEncryption: (detail: string) =>
		`This PDF uses an encryption method that is not supported (${detail}).`,
	line: (line: number, message: string) => `Line ${line}: ${message}`,
	inFile: (name: string, message: string) => `${name}: ${message}`,
	cancelled: 'Cancelled.',
	read: (detail: string) => `Could not read the file (${detail}).`,
	write: (detail: string) => `Could not write the PDF (${detail}).`,
	internal: (detail: string) => `Unexpected internal error: ${detail}`,
	range: {
		empty: 'Enter at least one page or range, for example 1-3, 5.',
		pageZero: 'Page 0 does not exist. Pages start at 1.',
		outOfBounds: (page: number, total: number) =>
			`Page ${page} is past the end: this PDF has ${total} pages.`,
		endOffsetTooLarge: (offset: number, total: number) =>
			`"end-${offset}" is before page 1: this PDF has ${total} pages.`,
		unknownToken: (token: string) =>
			`"${token}" is not a page or range. Use numbers like 1-3, 5, 8-end, odd or even.`,
		missingBound: (token: string) =>
			`"${token}" is incomplete. A range needs a page on at least one side of the dash.`,
		noMatchingPages: (token: string) => `"${token}" selects no pages in this PDF.`
	},
	plan: {
		pageMissing: (page: number) => `Page ${page} does not exist in this PDF.`,
		pageOutOfRange: (page: number, total: number) =>
			`Page ${page} does not exist: this PDF has ${total} pages.`,
		emptyOutput: 'An output needs at least one page.',
		emptyGroup: 'Every file needs at least one page.',
		noOutputs: 'Nothing to split: the plan has no outputs.',
		noPages: 'No pages selected.',
		maxSizeTooSmall: 'Enter a maximum size of at least 10 KB.',
		fileListChanged: 'The file list changed. Try again.',
		namesMismatch: 'Each output needs exactly one file name.',
		noFiles: 'Add at least one PDF to merge.',
		badRotation: 'Rotation must be 0, 90, 180 or 270 degrees.',
		badPageSize: 'Enter a page size between 1 and 5080 mm on each side.',
		negativeMargin: 'The margin cannot be negative.',
		marginTooLarge:
			'The margin is too large for this page size: nothing would be left to print on.',
		everyNTooSmall: 'Enter how many pages each file should have (1 or more).',
		partsTooFew: 'Enter how many files to make (1 or more).',
		partsTooMany: (total: number) =>
			`This PDF has ${total} pages, so it can be split into at most ${total} files.`,
		cutIsRange: (text: string) =>
			`"${text}" is a range. List single pages to cut after, for example 3, 7.`,
		listEmpty: 'Write one line per file, for example: Chapter 1 | 1-12',
		listLineNoPages: (line: number, name: string) =>
			`Line ${line} has no pages. Add them after a | , for example: ${name || 'Name'} | 1-5`,
		noBookmarks: 'This PDF has no bookmarks. Choose another way to split.',
		noBookmarksAtLevel: (level: number) => `This PDF has no bookmarks at level ${level} or above.`,
		badTargetDpi: 'Target resolution must be between 36 and 1200 DPI.',
		badThresholdDpi: 'Only downsample above must be at least the target resolution.',
		badQuality: 'JPEG quality must be between 1 and 100.'
	},
	io: {
		read: 'Could not read',
		open: 'Could not open',
		createFolder: 'Could not create the folder',
		write: 'Could not save',
		settings: 'Could not use the settings file',
		background: 'A background task failed',
		revealFolder: 'Could not open the folder',
		fullscreen: 'Could not switch to full screen',
		print: 'Could not open the print dialog',
		filePicker: 'Could not open the file picker',
		folderPicker: 'Could not open the folder picker',
		unknownSetting: 'This setting cannot be saved.',
		settingTooLarge: 'This setting is too large to save.',
		revealUnsupported: 'Opening the folder is not supported on this device.',
		uriUnsupported: 'This kind of file location only works on Android.',
		notOpen: 'This file is no longer open. Open it again.',
		badRange: 'The file could not be read at that position. Open it again.',
		notFound: 'it does not exist (moved, renamed or deleted?)',
		permissionDenied: 'permission was denied. Choose another folder or check its permissions.',
		diskFull: 'the disk is full. Free some space and try again.'
	},
	naming: {
		defaultNamesUsed: (n: number) => `${n} ${s(n, 'file uses', 'files use')} the default name.`,
		unusedLines: (n: number) =>
			`${n} ${s(n, 'line is', 'lines are')} not used: there are more names than files.`,
		duplicatesRenamed: (n: number) => `${n} duplicate ${s(n, 'name', 'names')} got a number added.`,
		unknownPlaceholder: (p: string) => `{${p}} is not a known placeholder and was kept as text.`,
		emptyName: (line: number) => `Line ${line} has no usable name, so the default name is used.`,
		sanitized: (n: number) =>
			`${n} ${s(n, 'name was', 'names were')} changed to be a valid file name.`
	},
	warning: {
		backwards: (text: string) =>
			`"${text}" goes backwards, so its pages come out in reverse order.`,
		cutIgnored: (page: number) => `Cutting after page ${page} does nothing: it is the last page.`,
		mergeBackwards: (name: string, text: string) =>
			`${name}: "${text}" runs backwards, so its pages come out in reverse order.`,
		fileN: (n: number) => `File ${n}`,
		annotationsDropped:
			'With one page size, links, comments and form fields are removed: they cannot be scaled with the page.'
	}
};
