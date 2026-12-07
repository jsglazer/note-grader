import type { TFile } from 'obsidian';
import type { ParsedNote } from '../src/note-parser';

export function makeNote(overrides: Partial<ParsedNote> = {}): ParsedNote {
	return {
		file: { path: 'A.md', basename: 'A' } as TFile,
		itemKey: 'smith2020',
		zoteroItemKey: 'ABCD1234',
		libraryId: '1',
		sections: { 'Core Claims': 'claim' },
		sectionNames: ['Core Claims'],
		fullBody: '',
		raw: '',
		...overrides,
	};
}
