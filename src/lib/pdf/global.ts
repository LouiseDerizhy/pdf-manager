// pdfjs-dist's viewer component (web/pdf_viewer.mjs) reads the core library from
// `globalThis.pdfjsLib` when it is evaluated. Import this module before it.
import * as pdfjs from 'pdfjs-dist';

(globalThis as unknown as { pdfjsLib: typeof pdfjs }).pdfjsLib = pdfjs;
