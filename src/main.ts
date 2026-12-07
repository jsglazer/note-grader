import { Notice, Plugin } from 'obsidian';
import { readFile } from 'fs/promises';
import {
	DEFAULT_SETTINGS,
	NoteGraderSettingTab,
	migrateSettings,
	parseSections,
	type NoteGraderSettings,
} from './settings';
import { NoteParser, type ParsedNote } from './note-parser';
import { createLLMService, validateProviderConfig } from './llm-service';
import { withSourceFallback } from './base-llm-service';
import { ZoteroService, zoteroSelectUri } from './zotero-service';
import { PDFExtractor } from './pdf-extractor';
import { extractSourceText, limitSourceText, type SourceDocument } from './source-loader';
import { SourceModal } from './source-modal';
import { GradeModal } from './grade-modal';
import { FailModal } from './fail-modal';
import { NoteAppender } from './note-appender';

/** The user closed the source prompt. */
class ReviewCancelled extends Error {}

export default class NoteGraderPlugin extends Plugin {
	settings: NoteGraderSettings = DEFAULT_SETTINGS;
	private zotero = new ZoteroService();
	private reviewing = false;
	private progressNotice: Notice | null = null;

	async onload(): Promise<void> {
		await this.loadSettings();

		this.addRibbonIcon('book-open-check', 'Review note', () => void this.runReview());

		this.addCommand({
			id: 'review-note',
			name: 'Review note',
			callback: () => void this.runReview(),
		});

		this.addSettingTab(new NoteGraderSettingTab(this.app, this));
	}

	onunload(): void {
		this.hideProgress();
	}

	async loadSettings(): Promise<void> {
		const saved = (await this.loadData()) as Partial<NoteGraderSettings> | null;
		this.settings = { ...DEFAULT_SETTINGS, ...saved };
		if (migrateSettings(this.settings)) await this.saveSettings();
	}

	async saveSettings(): Promise<void> {
		await this.saveData(this.settings);
	}

	private async runReview(): Promise<void> {
		if (this.reviewing) {
			new Notice('Note Grader: A review is already running.');
			return;
		}
		const configError = validateProviderConfig(this.settings);
		if (configError) {
			new Notice(`Note Grader: ${configError}`, 8000);
			return;
		}

		this.reviewing = true;
		try {
			await this.review();
		} catch (e) {
			if (!(e instanceof ReviewCancelled)) {
				new Notice(`Note Grader: ${(e as Error).message}`, 10000);
			}
		} finally {
			this.hideProgress();
			this.reviewing = false;
		}
	}

	private async review(): Promise<void> {
		// Snapshot, so a settings change mid-review cannot mix providers or section lists.
		const settings = { ...this.settings };
		const note = await new NoteParser(this.app).parseActiveNote(
			settings.zoteroKeyField,
			parseSections(settings),
		);
		const availableSource = await this.getSourceText(note, settings);

		const llmSvc = createLLMService(settings);
		this.showProgress(`Asking ${llmSvc.label} to grade your notes…`);
		const { result, sourceText } = await withSourceFallback(
			availableSource,
			(source) => llmSvc.gradeNote(note, source),
			() => {
				new Notice(
					'Note Grader: The source is too long for this model — grading your notes only. Lower "Maximum source length" in settings to include part of it.',
					10000,
				);
			},
		);
		this.hideProgress();

		const uri = zoteroSelectUri(note);
		const openInZotero = uri ? () => void this.zotero.open(uri) : undefined;

		if (result.grade >= settings.gradeThreshold) {
			const appender = new NoteAppender(this.app, llmSvc.label, settings.claudeNoteFormat);
			new GradeModal(this.app, result, note, sourceText, llmSvc, appender, openInZotero).open();
		} else {
			new FailModal(this.app, result, openInZotero).open();
		}
	}

	/**
	 * Source text to grade against, or undefined to grade from the notes alone. Zotero is tried
	 * first in PDF-assisted mode. The user is asked for a source when Zotero has no usable file,
	 * and, in either mode, when the note has no citation key.
	 */
	private async getSourceText(
		note: ParsedNote,
		settings: NoteGraderSettings,
	): Promise<string | undefined> {
		let reason: string;
		if (!note.itemKey) {
			reason = `This note has no "${settings.zoteroKeyField}" property, so it is not linked to a Zotero item.`;
		} else if (settings.gradingMode === 'note-only') {
			return undefined;
		} else {
			let zoteroSource: SourceDocument | undefined;
			try {
				this.showProgress('Getting the PDF from Zotero…');
				zoteroSource = await this.readZoteroPDF(note);
				reason = '';
			} catch (e) {
				reason = `Zotero could not supply the PDF. ${(e as Error).message}`;
			}
			if (zoteroSource) {
				try {
					return await this.readSource(zoteroSource, settings);
				} catch (e) {
					reason = `The PDF from Zotero could not be read. ${(e as Error).message}`;
				}
			}
		}

		// Ask again after a failure, so a bad link does not end the review.
		for (;;) {
			this.hideProgress();
			const choice = await new SourceModal(this.app, reason).ask();
			if (choice.type === 'cancel') throw new ReviewCancelled();
			if (choice.type === 'none') return undefined;
			try {
				this.showProgress('Loading the source…');
				return await this.readSource(await choice.load(), settings);
			} catch (e) {
				reason = `That source could not be used. ${(e as Error).message}`;
			}
		}
	}

	private async readZoteroPDF(note: ParsedNote): Promise<SourceDocument> {
		const path = await this.zotero.getPDFPath(note.itemKey, note.libraryId);
		return {
			name: path,
			contentType: 'application/pdf',
			data: new Uint8Array(await readFile(path)),
		};
	}

	private async readSource(source: SourceDocument, settings: NoteGraderSettings): Promise<string> {
		this.showProgress('Reading the source…');
		const fullText = await extractSourceText(source, (pdf) => {
			this.showProgress('PDF is scanned — running OCR extraction…');
			return new PDFExtractor(settings).extractText(pdf);
		});
		const { text, keptPercent } = limitSourceText(fullText, settings.maxSourceTokens);
		if (keptPercent < 100) {
			new Notice(
				`Note Grader: The source is long, so only the first ${keptPercent}% is used. Change "Maximum source length" in settings to include more.`,
				10000,
			);
		}
		return text;
	}

	private showProgress(message: string): void {
		// A notice the user dismissed cannot be shown again, so each step gets a fresh one.
		this.hideProgress();
		this.progressNotice = new Notice(`Note Grader: ${message}`, 0);
	}

	private hideProgress(): void {
		this.progressNotice?.hide();
		this.progressNotice = null;
	}
}
