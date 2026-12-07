import { describe, it, expect } from 'vitest';
import type { App, TFile } from 'obsidian';
import { NoteParser, extractSections } from '../src/note-parser';

describe('extractSections', () => {
	it('keeps sub-headings and stops at the same or a higher level', () => {
		const body = '## Methodology\nintro\n### Data\npanel\n## Critiques\nweak\n# Claude Notes\nai';
		expect(extractSections(body, ['Methodology', 'Critiques'])).toEqual({
			Methodology: 'intro\n### Data\npanel',
			Critiques: 'weak',
		});
	});

	it('returns an empty section as empty, not as the next section', () => {
		expect(extractSections('## A\n\n\n## B\ntext', ['A', 'B'])).toEqual({ A: '', B: 'text' });
	});

	it('accepts the Enhanced Notes starter template, which ends on a bare heading', () => {
		const names = ['Persistent Notes', 'Core Claims', 'General Notes', 'References'];
		const body = `# key\n\n## Summary\n- x\n\n${names.map((n) => `## ${n}`).join('\n\n\n')}`;
		expect(Object.values(extractSections(body, names))).toEqual(['', '', '', '']);
	});

	it('ignores tags and headings inside code blocks', () => {
		const body = '#Methods\n```\n## Methods\nno\n```\n## methods ##\r\nyes';
		expect(extractSections(body, ['Methods'])).toEqual({ Methods: 'yes' });
	});

	it('names a missing section', () => {
		expect(() => extractSections('## A', ['B (x)'])).toThrow('missing required section: B (x)');
	});
});

describe('NoteParser', () => {
	const file = { path: 'A.md' } as TFile;
	const parse = (frontmatter: Record<string, unknown>) =>
		new NoteParser({
			workspace: { getActiveFile: () => file },
			vault: { read: async () => '---\nx: 1\n---\n## A\ntext' },
			metadataCache: { getFileCache: () => ({ frontmatter }) },
		} as unknown as App).parseActiveNote('CitationKey', ['A']);

	it('returns the parsed file and current Enhanced Notes front matter', async () => {
		const note = await parse({ itemKey: 'K1', CitationKey: 'smith2020', libraryID: 1 });
		expect(note.file).toBe(file);
		expect(note).toMatchObject({ itemKey: 'smith2020', zoteroItemKey: 'K1', libraryId: '1' });
	});

	it('still reads the legacy $-prefixed front matter', async () => {
		const note = await parse({ $itemKey: 'K1', CitationKey: 'smith2020', $libraryID: 2 });
		expect(note).toMatchObject({ zoteroItemKey: 'K1', libraryId: '2' });
	});

	it('accepts a note that is not synced with Zotero', async () => {
		expect(await parse({})).toMatchObject({
			itemKey: '',
			zoteroItemKey: '',
			sections: { A: 'text' },
		});
	});
});
