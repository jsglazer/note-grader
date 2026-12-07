import { App, Modal } from 'obsidian';
import type { GradeResult } from './llm-service';
import { renderSubscores } from './score-view';

export class FailModal extends Modal {
	/** @param openInZotero Omitted when the note has no Zotero item. */
	constructor(
		app: App,
		private result: GradeResult,
		private openInZotero?: () => void,
	) {
		super(app);
	}

	onOpen(): void {
		const { contentEl } = this;
		contentEl.empty();
		contentEl.addClass('note-grader-modal');

		contentEl.createDiv({ cls: 'note-grader-score fail' }).createSpan({
			text: `Score: ${this.result.grade}/100`,
			cls: 'note-grader-score-number',
		});
		contentEl.createEl('h2', { text: 'Do better!', cls: 'note-grader-fail-heading' });
		contentEl.createEl('p', { text: this.result.feedback, cls: 'note-grader-feedback' });
		renderSubscores(contentEl, this.result.scores);

		const okBtn = contentEl.createDiv({ cls: 'note-grader-btn-row' }).createEl('button', {
			text: this.openInZotero ? 'OK — open in Zotero' : 'OK',
			cls: 'mod-cta',
		});
		okBtn.addEventListener('click', () => {
			this.close();
			this.openInZotero?.();
		});
	}

	onClose(): void {
		this.contentEl.empty();
	}
}
