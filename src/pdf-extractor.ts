import { execFile } from 'child_process';
import { promises as fs } from 'fs';
import { tmpdir } from 'os';
import { isAbsolute, join, relative } from 'path';
import type { NoteGraderSettings } from './settings';

const OCR_TIMEOUT_MS = 30 * 60 * 1000;

type ExtractorSettings = Pick<
	NoteGraderSettings,
	'pdfScriptPath' | 'useVenv' | 'venvPath' | 'useOcr'
>;

/** Runs the user's pdf_to_markdown.py on scanned PDFs. */
export class PDFExtractor {
	constructor(private settings: ExtractorSettings) {}

	/**
	 * The script writes its Markdown and images beside its input, so it gets a copy in a private
	 * temp folder. That keeps Zotero's storage clean and bounds what is read and deleted here.
	 */
	async extractText(pdf: Uint8Array): Promise<string> {
		if (!this.settings.pdfScriptPath) {
			throw new Error(
				'PDF appears to be scanned (OCR required) but no extraction script is configured. Please set the PDF extraction script path in plugin settings.',
			);
		}

		// realpath: macOS's temp folder is a symlink, and the script prints the resolved path.
		const dir = await fs.realpath(await fs.mkdtemp(join(tmpdir(), 'note-grader-')));
		try {
			const pdfPath = join(dir, 'source.pdf');
			await fs.writeFile(pdfPath, pdf);
			const outputPath = this.parseOutputPath(await this.runScript(pdfPath));
			const markdown = await fs.readFile(await resolveInside(dir, outputPath), 'utf8');
			return markdown.replace(/!\[.*?\]\(.*?\)/g, '').trim();
		} finally {
			await fs.rm(dir, { recursive: true, force: true });
		}
	}

	private runScript(pdfPath: string): Promise<string> {
		const { useVenv, venvPath, pdfScriptPath, useOcr } = this.settings;
		const python = useVenv ? join(venvPath, 'bin', 'python3') : 'python3';
		const args = [pdfScriptPath, pdfPath];
		if (!useOcr) args.push('--no-ocr');

		return new Promise((resolve, reject) => {
			// execFile starts no shell, so paths are never interpreted as commands.
			execFile(
				python,
				args,
				{ maxBuffer: 50 * 1024 * 1024, timeout: OCR_TIMEOUT_MS },
				(err, stdout, stderr) => {
					if (err) {
						reject(
							new Error(`PDF extraction failed: ${err.message}${stderr ? `\n${stderr}` : ''}`),
						);
						return;
					}
					resolve(stdout);
				},
			);
		});
	}

	private parseOutputPath(stdout: string): string {
		const match = stdout.match(/Markdown saved\s*[→>]\s*(.+)/);
		if (!match) {
			throw new Error(
				"Could not find output path in pdf_to_markdown.py stdout. Expected: 'Markdown saved → <path>'",
			);
		}
		return match[1].trim();
	}
}

async function resolveInside(dir: string, path: string): Promise<string> {
	const resolved = await fs.realpath(path);
	const rel = relative(dir, resolved);
	if (!rel || rel.startsWith('..') || isAbsolute(rel)) {
		throw new Error(`PDF extraction script wrote outside its working folder: ${path}`);
	}
	return resolved;
}
