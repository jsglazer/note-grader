import { App, Modal, Notice } from 'obsidian';
import type { GradeResult, LLMService } from './llm-service';
import type { ParsedNote } from './note-parser';
import type { NoteAppender } from './note-appender';
import { withSourceFallback } from './base-llm-service';
import { renderSubscores } from './score-view';

export class GradeModal extends Modal {
	private actionButtons: HTMLButtonElement[] = [];

	/** @param openInZotero Omitted when the note has no Zotero item. */
	constructor(
		app: App,
		private result: GradeResult,
		private note: ParsedNote,
		private sourceText: string | undefined,
		private llmService: LLMService,
		private noteAppender: NoteAppender,
		private openInZotero?: () => void,
	) {
		super(app);
	}

	onOpen(): void {
		const { contentEl } = this;
		contentEl.empty();
		contentEl.addClass('note-grader-modal');

		contentEl.createDiv({ cls: 'note-grader-score pass' }).createSpan({
			text: `${this.result.grade}/100`,
			cls: 'note-grader-score-number',
		});
		renderSubscores(contentEl, this.result.scores);
		contentEl.createEl('p', { text: this.result.feedback, cls: 'note-grader-feedback' });

		const btnRow = contentEl.createDiv({ cls: 'note-grader-btn-row' });
		btnRow.createEl('button', { text: 'Stop' }).addEventListener('click', () => this.close());

		const { openInZotero } = this;
		if (openInZotero) {
			btnRow
				.createEl('button', { text: 'Retry — open in Zotero' })
				.addEventListener('click', () => {
					this.close();
					openInZotero();
				});
		}

		this.addAction(btnRow, 'AI Notes', () => this.appendNotes());
		this.addAction(btnRow, 'AI Review', () => this.appendReview());
	}

	private addAction(btnRow: HTMLElement, name: string, action: () => Promise<void>): void {
		const button = btnRow.createEl('button', { text: name, cls: 'mod-cta' });
		this.actionButtons.push(button);
		button.addEventListener('click', () => void this.runAction(button, name, action));
	}

	/** Both action buttons stay disabled while either request runs. */
	private async runAction(
		button: HTMLButtonElement,
		name: string,
		action: () => Promise<void>,
	): Promise<void> {
		for (const b of this.actionButtons) b.disabled = true;
		button.textContent = 'Writing…';
		try {
			await action();
			new Notice(`${name} appended to ${this.note.file.basename}.`);
			this.close();
		} catch (e) {
			new Notice(`Note Grader: ${(e as Error).message}`, 10000);
			for (const b of this.actionButtons) b.disabled = false;
			button.textContent = name;
		}
	}

	private async appendNotes(): Promise<void> {
		const analysis = await this.request((source) =>
			this.llmService.generateNotes(this.note, source),
		);
		await this.noteAppender.appendNotes(
			this.note.file,
			analysis,
			this.result.grade,
			this.note.sectionNames,
		);
	}

	private async appendReview(): Promise<void> {
		const corrections = await this.request((source) =>
			this.llmService.generateCorrections(this.note, source),
		);
		await this.noteAppender.appendCorrections(this.note.file, corrections, this.note.sectionNames);
	}

	private async request<T>(call: (sourceText?: string) => Promise<T>): Promise<T> {
		const { result, sourceText } = await withSourceFallback(this.sourceText, call, () => {
			new Notice(
				'Note Grader: The source is too long for this model — using your notes only.',
				8000,
			);
		});
		this.sourceText = sourceText;
		return result;
	}

	onClose(): void {
		this.contentEl.empty();
	}
}
