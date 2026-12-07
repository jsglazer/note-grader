import { App, PluginSettingTab, Setting } from 'obsidian';
import { access } from 'fs/promises';
import { join } from 'path';
import type NoteGraderPlugin from './main';

export type GradingMode = 'note-only' | 'pdf-assisted';
export type LLMProvider = 'anthropic' | 'openai' | 'openai-compatible' | 'gemini';

export interface NoteGraderSettings {
	// Provider selection
	llmProvider: LLMProvider;

	// Anthropic / Claude
	anthropicApiKey: string;
	claudeModel: string;

	// OpenAI
	openaiApiKey: string;
	openaiModel: string;

	// OpenAI-compatible (Ollama, LM Studio, etc.)
	openaiCompatibleBaseUrl: string;
	openaiCompatibleApiKey: string;
	openaiCompatibleModel: string;

	// Gemini
	geminiApiKey: string;
	geminiModel: string;

	// Grading
	gradeThreshold: number;
	gradingMode: GradingMode;
	maxSourceTokens: number;

	// PDF extraction
	pdfScriptPath: string;
	useVenv: boolean;
	venvPath: string;
	useOcr: boolean;

	// Zotero
	zoteroKeyField: string;

	// Note structure
	noteSections: string;
	claudeNoteFormat: string; // AI note template; blank = Summary plus every section
}

export function parseSections(settings: NoteGraderSettings): string[] {
	return settings.noteSections
		.split(',')
		.map((s) => s.trim())
		.filter((s) => s.length > 0);
}

export const DEFAULT_SETTINGS: NoteGraderSettings = {
	llmProvider: 'anthropic',

	anthropicApiKey: '',
	claudeModel: 'claude-sonnet-4-6',

	openaiApiKey: '',
	openaiModel: 'gpt-4o',

	openaiCompatibleBaseUrl: '',
	openaiCompatibleApiKey: '',
	openaiCompatibleModel: '',

	geminiApiKey: '',
	geminiModel: 'gemini-3.8-flash',

	gradeThreshold: 75,
	gradingMode: 'note-only',
	maxSourceTokens: 100000,

	pdfScriptPath: '',
	useVenv: false,
	venvPath: '',
	useOcr: true,

	zoteroKeyField: 'CitationKey',

	// Matches the starter item template in Enhanced Notes.
	noteSections:
		'Persistent Notes, Core Claims, Methodology, Critiques, Questions, General Notes, References',
	claudeNoteFormat: '',
};

// The template shipped before 1.0.7, when the setting had no effect.
const OLD_DEFAULT_TEMPLATE = `### Summary
{{summary}}

### Core Claims
{{core_claims}}

### Methodology
{{methodology}}

### Counter Arguments
{{counter_arguments}}

### General Notes
{{general_notes}}

### References
{{references}}`;

// Gemini models this plugin used to offer that Google has since shut down.
const RETIRED_GEMINI_MODELS = ['gemini-2.0-flash', 'gemini-1.5-pro', 'gemini-1.5-flash'];

/** Update saved settings from older versions in place. Returns true if anything changed. */
export function migrateSettings(settings: NoteGraderSettings): boolean {
	let changed = false;
	if (settings.zoteroKeyField === '$itemKey') {
		settings.zoteroKeyField = DEFAULT_SETTINGS.zoteroKeyField;
		changed = true;
	}
	if (RETIRED_GEMINI_MODELS.includes(settings.geminiModel)) {
		settings.geminiModel = DEFAULT_SETTINGS.geminiModel;
		changed = true;
	}
	if (settings.claudeNoteFormat === OLD_DEFAULT_TEMPLATE) {
		settings.claudeNoteFormat = '';
		changed = true;
	}
	return changed;
}

/** True when requests to this URL would cross the network unencrypted. */
export function isInsecureRemoteUrl(baseUrl: string): boolean {
	let url: URL;
	try {
		url = new URL(baseUrl);
	} catch {
		return false;
	}
	const isLoopback = /^(localhost|.+\.localhost|127(\.\d+){3}|\[::1\])$/.test(url.hostname);
	return url.protocol === 'http:' && !isLoopback;
}

async function pathExists(p: string): Promise<boolean> {
	if (!p.trim()) return false;
	try {
		await access(p.trim());
		return true;
	} catch {
		return false;
	}
}

function setIndicator(
	dot: HTMLElement,
	state: 'unchecked' | 'valid' | 'invalid',
	tooltip: string,
): void {
	dot.removeClass('note-grader-dot-unchecked', 'note-grader-dot-valid', 'note-grader-dot-invalid');
	dot.addClass(`note-grader-dot-${state}`);
	dot.setAttribute('title', tooltip);
}

function addDot(controlEl: HTMLElement): HTMLElement {
	return controlEl.createSpan({
		cls: 'note-grader-path-dot note-grader-dot-unchecked',
		attr: { title: 'Waiting for input…' },
	});
}

function debounce<T extends unknown[]>(fn: (...args: T) => void, ms: number): (...args: T) => void {
	let timer: number | undefined;
	return (...args: T) => {
		window.clearTimeout(timer);
		timer = window.setTimeout(() => fn(...args), ms);
	};
}

export class NoteGraderSettingTab extends PluginSettingTab {
	plugin: NoteGraderPlugin;

	constructor(app: App, plugin: NoteGraderPlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	display(): void {
		const { containerEl } = this;
		containerEl.empty();

		// ── Provider selection ────────────────────────────────────────────

		new Setting(containerEl).setName('AI Provider').setHeading();

		new Setting(containerEl)
			.setName('Provider')
			.setDesc(
				"Which AI service to use for grading and analysis. Your note sections, and the source text when one is used, are sent to this service. API keys are stored unencrypted in this plugin's data.json.",
			)
			.addDropdown((drop) =>
				drop
					.addOption('anthropic', 'Claude (Anthropic)')
					.addOption('openai', 'OpenAI')
					.addOption('openai-compatible', 'OpenAI-compatible (Ollama, LM Studio…)')
					.addOption('gemini', 'Google Gemini')
					.setValue(this.plugin.settings.llmProvider)
					.onChange(async (value) => {
						this.plugin.settings.llmProvider = value as LLMProvider;
						await this.plugin.saveSettings();
						showProviderSections(value as LLMProvider);
					}),
			);

		// ── Anthropic settings ────────────────────────────────────────────

		const anthropicHeader = new Setting(containerEl).setName('Anthropic').setHeading().settingEl;

		const anthropicKey = new Setting(containerEl)
			.setName('Anthropic API key')
			.setDesc('Your Anthropic API key.')
			.addText((text) =>
				text
					.setPlaceholder('sk-ant-...')
					.setValue(this.plugin.settings.anthropicApiKey)
					.onChange(async (value) => {
						this.plugin.settings.anthropicApiKey = value.trim();
						await this.plugin.saveSettings();
					})
					.inputEl.setAttribute('type', 'password'),
			);

		const anthropicModel = new Setting(containerEl)
			.setName('Claude model')
			.setDesc('Which Claude model to use.')
			.addDropdown((drop) =>
				drop
					.addOption('claude-sonnet-4-6', 'Claude Sonnet 4.6')
					.addOption('claude-opus-4-8', 'Claude Opus 4.8')
					.addOption('claude-haiku-4-5-20251001', 'Claude Haiku 4.5')
					.setValue(this.plugin.settings.claudeModel)
					.onChange(async (value) => {
						this.plugin.settings.claudeModel = value;
						await this.plugin.saveSettings();
					}),
			);

		// ── OpenAI settings ───────────────────────────────────────────────

		const openaiHeader = new Setting(containerEl).setName('OpenAI').setHeading().settingEl;

		const openaiKey = new Setting(containerEl)
			.setName('OpenAI API key')
			.setDesc('Your OpenAI API key.')
			.addText((text) =>
				text
					.setPlaceholder('sk-...')
					.setValue(this.plugin.settings.openaiApiKey)
					.onChange(async (value) => {
						this.plugin.settings.openaiApiKey = value.trim();
						await this.plugin.saveSettings();
					})
					.inputEl.setAttribute('type', 'password'),
			);

		const openaiModel = new Setting(containerEl)
			.setName('OpenAI model')
			.setDesc('Which OpenAI model to use.')
			.addDropdown((drop) =>
				drop
					.addOption('gpt-4o', 'GPT-4o')
					.addOption('gpt-4o-mini', 'GPT-4o mini')
					.addOption('gpt-4-turbo', 'GPT-4 Turbo')
					.addOption('gpt-3.5-turbo', 'GPT-3.5 Turbo')
					.setValue(this.plugin.settings.openaiModel)
					.onChange(async (value) => {
						this.plugin.settings.openaiModel = value;
						await this.plugin.saveSettings();
					}),
			);

		// ── OpenAI-compatible settings ────────────────────────────────────

		const compatHeader = new Setting(containerEl)
			.setName('OpenAI-compatible (local LLM)')
			.setHeading().settingEl;

		const compatUrl = new Setting(containerEl)
			.setName('Base URL')
			.setDesc(
				'API base URL. Ollama default: http://localhost:11434/v1  |  LM Studio: http://localhost:1234/v1',
			)
			.addText((text) =>
				text
					.setPlaceholder('http://localhost:11434/v1')
					.setValue(this.plugin.settings.openaiCompatibleBaseUrl)
					.onChange(async (value) => {
						this.plugin.settings.openaiCompatibleBaseUrl = value.trim();
						updateUrlWarning();
						await this.plugin.saveSettings();
					}),
			);
		const urlWarning = compatUrl.infoEl.createDiv({
			cls: 'note-grader-url-warning',
			text: 'This address is not encrypted: your API key, notes, and source text can be read by others on the network. Use https, or a server on this computer.',
		});
		const updateUrlWarning = (): void => {
			urlWarning.toggle(isInsecureRemoteUrl(this.plugin.settings.openaiCompatibleBaseUrl));
		};
		updateUrlWarning();

		const compatKey = new Setting(containerEl)
			.setName('API key (optional)')
			.setDesc("Leave blank for local servers that don't require authentication.")
			.addText((text) =>
				text
					.setPlaceholder('(leave blank for Ollama / LM Studio)')
					.setValue(this.plugin.settings.openaiCompatibleApiKey)
					.onChange(async (value) => {
						this.plugin.settings.openaiCompatibleApiKey = value.trim();
						await this.plugin.saveSettings();
					})
					.inputEl.setAttribute('type', 'password'),
			);

		const compatModel = new Setting(containerEl)
			.setName('Model name')
			.setDesc('Exact model name as served by the endpoint, e.g. llama3.2 or mistral.')
			.addText((text) =>
				text
					.setPlaceholder('llama3.2')
					.setValue(this.plugin.settings.openaiCompatibleModel)
					.onChange(async (value) => {
						this.plugin.settings.openaiCompatibleModel = value.trim();
						await this.plugin.saveSettings();
					}),
			);

		// ── Gemini settings ───────────────────────────────────────────────

		const geminiHeader = new Setting(containerEl).setName('Google Gemini').setHeading().settingEl;

		const geminiKey = new Setting(containerEl)
			.setName('Gemini API key')
			.setDesc('Your Google AI Studio API key.')
			.addText((text) =>
				text
					.setPlaceholder('AIza...')
					.setValue(this.plugin.settings.geminiApiKey)
					.onChange(async (value) => {
						this.plugin.settings.geminiApiKey = value.trim();
						await this.plugin.saveSettings();
					})
					.inputEl.setAttribute('type', 'password'),
			);

		const geminiModel = new Setting(containerEl)
			.setName('Gemini model')
			.setDesc('Which Gemini model to use.')
			.addDropdown((drop) =>
				drop
					.addOption('gemini-3.8-flash', 'Gemini 3.8 Flash')
					.addOption('gemini-3.5-flash-lite', 'Gemini 3.5 Flash-Lite')
					.addOption('gemini-4-carbon', 'Gemini 4 Carbon')
					.setValue(this.plugin.settings.geminiModel)
					.onChange(async (value) => {
						this.plugin.settings.geminiModel = value;
						await this.plugin.saveSettings();
					}),
			);

		// ── Show/hide provider sections ───────────────────────────────────

		const anthropicEls = [anthropicHeader, anthropicKey.settingEl, anthropicModel.settingEl];
		const openaiEls = [openaiHeader, openaiKey.settingEl, openaiModel.settingEl];
		const compatEls = [
			compatHeader,
			compatUrl.settingEl,
			compatKey.settingEl,
			compatModel.settingEl,
		];
		const geminiEls = [geminiHeader, geminiKey.settingEl, geminiModel.settingEl];

		function showProviderSections(provider: LLMProvider): void {
			for (const el of anthropicEls) el.style.display = provider === 'anthropic' ? '' : 'none';
			for (const el of openaiEls) el.style.display = provider === 'openai' ? '' : 'none';
			for (const el of compatEls) el.style.display = provider === 'openai-compatible' ? '' : 'none';
			for (const el of geminiEls) el.style.display = provider === 'gemini' ? '' : 'none';
		}

		showProviderSections(this.plugin.settings.llmProvider);

		// ── Grading ───────────────────────────────────────────────────────

		new Setting(containerEl).setName('Grading').setHeading();

		new Setting(containerEl)
			.setName('Grade threshold')
			.setDesc(`Minimum score to pass (currently: ${this.plugin.settings.gradeThreshold}).`)
			.addSlider((slider) =>
				slider
					.setLimits(0, 100, 1)
					.setValue(this.plugin.settings.gradeThreshold)
					.onChange(async (value) => {
						this.plugin.settings.gradeThreshold = value;
						await this.plugin.saveSettings();
					}),
			);

		new Setting(containerEl)
			.setName('Grading mode')
			.setDesc(
				'Note-only uses your notes text only. PDF-assisted also reads the source PDF from Zotero, and asks for a URL or file if it cannot. Notes with no citation key ask for a source in either mode.',
			)
			.addDropdown((drop) =>
				drop
					.addOption('note-only', 'Note-only')
					.addOption('pdf-assisted', 'PDF-assisted')
					.setValue(this.plugin.settings.gradingMode)
					.onChange(async (value) => {
						this.plugin.settings.gradingMode = value as GradingMode;
						await this.plugin.saveSettings();
					}),
			);

		new Setting(containerEl)
			.setName('Maximum source length')
			.setDesc(
				'In tokens (about 4 characters each). Longer sources are cut to this length, with a notice. Lower it to reduce cost, or for models with a small context window.',
			)
			.addText((text) => {
				text.inputEl.type = 'number';
				text.inputEl.min = '1000';
				text.setValue(String(this.plugin.settings.maxSourceTokens)).onChange(async (value) => {
					const tokens = Math.floor(Number(value));
					if (!(tokens >= 1000)) return;
					this.plugin.settings.maxSourceTokens = tokens;
					await this.plugin.saveSettings();
				});
			});

		// ── PDF extraction ────────────────────────────────────────────────

		new Setting(containerEl).setName('PDF extraction').setHeading();

		const showScriptStatus = async (val: string): Promise<void> => {
			const exists = await pathExists(val);
			setIndicator(
				scriptDot,
				val ? (exists ? 'valid' : 'invalid') : 'unchecked',
				val ? (exists ? 'Script found ✓' : 'File not found ✗') : 'No path entered',
			);
		};
		const scriptSetting = new Setting(containerEl)
			.setName('PDF extraction script path')
			.setDesc('Absolute path to pdf_to_markdown.py. Only used for scanned PDFs.')
			.addText((text) => {
				const checkScript = debounce((val: string) => void showScriptStatus(val), 500);

				text
					.setPlaceholder('/Users/you/Dev/pdf_to_markdown.py')
					.setValue(this.plugin.settings.pdfScriptPath)
					.onChange(async (value) => {
						this.plugin.settings.pdfScriptPath = value.trim();
						await this.plugin.saveSettings();
						checkScript(value.trim());
					});
			});

		const scriptDot = addDot(scriptSetting.controlEl);
		void showScriptStatus(this.plugin.settings.pdfScriptPath);

		new Setting(containerEl)
			.setName('Use Python virtual environment')
			.setDesc("Use a venv's Python instead of the system python3.")
			.addToggle((toggle) =>
				toggle.setValue(this.plugin.settings.useVenv).onChange(async (value) => {
					this.plugin.settings.useVenv = value;
					await this.plugin.saveSettings();
					venvPathSetting.settingEl.style.display = value ? '' : 'none';
				}),
			);

		const showVenvStatus = async (val: string): Promise<void> => {
			const python = val ? join(val, 'bin', 'python3') : '';
			const exists = await pathExists(python);
			setIndicator(
				venvDot,
				val ? (exists ? 'valid' : 'invalid') : 'unchecked',
				val ? (exists ? `${python} found ✓` : `${python} not found ✗`) : 'No path entered',
			);
		};
		const venvPathSetting = new Setting(containerEl)
			.setName('venv path')
			.setDesc(
				'Root of the virtual environment, e.g. /Users/you/Dev/.venv. Checks that <venv>/bin/python3 exists.',
			)
			.addText((text) => {
				const checkVenv = debounce((val: string) => void showVenvStatus(val), 500);

				text
					.setPlaceholder('/Users/you/Dev/.venv')
					.setValue(this.plugin.settings.venvPath)
					.onChange(async (value) => {
						this.plugin.settings.venvPath = value.trim();
						await this.plugin.saveSettings();
						checkVenv(value.trim());
					});
			});

		const venvDot = addDot(venvPathSetting.controlEl);
		venvPathSetting.settingEl.style.display = this.plugin.settings.useVenv ? '' : 'none';
		void showVenvStatus(this.plugin.settings.venvPath);

		new Setting(containerEl)
			.setName('Use OCR')
			.setDesc('Run Tesseract OCR before text extraction (needed for scanned PDFs; slower).')
			.addToggle((toggle) =>
				toggle.setValue(this.plugin.settings.useOcr).onChange(async (value) => {
					this.plugin.settings.useOcr = value;
					await this.plugin.saveSettings();
				}),
			);

		// ── Zotero ────────────────────────────────────────────────────────

		new Setting(containerEl).setName('Zotero').setHeading();

		new Setting(containerEl)
			.setName('Zotero citation key field')
			.setDesc(
				'Frontmatter field holding the BBT citation key (written by Enhanced Notes as CitationKey). Used to look up PDFs and open items in Zotero.',
			)
			.addText((text) =>
				text
					.setPlaceholder('CitationKey')
					.setValue(this.plugin.settings.zoteroKeyField)
					.onChange(async (value) => {
						this.plugin.settings.zoteroKeyField = value.trim();
						await this.plugin.saveSettings();
					}),
			);

		// ── Note sections ─────────────────────────────────────────────────

		new Setting(containerEl).setName('Note sections').setHeading();

		new Setting(containerEl)
			.setName('Note sections')
			.setDesc('Comma-separated list of section headings the plugin expects in your notes.')
			.addTextArea((area) =>
				area
					.setValue(this.plugin.settings.noteSections)
					.onChange(async (value) => {
						this.plugin.settings.noteSections = value;
						await this.plugin.saveSettings();
					})
					.then((a) => {
						a.inputEl.rows = 3;
						a.inputEl.addClass('note-grader-textarea');
					}),
			);

		// ── AI Notes format ───────────────────────────────────────────────

		new Setting(containerEl).setName('AI Notes format').setHeading();

		new Setting(containerEl)
			.setName('AI note template')
			.setDesc(
				'Layout of the AI Notes section. Leave blank for a summary followed by every section. Placeholders: {{summary}}, {{grade}}, and one per section name (e.g. Core Claims → {{core_claims}}). Sections without a placeholder are left out.',
			)
			.addTextArea((area) =>
				area
					.setValue(this.plugin.settings.claudeNoteFormat)
					.onChange(async (value) => {
						this.plugin.settings.claudeNoteFormat = value;
						await this.plugin.saveSettings();
					})
					.then((a) => {
						a.inputEl.rows = 12;
						a.inputEl.addClass('note-grader-textarea', 'note-grader-monospace');
					}),
			);
	}
}
