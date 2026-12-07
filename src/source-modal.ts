import { App, Modal, Setting } from 'obsidian';
import { downloadSource, parseSourceUrl, type SourceDocument } from './source-loader';

export type SourceChoice =
	| { type: 'source'; load: () => Promise<SourceDocument> }
	| { type: 'none' } // Grade from the notes alone
	| { type: 'cancel' };

/** Asks for a source document when Zotero cannot supply one. */
export class SourceModal extends Modal {
	private choice: SourceChoice = { type: 'cancel' };
	private resolve: (choice: SourceChoice) => void = () => {};

	constructor(
		app: App,
		private reason: string,
	) {
		super(app);
	}

	/** Resolves when the modal closes, however it is closed. */
	ask(): Promise<SourceChoice> {
		return new Promise((resolve) => {
			this.resolve = resolve;
			this.open();
		});
	}

	onOpen(): void {
		const { contentEl } = this;
		this.titleEl.setText('Add a source for this note');
		contentEl.createEl('p', { text: this.reason, cls: 'note-grader-source-reason' });

		let url = '';
		const errorEl = createDiv({ cls: 'note-grader-source-error' });
		const submitUrl = (): void => {
			try {
				parseSourceUrl(url);
			} catch (e) {
				errorEl.setText((e as Error).message);
				return;
			}
			this.finish({ type: 'source', load: () => downloadSource(url) });
		};

		new Setting(contentEl)
			.setName('From a URL')
			.setDesc('A PDF or web page that opens without a login.')
			.addText((text) => {
				text.setPlaceholder('https://').onChange((value) => {
					url = value;
				});
				text.inputEl.addEventListener('keydown', (event) => {
					if (event.key === 'Enter' && !event.isComposing) submitUrl();
				});
			})
			.addButton((button) => button.setButtonText('Use URL').setCta().onClick(submitUrl));
		contentEl.append(errorEl);

		const fileInput = contentEl.createEl('input', {
			type: 'file',
			cls: 'note-grader-file-input',
			attr: { accept: '.pdf,.html,.htm,.md,.markdown,.txt' },
		});
		fileInput.addEventListener('change', () => {
			const file = fileInput.files?.[0];
			if (!file) return;
			this.finish({
				type: 'source',
				load: async () => ({
					name: file.name,
					contentType: file.type,
					data: new Uint8Array(await file.arrayBuffer()),
				}),
			});
		});
		new Setting(contentEl)
			.setName('From a file')
			.setDesc('PDF, HTML, Markdown, or plain text.')
			.addButton((button) => button.setButtonText('Choose file…').onClick(() => fileInput.click()));

		new Setting(contentEl)
			.addButton((button) =>
				button.setButtonText('Grade without a source').onClick(() => this.finish({ type: 'none' })),
			)
			.addButton((button) => button.setButtonText('Cancel').onClick(() => this.close()));
	}

	private finish(choice: SourceChoice): void {
		this.choice = choice;
		this.close();
	}

	onClose(): void {
		this.contentEl.empty();
		this.resolve(this.choice);
	}
}
