import { App, TFile } from 'obsidian';

export interface ParsedNote {
	file: TFile; // The graded note. AI output is appended here, whatever is active by then.
	itemKey: string; // BBT citation key, used for BBT RPC calls. Empty when the note is not from Zotero.
	zoteroItemKey: string; // Raw Zotero item key, used for zotero:// URLs
	libraryId: string;
	sections: Record<string, string>;
	sectionNames: string[];
	fullBody: string;
	raw: string;
}

export class NoteParser {
	constructor(private app: App) {}

	async parseActiveNote(zoteroKeyField: string, sectionNames: string[]): Promise<ParsedNote> {
		const file = this.app.workspace.getActiveFile();
		if (!file) {
			throw new Error('No active note is open.');
		}
		return this.parseFile(file, zoteroKeyField, sectionNames);
	}

	async parseFile(
		file: TFile,
		zoteroKeyField: string,
		sectionNames: string[],
	): Promise<ParsedNote> {
		const raw = await this.app.vault.read(file);
		const frontmatter: Record<string, unknown> =
			this.app.metadataCache.getFileCache(file)?.frontmatter ?? {};

		// Enhanced Notes dropped the `$` prefix in v1.0.5; accept both spellings.
		const itemKey = scalar(frontmatter[zoteroKeyField]);
		const zoteroItemKey = scalar(frontmatter['itemKey'] ?? frontmatter['$itemKey']);
		const libraryId = scalar(frontmatter['libraryID'] ?? frontmatter['$libraryID']);

		const body = stripFrontmatter(raw);
		const sections = extractSections(body, sectionNames);

		return { file, itemKey, zoteroItemKey, libraryId, sections, sectionNames, fullBody: body, raw };
	}
}

function scalar(value: unknown): string {
	return typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
}

function stripFrontmatter(raw: string): string {
	if (!raw.startsWith('---')) return raw;
	const end = raw.indexOf('\n---', 3);
	if (end === -1) return raw;
	return raw.slice(end + 4).trim();
}

interface Heading {
	line: number;
	level: number;
	text: string;
}

function findHeadings(lines: string[]): Heading[] {
	const headings: Heading[] = [];
	let fence = '';
	lines.forEach((content, line) => {
		const marker = content.match(/^\s*(`{3,}|~{3,})(.*)$/);
		if (marker) {
			if (!fence) {
				fence = marker[1];
			} else if (marker[1].startsWith(fence) && !marker[2].trim()) {
				fence = '';
			}
			return;
		}
		if (fence) return;
		// A space is required after the hashes, so a tag such as #Methodology is not a heading.
		const match = content.match(/^ {0,3}(#{1,6})[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/);
		if (match) headings.push({ line, level: match[1].length, text: match[2].trim() });
	});
	return headings;
}

/** Each section runs to the next heading of the same or a higher level, so sub-headings stay in. */
export function extractSections(body: string, sectionNames: string[]): Record<string, string> {
	const lines = body.split(/\r?\n/);
	const headings = findHeadings(lines);
	const result: Record<string, string> = {};

	for (const section of sectionNames) {
		const start = headings.findIndex((h) => h.text.toLowerCase() === section.toLowerCase());
		if (start === -1) {
			throw new Error(
				`Note is missing required section: ${section}. Please ensure all sections are present before review.`,
			);
		}
		const { line, level } = headings[start];
		const next = headings.slice(start + 1).find((h) => h.level <= level);
		result[section] = lines
			.slice(line + 1, next?.line)
			.join('\n')
			.trim();
	}

	return result;
}
