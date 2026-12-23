import type { Messages } from '../en.ts';

export const errors: Messages['errors'] = {
	unexpected:
		'Terjadi sesuatu yang tidak terduga. Coba lagi; jika terus terjadi, mulai ulang aplikasi.',
	emptyFile: 'File ini kosong.',
	notAPdf: 'File ini bukan PDF.',
	corrupt: (detail: string) =>
		`PDF ini rusak dan tidak bisa dibaca. Coba buka di program lain lalu simpan salinan baru. (${detail})`,
	noPages: 'PDF ini tidak punya halaman.',
	passwordRequired: 'PDF ini dilindungi kata sandi. Masukkan kata sandinya untuk membuka.',
	wrongPassword: 'Kata sandi salah.',
	unsupportedEncryption: (detail: string) =>
		`PDF ini memakai metode enkripsi yang tidak didukung (${detail}).`,
	line: (line: number, message: string) => `Baris ${line}: ${message}`,
	inFile: (name: string, message: string) => `${name}: ${message}`,
	cancelled: 'Dibatalkan.',
	read: (detail: string) => `Tidak bisa membaca file (${detail}).`,
	write: (detail: string) => `Tidak bisa menulis PDF (${detail}).`,
	internal: (detail: string) => `Kesalahan internal tak terduga: ${detail}`,
	range: {
		empty: 'Masukkan minimal satu halaman atau rentang, misalnya 1-3, 5.',
		pageZero: 'Halaman 0 tidak ada. Halaman dimulai dari 1.',
		outOfBounds: (page: number, total: number) =>
			`Halaman ${page} melewati akhir: PDF ini punya ${total} halaman.`,
		endOffsetTooLarge: (offset: number, total: number) =>
			`"end-${offset}" jatuh sebelum halaman 1: PDF ini punya ${total} halaman.`,
		unknownToken: (token: string) =>
			`"${token}" bukan halaman atau rentang. Pakai angka seperti 1-3, 5, 8-end, odd atau even.`,
		missingBound: (token: string) =>
			`"${token}" belum lengkap. Rentang butuh nomor halaman di minimal satu sisi tanda hubung.`,
		noMatchingPages: (token: string) => `"${token}" tidak memilih halaman apa pun di PDF ini.`
	},
	plan: {
		pageMissing: (page: number) => `Halaman ${page} tidak ada di PDF ini.`,
		pageOutOfRange: (page: number, total: number) =>
			`Halaman ${page} tidak ada: PDF ini punya ${total} halaman.`,
		emptyOutput: 'Setiap hasil butuh minimal satu halaman.',
		emptyGroup: 'Setiap file butuh minimal satu halaman.',
		noOutputs: 'Tidak ada yang dipisah: rencana tidak punya hasil.',
		noPages: 'Tidak ada halaman yang dipilih.',
		maxSizeTooSmall: 'Masukkan ukuran maksimum minimal 10 KB.',
		fileListChanged: 'Daftar file berubah. Coba lagi.',
		namesMismatch: 'Setiap hasil butuh tepat satu nama file.',
		noFiles: 'Tambahkan minimal satu PDF untuk digabung.',
		badRotation: 'Rotasi harus 0, 90, 180 atau 270 derajat.',
		badPageSize: 'Masukkan ukuran halaman antara 1 dan 5080 mm di tiap sisi.',
		negativeMargin: 'Margin tidak boleh negatif.',
		marginTooLarge: 'Margin terlalu besar untuk ukuran halaman ini: tidak ada sisa area untuk isi.',
		everyNTooSmall: 'Masukkan jumlah halaman per file (1 atau lebih).',
		partsTooFew: 'Masukkan jumlah file yang dibuat (1 atau lebih).',
		partsTooMany: (total: number) =>
			`PDF ini punya ${total} halaman, jadi paling banyak bisa dipisah menjadi ${total} file.`,
		cutIsRange: (text: string) =>
			`"${text}" adalah rentang. Tulis halaman tunggal sebagai titik potong, misalnya 3, 7.`,
		listEmpty: 'Tulis satu baris per file, misalnya: Bab 1 | 1-12',
		listLineNoPages: (line: number, name: string) =>
			`Baris ${line} tidak punya halaman. Tambahkan setelah | , misalnya: ${name || 'Nama'} | 1-5`,
		noBookmarks: 'PDF ini tidak punya bookmark. Pilih cara pisah yang lain.',
		noBookmarksAtLevel: (level: number) =>
			`PDF ini tidak punya bookmark di level ${level} atau di atasnya.`,
		badTargetDpi: 'Resolusi target harus antara 36 dan 1200 DPI.',
		badThresholdDpi: 'Ambang "turunkan di atas" minimal sama dengan resolusi target.',
		badQuality: 'Kualitas JPEG harus antara 1 dan 100.'
	},
	io: {
		read: 'Tidak bisa membaca',
		open: 'Tidak bisa membuka',
		createFolder: 'Tidak bisa membuat folder',
		write: 'Tidak bisa menyimpan',
		settings: 'Tidak bisa memakai file pengaturan',
		background: 'Tugas latar belakang gagal',
		revealFolder: 'Tidak bisa membuka folder',
		fullscreen: 'Tidak bisa beralih ke layar penuh',
		print: 'Tidak bisa membuka dialog cetak',
		filePicker: 'Tidak bisa membuka pemilih file',
		folderPicker: 'Tidak bisa membuka pemilih folder',
		unknownSetting: 'Pengaturan ini tidak bisa disimpan.',
		settingTooLarge: 'Pengaturan ini terlalu besar untuk disimpan.',
		revealUnsupported: 'Membuka folder tidak didukung di perangkat ini.',
		uriUnsupported: 'Jenis lokasi file ini hanya berfungsi di Android.',
		notOpen: 'File ini sudah tidak terbuka. Buka lagi.',
		badRange: 'File tidak bisa dibaca di posisi itu. Buka lagi.',
		notFound: 'file tidak ada (dipindah, diganti nama, atau dihapus?)',
		permissionDenied: 'izin ditolak. Pilih folder lain atau periksa izinnya.',
		diskFull: 'disk penuh. Kosongkan sebagian ruang lalu coba lagi.'
	},
	naming: {
		defaultNamesUsed: (n: number) => `${n} file memakai nama bawaan.`,
		unusedLines: (n: number) => `${n} baris tidak dipakai: nama lebih banyak daripada file.`,
		duplicatesRenamed: (n: number) => `${n} nama ganda diberi tambahan nomor.`,
		unknownPlaceholder: (p: string) =>
			`{${p}} bukan placeholder yang dikenal dan dibiarkan sebagai teks.`,
		emptyName: (line: number) =>
			`Baris ${line} tidak punya nama yang bisa dipakai, jadi nama bawaan dipakai.`,
		sanitized: (n: number) => `${n} nama diubah agar menjadi nama file yang sah.`
	},
	warning: {
		backwards: (text: string) =>
			`"${text}" berjalan mundur, jadi halamannya keluar dengan urutan terbalik.`,
		cutIgnored: (page: number) =>
			`Memotong setelah halaman ${page} tidak berpengaruh: itu halaman terakhir.`,
		mergeBackwards: (name: string, text: string) =>
			`${name}: "${text}" berjalan mundur, jadi halamannya keluar dengan urutan terbalik.`,
		fileN: (n: number) => `File ${n}`,
		annotationsDropped:
			'Dengan satu ukuran halaman, tautan, komentar dan isian formulir dihapus: semuanya tidak bisa diskalakan bersama halaman.'
	}
};
