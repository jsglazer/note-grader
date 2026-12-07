import { loadPdfJs } from 'obsidian';

// Minimum average characters per page to consider a PDF born-digital (not needing OCR).
const MIN_CHARS_PER_PAGE = 100;
const PROBE_PAGES = 5;

interface PDFDocument {
	numPages: number;
	getPage(n: number): Promise<{
		getTextContent(): Promise<{ items: Array<{ str?: string; hasEOL?: boolean }> }>;
	}>;
}

interface PDFJs {
	getDocument(params: { data: Uint8Array; isEvalSupported: boolean }): {
		promise: Promise<PDFDocument>;
		destroy(): Promise<void>;
	};
}

/** Text of a born-digital PDF, or null when its first pages have too little text (a scan). */
export async function extractDigitalPDFText(pdf: Uint8Array): Promise<string | null> {
	// Obsidian's own PDF.js. A bundled copy cannot find its worker file inside a plugin.
	const pdfjs = (await loadPdfJs()) as PDFJs;
	// PDF.js takes ownership of the buffer, so hand it a copy; OCR may still need the original.
	const task = pdfjs.getDocument({ data: pdf.slice(), isEvalSupported: false });
	try {
		const doc = await task.promise;
		const pages: string[] = [];
		let probedChars = 0;
		for (let n = 1; n <= doc.numPages; n++) {
			const { items } = await (await doc.getPage(n)).getTextContent();
			const text = items.map((i) => (i.str ?? '') + (i.hasEOL ? '\n' : '')).join('');
			pages.push(text);
			if (n <= PROBE_PAGES) probedChars += text.replace(/\s+/g, '').length;
			if (n === Math.min(PROBE_PAGES, doc.numPages) && probedChars / n < MIN_CHARS_PER_PAGE) {
				return null;
			}
		}
		return pages.join('\n\n').trim();
	} finally {
		await task.destroy();
	}
}
