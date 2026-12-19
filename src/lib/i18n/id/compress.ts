import type { Messages } from '../en.ts';

export const compress: Messages['compress'] = {
	title: 'Kompres',
	lede: 'Perkecil PDF. Sebagian besar penghematan datang dari menurunkan kualitas gambar; file yang sebagian besar teks hanya mengecil sedikit.',
	dropTitle: 'Letakkan PDF untuk dikompres',
	dropTitleAndroid: 'Pilih PDF untuk dikompres',
	dropHint:
		'Beberapa file sekaligus boleh. Jika hasilnya lebih besar, file asli yang dipertahankan.',
	largeFile:
		'Ada file yang lebih besar dari 200 MB. Mengompresnya bisa kehabisan memori di perangkat ini.',
	files: 'File',
	imageShareLabel: (pct: number) => `Gambar mengisi ${pct}% file`,
	imageLine: (count: number, pct: number) => `${count} gambar, ${pct}% dari file`,
	noImages: 'Tanpa gambar',
	toReduce: (k: number) => `; ${k} akan diperkecil`,
	remove: (name: string) => `Hapus ${name}`,
	add: 'Tambah PDF',
	how: 'Seberapa kecil',
	presetLabel: 'Kompresi',
	presets: {
		lossless: {
			label: 'Tanpa rugi',
			summary: 'Mengemas ulang file tanpa mengubah tampilan. Biasanya hanya hemat sedikit.'
		},
		balanced: {
			label: 'Seimbang',
			summary: 'Gambar di atas 150 DPI diturunkan ke 150 DPI, kualitas JPEG 75. Cocok untuk layar.'
		},
		strong: {
			label: 'Kuat',
			summary:
				'Gambar diturunkan ke 100 DPI, kualitas JPEG 60. File terkecil; foto tampak lebih lembut.'
		},
		custom: { label: 'Khusus', summary: 'Atur sendiri resolusi, kualitas dan warna.' }
	},
	targetDpi: 'Turunkan gambar ke (DPI)',
	thresholdDpi: 'Hanya gambar di atas (DPI)',
	quality: 'Kualitas JPEG (1–100)',
	grayscale: 'Ubah gambar berwarna menjadi abu-abu',
	errTarget: 'Pakai 36 sampai 1200 DPI.',
	errThreshold: 'Pakai angka sampai 2400 DPI.',
	errThresholdLow: 'Minimal sama dengan resolusi target.',
	errQuality: 'Pakai bilangan bulat 1 sampai 100.',
	untouched:
		'Teks, gambar vektor, tautan, formulir dan bookmark tidak pernah diubah. Gambar CMYK, JBIG2 dan gambar lain yang tidak aman di-encode ulang dibiarkan apa adanya.',
	alsoRemove: 'Hapus juga',
	metadata: 'Informasi dokumen dan metadata XMP',
	thumbnails: 'Thumbnail halaman tertanam',
	attachments: 'File lampiran',
	javascript: 'JavaScript',
	foundIn: (k: number, total: number) => `Ada di ${k} dari ${total}`,
	attachmentsFound: (k: number, total: number) =>
		`Ada di ${k} dari ${total}. Lampiran dihapus dari salinan.`,
	javascriptFound: (k: number, total: number) =>
		`Ada di ${k} dari ${total}. Perhitungan formulir berhenti berfungsi.`,
	noneFound: 'Tidak ditemukan',
	suffix: 'Tambahkan ke nama file',
	useFirstFolder: 'Pakai folder PDF pertama',
	run: (k: number) => `Kompres ${k} file`,
	fixCustom: 'Perbaiki dulu setelan khusus.',
	running: 'Mengompres',
	runningFile: (name: string) => `Mengompres ${name}`,
	stageImage: (i: number, total: number) => `gambar ${i} dari ${total}`,
	stageWrite: 'menulis',
	stageRepack: 'mengemas ulang',
	progress: (i: number, total: number, stage: string) => `File ${i} dari ${total}, ${stage}`,
	result: (done: number, total: number, failed: number) =>
		`${done} dari ${total} file dikompres.` +
		(failed ? ` ${failed} gagal dikompres; lihat tabel.` : ''),
	results: 'Hasil',
	total: (before: string, after: string, pct: number) => `${before} → ${after}, hemat ${pct}%`,
	tableCaption: 'Hasil kompresi',
	colName: 'Nama',
	colBefore: 'Sebelum',
	colAfter: 'Sesudah',
	colSaved: 'Hemat',
	colNotes: 'Catatan',
	notSaved: '; tidak disimpan: sudah ada file dengan nama itu',
	compare: 'Bandingkan',
	compareWith: (name: string) => `Bandingkan ${name} dengan aslinya`,
	open: 'Buka',
	skipped: {
		cmyk: (k: number) => `${k} gambar CMYK atau warna spot`,
		jbig2: (k: number) => `${k} hasil pindai JBIG2`,
		jpx: (k: number) => `${k} gambar JPEG 2000`,
		fax: (k: number) => `${k} hasil pindai berformat faks`,
		indexed: (k: number) => `${k} gambar warna terindeks`,
		masked: (k: number) => `${k} gambar bermasker`,
		tooLarge: (k: number) => `${k} gambar sangat besar`,
		unsupported: (k: number) => `${k} gambar berformat lain`
	},
	expect: {
		noImages: 'Tanpa gambar: hanya pengemasan ulang tanpa rugi, jadi penghematannya kecil.',
		smallShare: (pct: number) =>
			`Gambar hanya ${pct}% dari file ini. Sisanya teks dan gambar vektor, jadi penghematannya kecil.`,
		lossless: (pct: number) =>
			`Gambar mengisi ${pct}% file ini. Tanpa rugi membiarkannya; Seimbang atau Kuat akan memperkecilnya.`,
		reduce: (k: number, dpi: number, pct: number) =>
			`${k} gambar akan diturunkan ke ${dpi} DPI (gambar mengisi ${pct}% file).`,
		alreadyLow: (threshold: number, max: number | null) =>
			`Gambar sudah di ${threshold} DPI atau kurang${max ? ` (tertinggi ${max} DPI)` : ''}. Hanya di-encode ulang jika jelas lebih kecil.`,
		skipped: (list: string) => `Dibiarkan karena tidak aman di-encode ulang: ${list}.`,
		password: 'Hasilnya tetap memakai kata sandi yang sama.'
	},
	notes: {
		kept: 'sudah optimal, tidak ada file baru (file asli tidak berubah)',
		reduced: (k: number) => `${k} gambar diperkecil`,
		reencoded: (k: number) => `${k} gambar di-encode ulang`,
		unchanged: (list: string) => `tidak diubah: ${list}`,
		duplicates: (k: number) => `${k} duplikat digabung`,
		metadata: 'metadata',
		thumbnails: (k: number) => `${k} thumbnail`,
		attachments: (k: number) => `${k} lampiran`,
		scripts: (k: number) => `${k} skrip`,
		removed: (list: string) => `dihapus: ${list}`,
		repacked: 'dikemas ulang tanpa mengubah isi',
		password: 'kata sandi dipertahankan'
	}
};
