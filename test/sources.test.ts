import { afterEach, describe, it, expect, vi } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { dirname, join } from 'path';
import * as obsidian from 'obsidian';
import { ZoteroService, zoteroSelectUri } from '../src/zotero-service';
import { PDFExtractor } from '../src/pdf-extractor';
import {
	detectKind,
	extractSourceText,
	limitSourceText,
	parseSourceUrl,
} from '../src/source-loader';

const mocks = vi.hoisted(() => ({ requestUrl: vi.fn(), loadPdfJs: vi.fn() }));
vi.mock('obsidian', async (original) => ({ ...(await original<typeof obsidian>()), ...mocks }));

afterEach(() => vi.resetAllMocks());

describe('zoteroSelectUri', () => {
	it('prefers the item key, then a Better BibTeX @citekey link', () => {
		expect(zoteroSelectUri({ zoteroItemKey: 'K1', itemKey: 'smith2020' })).toBe(
			'zotero://select/library/items/K1',
		);
		expect(zoteroSelectUri({ zoteroItemKey: '', itemKey: 'smith2020' })).toBe(
			'zotero://select/items/@smith2020',
		);
		expect(zoteroSelectUri({ zoteroItemKey: '', itemKey: '' })).toBeNull();
	});
});

describe('ZoteroService.getPDFPath', () => {
	const reply = (result: unknown) =>
		mocks.requestUrl
			.mockResolvedValueOnce({ status: 200, text: 'ready' })
			.mockResolvedValueOnce({ status: 200, text: JSON.stringify({ result }) });

	it('sends the citekey as a string and picks the PDF by path', async () => {
		reply([{ open: 'x', path: false }, { path: '/s/page.html' }, { path: '/s/Paper.PDF' }]);
		expect(await new ZoteroService().getPDFPath('smith2020', '1')).toBe('/s/Paper.PDF');
		expect(JSON.parse(mocks.requestUrl.mock.calls[1][0].body).params).toEqual(['smith2020', 1]);
	});

	it('fails when there is no PDF or Zotero is closed', async () => {
		reply([]);
		await expect(new ZoteroService().getPDFPath('k', '')).rejects.toThrow('No PDF attachment');
		mocks.requestUrl.mockRejectedValueOnce(new Error('ECONNREFUSED'));
		await expect(new ZoteroService().getPDFPath('k', '')).rejects.toThrow('running');
	});
});

describe('source documents', () => {
	const bytes = (s: string) => new TextEncoder().encode(s);
	const noOcr = () => Promise.reject(new Error('unexpected OCR'));

	it('accepts only web URLs', () => {
		expect(parseSourceUrl(' https://a.b/c ')).toBe('https://a.b/c');
		expect(() => parseSourceUrl('file:///etc/passwd')).toThrow('Only http');
		expect(() => parseSourceUrl('a.b/c')).toThrow('full URL');
	});

	it.each([
		['x', 'text/html', '%PDF-1.7', 'pdf'],
		['paper.pdf', 'text/html; charset=utf-8', '<html>login', 'html'],
		['n.md', 'application/octet-stream', 'hi', 'text'],
		['page.htm', '', '<p>', 'html'],
	])('detects %s (%s)', (name, contentType, data, kind) => {
		expect(detectKind({ name, contentType, data: bytes(data) })).toBe(kind);
	});

	it('rejects unsupported and empty files', async () => {
		const doc = { name: 'a.docx', contentType: 'application/zip', data: bytes('PK') };
		expect(() => detectKind(doc)).toThrow('Unsupported');
		await expect(
			extractSourceText({ name: 'a.txt', contentType: '', data: bytes(' ') }, noOcr),
		).rejects.toThrow('No text');
	});

	it('reads digital PDFs directly and sends scans to OCR', async () => {
		const destroy = vi.fn();
		const withPages = (text: string) =>
			mocks.loadPdfJs.mockResolvedValueOnce({
				getDocument: () => ({
					destroy,
					promise: Promise.resolve({
						numPages: 7,
						getPage: async () => ({ getTextContent: async () => ({ items: [{ str: text }] }) }),
					}),
				}),
			});
		const pdf = { name: 'a.pdf', contentType: '', data: bytes('%PDF-') };
		withPages('x'.repeat(150));
		expect((await extractSourceText(pdf, noOcr)).match(/x{150}/g)).toHaveLength(7);
		withPages('p. 1');
		expect(await extractSourceText(pdf, async () => 'ocr text')).toBe('ocr text');
		expect(destroy).toHaveBeenCalledTimes(2);
	});

	it('cuts long sources and tells the model', () => {
		expect(limitSourceText('abc', 1)).toEqual({ text: 'abc', keptPercent: 100 });
		const { text, keptPercent } = limitSourceText('a'.repeat(800), 100);
		expect(keptPercent).toBe(50);
		expect(text).toMatch(/^a{400}\n\n\[The paper continues/);
	});
});

describe('PDFExtractor', () => {
	const dirs: string[] = [];
	afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));

	function extractor(script: string, name = 'script.py') {
		const dir = mkdtempSync(join(tmpdir(), 'ng-test-'));
		dirs.push(dir);
		const pdfScriptPath = join(dir, name);
		writeFileSync(pdfScriptPath, script);
		const settings = { pdfScriptPath, useVenv: false, venvPath: '', useOcr: false };
		return { dir, run: () => new PDFExtractor(settings).extractText(new Uint8Array([1])) };
	}

	it('never passes paths through a shell, and cleans up', async () => {
		const { dir, run } = extractor(
			`import sys, pathlib
p = pathlib.Path(sys.argv[1])
pathlib.Path(__file__).with_name("seen").write_text(str(p))
out = p.with_suffix(".md")
out.write_text("text ![i](x.jpg)" + sys.argv[2])
sys.stdout.buffer.write(f"Markdown saved \\u2192 {out}\\n".encode())`,
			'a$(touch pwned)`touch pwned`".py',
		);
		expect(await run()).toBe('text --no-ocr');
		expect(existsSync('pwned')).toBe(false);
		expect(existsSync(dirname(readFileSync(join(dir, 'seen'), 'utf8')))).toBe(false);
	});

	it('refuses, and does not delete, output outside its working folder', async () => {
		const { dir, run } = extractor(
			`import pathlib
print("Markdown saved >", pathlib.Path(__file__).with_name("victim.md"))`,
		);
		writeFileSync(join(dir, 'victim.md'), 'keep');
		await expect(run()).rejects.toThrow('outside its working folder');
		expect(readFileSync(join(dir, 'victim.md'), 'utf8')).toBe('keep');
	});
});
