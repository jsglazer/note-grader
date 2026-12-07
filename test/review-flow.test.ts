import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import type { App, PluginManifest, TFile } from 'obsidian';
import NoteGraderPlugin from '../src/main';
import { GradeModal } from '../src/grade-modal';
import type { NoteAppender } from '../src/note-appender';
import type { GradeResult, LLMService } from '../src/llm-service';
import { SourceModal, type SourceChoice } from '../src/source-modal';
import { ZoteroService } from '../src/zotero-service';
import { DEFAULT_SETTINGS, type NoteGraderSettings } from '../src/settings';
import { makeNote } from './helpers';

const notices = vi.hoisted(() => [] as Array<{ message: string; hidden: boolean }>);
const gradeNote = vi.hoisted(() => vi.fn());

vi.mock('obsidian', async (original) => ({
	...(await original<object>()),
	Notice: class {
		private entry: { message: string; hidden: boolean };
		constructor(message: string) {
			this.entry = { message, hidden: false };
			notices.push(this.entry);
		}
		hide() {
			this.entry.hidden = true;
		}
	},
}));
vi.mock('../src/llm-service', async (original) => ({
	...(await original<object>()),
	createLLMService: () => ({ label: 'Claude', gradeNote }),
}));

const textSource = (text: string): SourceChoice => ({
	type: 'source',
	load: async () => ({ name: 'a.txt', contentType: '', data: new TextEncoder().encode(text) }),
});

function setup(frontmatter: Record<string, unknown>, settings: Partial<NoteGraderSettings> = {}) {
	const plugin = new NoteGraderPlugin({} as App, {} as PluginManifest);
	plugin.app = {
		workspace: { getActiveFile: () => ({ path: 'A.md' }) as TFile },
		vault: { read: async () => '## A\ntext' },
		metadataCache: { getFileCache: () => ({ frontmatter }) },
	} as unknown as App;
	plugin.settings = { ...DEFAULT_SETTINGS, anthropicApiKey: 'k', noteSections: 'A', ...settings };
	return () => (plugin as unknown as { runReview(): Promise<void> }).runReview();
}

beforeEach(() => {
	notices.length = 0;
	// Ends the review once grading is reached; these tests stop there.
	gradeNote.mockReset().mockRejectedValue(new Error('stop'));
});
afterEach(() => vi.restoreAllMocks());

describe('review flow', () => {
	it('ignores a second trigger while a review is running, then allows another', async () => {
		const run = setup({ CitationKey: 'k' });
		await Promise.all([run(), run()]);
		expect(gradeNote).toHaveBeenCalledTimes(1);
		await run();
		expect(gradeNote).toHaveBeenCalledTimes(2);
	});

	it('does not ask for a source for a Zotero note in note-only mode', async () => {
		const ask = vi.spyOn(SourceModal.prototype, 'ask');
		await setup({ CitationKey: 'k' })();
		expect(ask).not.toHaveBeenCalled();
		expect(gradeNote.mock.calls[0][1]).toBeUndefined();
	});

	it('asks for a source when the note is not linked to Zotero, again after a bad one', async () => {
		const ask = vi
			.spyOn(SourceModal.prototype, 'ask')
			.mockResolvedValueOnce(textSource(''))
			.mockResolvedValueOnce(textSource('paper'));
		await setup({})();
		expect(ask).toHaveBeenCalledTimes(2);
		expect(gradeNote.mock.calls[0][1]).toBe('paper');
	});

	it('asks when Zotero fails, and shows progress while grading afterwards', async () => {
		vi.spyOn(ZoteroService.prototype, 'getPDFPath').mockRejectedValue(new Error('No PDF'));
		vi.spyOn(SourceModal.prototype, 'ask').mockResolvedValue({ type: 'none' });
		let progressVisible = false;
		gradeNote.mockImplementation(async () => {
			progressVisible = notices.some((n) => n.message.includes('Asking Claude') && !n.hidden);
			throw new Error('stop');
		});
		await setup({ CitationKey: 'k' }, { gradingMode: 'pdf-assisted' })();
		expect(progressVisible).toBe(true);
	});

	it('stops quietly when the prompt is cancelled', async () => {
		vi.spyOn(SourceModal.prototype, 'ask').mockResolvedValue({ type: 'cancel' });
		await setup({})();
		expect(gradeNote).not.toHaveBeenCalled();
		expect(notices.every((n) => n.hidden)).toBe(true);
	});
});

describe('GradeModal', () => {
	it('disables both buttons during a request and writes to the graded note', async () => {
		const note = makeNote();
		const buttons = [{ disabled: false }, { disabled: false }] as HTMLButtonElement[];
		const states: boolean[] = [];
		const llm = {
			generateNotes: async () => {
				states.push(...buttons.map((b) => b.disabled));
				return { summary: 's', sections: {} };
			},
		} as unknown as LLMService;
		const appendNotes = vi.fn();
		const modal = new GradeModal(
			// No workspace: looking up the active file here would throw.
			{} as App,
			{ grade: 80 } as GradeResult,
			note,
			undefined,
			llm,
			{ appendNotes } as unknown as NoteAppender,
		);
		const internals = modal as unknown as {
			actionButtons: HTMLButtonElement[];
			close(): void;
			appendNotes(): Promise<void>;
			runAction(b: HTMLButtonElement, name: string, action: () => Promise<void>): Promise<void>;
		};
		internals.close = () => {};
		internals.actionButtons = buttons;
		await internals.runAction(buttons[0], 'AI Notes', () => internals.appendNotes());
		expect(states).toEqual([true, true]);
		expect(appendNotes.mock.calls[0][0]).toBe(note.file);
	});
});
