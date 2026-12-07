import { requestUrl, type RequestUrlParam } from 'obsidian';
import { isRecord } from './llm-prompts';
import { withTimeout } from './with-timeout';

const BBT_BASE = 'http://127.0.0.1:23119/better-bibtex';
const HEADERS = { 'User-Agent': 'obsidian/note-grader', Accept: 'application/json' };

interface ElectronLike {
	shell?: { openExternal(uri: string): Promise<void> };
}

/** Where "open in Zotero" goes, or null for a note with no Zotero link. */
export function zoteroSelectUri(note: { zoteroItemKey: string; itemKey: string }): string | null {
	if (note.zoteroItemKey) {
		return `zotero://select/library/items/${encodeURIComponent(note.zoteroItemKey)}`;
	}
	// Better BibTeX resolves citation keys, but only in this @-prefixed form.
	if (note.itemKey) return `zotero://select/items/@${encodeURIComponent(note.itemKey)}`;
	return null;
}

export class ZoteroService {
	async open(uri: string): Promise<void> {
		const { require } = window as unknown as { require?: (id: string) => unknown };
		const electron = require?.('electron') as ElectronLike | undefined;
		if (electron?.shell) {
			await electron.shell.openExternal(uri);
		} else {
			window.open(uri, '_blank');
		}
	}

	/** Path of the item's first PDF attachment, as Better BibTeX reports it. */
	async getPDFPath(citekey: string, libraryId: string): Promise<string> {
		await this.checkBBTRunning();

		// item.attachments(citekey, library?) returns [{ open, path, annotations? }].
		const params: Array<string | number> = [citekey];
		if (/^\d+$/.test(libraryId)) params.push(Number(libraryId));

		const response = await this.request({
			url: `${BBT_BASE}/json-rpc`,
			method: 'POST',
			contentType: 'application/json',
			body: JSON.stringify({ jsonrpc: '2.0', method: 'item.attachments', params, id: 1 }),
		});
		if (response.status >= 400) {
			throw new Error(`Better BibTeX returned HTTP ${response.status}.`);
		}

		const data: unknown = JSON.parse(response.text);
		if (!isRecord(data)) throw new Error('Better BibTeX returned an unexpected response.');
		if (data.error) throw new Error(`Better BibTeX returned error: ${JSON.stringify(data.error)}`);

		const attachments: unknown[] = Array.isArray(data.result) ? data.result : [];
		for (const attachment of attachments) {
			const path = isRecord(attachment) ? attachment.path : undefined;
			if (typeof path === 'string' && /\.pdf$/i.test(path)) return path;
		}
		throw new Error(`No PDF attachment found in Zotero for "${citekey}".`);
	}

	private async checkBBTRunning(): Promise<void> {
		let status = 0;
		try {
			status = (await this.request({ url: `${BBT_BASE}/cayw?probe=true` })).status;
		} catch {
			// Reported below.
		}
		if (status !== 200) {
			throw new Error(
				'Better BibTeX does not appear to be running. Open Zotero with Better BibTeX installed to read the PDF from Zotero.',
			);
		}
	}

	// requestUrl, not fetch: Zotero's local server refuses browser-style cross-origin requests.
	private request(params: RequestUrlParam) {
		return withTimeout(
			requestUrl({ ...params, headers: HEADERS, throw: false }),
			10_000,
			'Zotero did not respond.',
		);
	}
}
