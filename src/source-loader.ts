import { htmlToMarkdown, requestUrl } from 'obsidian';
import { extractDigitalPDFText } from './pdf-text';
import { withTimeout } from './with-timeout';

/** A source document, from Zotero, a URL, or a file the user picked. */
export interface SourceDocument {
	name: string;
	contentType: string;
	data: Uint8Array;
}

const DOWNLOAD_TIMEOUT_MS = 60_000;
// Below this, a page is almost certainly a login wall, a bot check, or an app shell.
const MIN_SOURCE_CHARS = 500;
// Rough average for English prose. Only used to bound cost, so it need not be exact.
const CHARS_PER_TOKEN = 4;

export function parseSourceUrl(input: string): string {
	let url: URL;
	try {
		url = new URL(input.trim());
	} catch {
		throw new Error('Enter a full URL, starting with https://');
	}
	if (url.protocol !== 'https:' && url.protocol !== 'http:') {
		throw new Error('Only http and https URLs are supported.');
	}
	return url.href;
}

export async function downloadSource(input: string): Promise<SourceDocument> {
	const url = parseSourceUrl(input);
	const response = await withTimeout(
		requestUrl({ url, throw: false }),
		DOWNLOAD_TIMEOUT_MS,
		'The download timed out.',
	);
	if (response.status >= 400) {
		throw new Error(`The site returned HTTP ${response.status}.`);
	}
	const header = Object.entries(response.headers).find(([k]) => k.toLowerCase() === 'content-type');
	return {
		name: new URL(url).pathname,
		contentType: header?.[1] ?? '',
		data: new Uint8Array(response.arrayBuffer),
	};
}

export type SourceKind = 'pdf' | 'html' | 'text';

export function detectKind({ name, contentType, data }: SourceDocument): SourceKind {
	// Content first: servers often mislabel PDFs, and "PDF" links often return an HTML login page.
	if (new TextDecoder('latin1').decode(data.subarray(0, 1024)).includes('%PDF-')) return 'pdf';
	const type = contentType
		.split(';')[0]
		.trim()
		.toLowerCase()
		.replace('application/octet-stream', '');
	if (type === 'text/html' || type === 'application/xhtml+xml') return 'html';
	if (!type.startsWith('text/') && /\.x?html?$/i.test(name)) return 'html';
	if (type.startsWith('text/') || (!type && /\.(txt|md|markdown)$/i.test(name))) return 'text';
	throw new Error('Unsupported source type. Use a PDF, web page, Markdown, or plain-text file.');
}

/** @param ocr Called for PDFs that turn out to be scans. */
export async function extractSourceText(
	source: SourceDocument,
	ocr: (pdf: Uint8Array) => Promise<string>,
): Promise<string> {
	const kind = detectKind(source);
	let text: string;
	if (kind === 'pdf') {
		text = (await extractDigitalPDFText(source.data)) ?? (await ocr(source.data));
	} else {
		const decoded = decodeText(source);
		text = kind === 'html' ? htmlToText(decoded) : decoded.trim();
	}
	if (!text) throw new Error('No text could be read from the source.');
	if (kind === 'html' && text.length < MIN_SOURCE_CHARS) {
		throw new Error(
			'That page has almost no readable text. It may need a login; try downloading the document and choosing the file instead.',
		);
	}
	return text;
}

function decodeText({ contentType, data }: SourceDocument): string {
	const charset = contentType.match(/charset="?([\w-]+)/i)?.[1] ?? 'utf-8';
	try {
		return new TextDecoder(charset).decode(data);
	} catch {
		return new TextDecoder().decode(data);
	}
}

function htmlToText(html: string): string {
	const doc = new DOMParser().parseFromString(html, 'text/html');
	doc
		.querySelectorAll('script, style, noscript, template, svg, img, iframe, nav, footer, form')
		.forEach((el) => el.remove());
	const main = doc.querySelector('article') ?? doc.querySelector('main') ?? doc.body;
	const text = htmlToMarkdown(main.innerHTML).trim();
	// Some pages use <article> for teasers; fall back to the whole page.
	return text.length >= MIN_SOURCE_CHARS ? text : htmlToMarkdown(doc.body.innerHTML).trim();
}

export function limitSourceText(
	text: string,
	maxTokens: number,
): { text: string; keptPercent: number } {
	const maxChars = maxTokens * CHARS_PER_TOKEN;
	if (text.length <= maxChars) return { text, keptPercent: 100 };
	const keptPercent = Math.max(1, Math.floor((maxChars / text.length) * 100));
	return {
		text: `${text.slice(0, maxChars)}\n\n[The paper continues, but only the first ${keptPercent}% is included here. Do not mark the notes down for covering material from the omitted part.]`,
		keptPercent,
	};
}
