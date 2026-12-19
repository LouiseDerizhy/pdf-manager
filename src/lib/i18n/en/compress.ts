const n = (k: number, one: string, many: string) => `${k} ${k === 1 ? one : many}`;

export const compress = {
	title: 'Compress',
	lede: 'Make PDFs smaller. Most of the saving comes from lowering image quality; files that are mostly text shrink very little.',
	dropTitle: 'Drop PDFs to compress',
	dropTitleAndroid: 'Choose PDFs to compress',
	dropHint: 'Several files at once is fine. If a result would be larger, the original is kept.',
	largeFile: 'A file is larger than 200 MB. Compressing it may run out of memory on this device.',
	files: 'Files',
	imageShareLabel: (pct: number) => `Images are ${pct}% of the file`,
	imageLine: (count: number, pct: number) => `${n(count, 'image', 'images')}, ${pct}% of the file`,
	noImages: 'No images',
	toReduce: (k: number) => `; ${k} to reduce`,
	remove: (name: string) => `Remove ${name}`,
	add: 'Add PDFs',
	how: 'How much',
	presetLabel: 'Compression',
	presets: {
		lossless: {
			label: 'Lossless',
			summary: 'Repacks the file without touching what you see. Usually saves only a little.'
		},
		balanced: {
			label: 'Balanced',
			summary: 'Images above 150 DPI are reduced to 150 DPI, JPEG quality 75. Good for screens.'
		},
		strong: {
			label: 'Strong',
			summary: 'Images reduced to 100 DPI, JPEG quality 60. Smallest files; photos look softer.'
		},
		custom: { label: 'Custom', summary: 'Choose the resolution, quality and colour yourself.' }
	},
	targetDpi: 'Reduce images to (DPI)',
	thresholdDpi: 'Only images above (DPI)',
	quality: 'JPEG quality (1–100)',
	grayscale: 'Convert colour images to grayscale',
	errTarget: 'Use 36 to 1200 DPI.',
	errThreshold: 'Use a number up to 2400 DPI.',
	errThresholdLow: 'Must be at least the target resolution.',
	errQuality: 'Use a whole number from 1 to 100.',
	untouched:
		'Text, vector drawings, links, forms and bookmarks are never changed. CMYK, JBIG2 and other images that cannot be re-encoded safely stay as they are.',
	alsoRemove: 'Also remove',
	metadata: 'Document information and XMP metadata',
	thumbnails: 'Embedded page thumbnails',
	attachments: 'Attached files',
	javascript: 'JavaScript',
	foundIn: (k: number, total: number) => `Found in ${k} of ${total}`,
	attachmentsFound: (k: number, total: number) =>
		`Found in ${k} of ${total}. They are deleted from the copy.`,
	javascriptFound: (k: number, total: number) =>
		`Found in ${k} of ${total}. Form calculations stop working.`,
	noneFound: 'None found',
	suffix: 'Add to file names',
	useFirstFolder: "Use the first PDF's folder",
	run: (k: number) => `Compress ${n(k, 'file', 'files')}`,
	fixCustom: 'Fix the custom settings first.',
	running: 'Compressing',
	runningFile: (name: string) => `Compressing ${name}`,
	stageImage: (i: number, total: number) => `image ${i} of ${total}`,
	stageWrite: 'writing',
	stageRepack: 'repacking',
	progress: (i: number, total: number, stage: string) => `File ${i} of ${total}, ${stage}`,
	result: (done: number, total: number, failed: number) =>
		`Compressed ${done} of ${n(total, 'file', 'files')}.` +
		(failed ? ` ${failed} could not be compressed; see the table.` : ''),
	results: 'Results',
	total: (before: string, after: string, pct: number) => `${before} → ${after}, saved ${pct}%`,
	tableCaption: 'Compression results',
	colName: 'Name',
	colBefore: 'Before',
	colAfter: 'After',
	colSaved: 'Saved',
	colNotes: 'Notes',
	notSaved: '; not saved: a file with that name exists',
	compare: 'Compare',
	compareWith: (name: string) => `Compare ${name} with the original`,
	open: 'Open',
	// Sentences built in state.ts
	skipped: {
		cmyk: (k: number) => n(k, 'CMYK or spot-colour image', 'CMYK or spot-colour images'),
		jbig2: (k: number) => n(k, 'JBIG2 scan', 'JBIG2 scans'),
		jpx: (k: number) => n(k, 'JPEG 2000 image', 'JPEG 2000 images'),
		fax: (k: number) => n(k, 'fax-encoded scan', 'fax-encoded scans'),
		indexed: (k: number) => n(k, 'indexed-colour image', 'indexed-colour images'),
		masked: (k: number) => n(k, 'masked image', 'masked images'),
		tooLarge: (k: number) => n(k, 'very large image', 'very large images'),
		unsupported: (k: number) => n(k, 'image in another format', 'images in other formats')
	},
	expect: {
		noImages: 'No images: only lossless repacking applies, so expect a small saving.',
		smallShare: (pct: number) =>
			`Images are only ${pct}% of this file. Text and drawings make up the rest, so expect a small saving.`,
		lossless: (pct: number) =>
			`Images are ${pct}% of this file. Lossless keeps them as they are; Balanced or Strong would reduce them.`,
		reduce: (k: number, dpi: number, pct: number) =>
			`${n(k, 'image', 'images')} will be reduced to ${dpi} DPI (images are ${pct}% of the file).`,
		alreadyLow: (threshold: number, max: number | null) =>
			`Images are already at or below ${threshold} DPI${max ? ` (highest ${max} DPI)` : ''}. They are only re-encoded where that is clearly smaller.`,
		skipped: (list: string) => `Left unchanged because they cannot be re-encoded safely: ${list}.`,
		password: 'The result keeps the same password.'
	},
	notes: {
		kept: 'already optimal, no new file (original unchanged)',
		reduced: (k: number) => `${n(k, 'image', 'images')} reduced`,
		reencoded: (k: number) => `${n(k, 'image', 'images')} re-encoded`,
		unchanged: (list: string) => `unchanged: ${list}`,
		duplicates: (k: number) => `${n(k, 'duplicate', 'duplicates')} merged`,
		metadata: 'metadata',
		thumbnails: (k: number) => n(k, 'thumbnail', 'thumbnails'),
		attachments: (k: number) => n(k, 'attachment', 'attachments'),
		scripts: (k: number) => n(k, 'script', 'scripts'),
		removed: (list: string) => `removed ${list}`,
		repacked: 'repacked without changing content',
		password: 'password kept'
	}
};
