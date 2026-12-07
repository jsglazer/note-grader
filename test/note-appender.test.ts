import { describe, it, expect, vi } from 'vitest';
import type { App, TFile } from 'obsidian';
import { NoteAppender, buildCorrectionsSection, buildNotesSection } from '../src/note-appender';

const analysis = { summary: 'Sum {{grade}}', sections: { 'Core Claims': 'CC', Methods: 'M' } };
const names = ['Core Claims', 'Methods'];

describe('buildNotesSection', () => {
	it('lists every section under the provider heading when the template is blank', () => {
		expect(buildNotesSection('Gemini', ' ', analysis, 80, names)).toBe(
			'\n\n# Gemini Notes\n**Grade:** 80/100\n\n### Summary\nSum {{grade}}\n\n### Core Claims\nCC\n\n### Methods\nM',
		);
	});

	it('uses the template, and blanks unknown placeholders', () => {
		const template = '**{{summary}}** {{ Core Claims }}/{{core_claims}} {{nope}}({{grade}})';
		expect(buildNotesSection('Claude', template, analysis, 80, names)).toContain(
			'\n\n**Sum {{grade}}** CC/CC (80)',
		);
	});
});

describe('buildCorrectionsSection', () => {
	it('formats missed points, errors, and clean sections', () => {
		const corrections = {
			sections: { 'Core Claims': { additions: ['a\n# b'], corrections: ['`$= x`'] } },
		};
		expect(buildCorrectionsSection('Local LLM', corrections, names)).toBe(
			"\n\n# Local LLM Review\n\n### Core Claims\n- **Missed:** a # b\n- **Error:** '$= x'\n\n### Methods\n- *(none)*\n",
		);
	});
});

describe('NoteAppender', () => {
	it('appends atomically to the file it is given', async () => {
		const file = { path: 'A.md' } as TFile;
		const process = vi.fn(async (_file: TFile, fn: (s: string) => string) => fn('LATEST'));
		const app = { vault: { process } } as unknown as App;
		await new NoteAppender(app, 'Claude', '').appendNotes(file, analysis, 80, names);
		expect(process.mock.calls[0][0]).toBe(file);
		expect(await process.mock.results[0].value).toMatch(/^LATEST\n\n# Claude Notes/);
	});
});
