import { App, TFile } from 'obsidian';
import type { LLMAnalysis, CorrectionsResult } from './llm-service';
import { toKey } from './llm-prompts';
import { sanitizeLlmLine, sanitizeLlmMarkdown } from './sanitize';

export class NoteAppender {
	/**
	 * @param label Provider that wrote the output; used in the appended headings.
	 * @param template AI note template. Blank means Summary plus every section, in order.
	 */
	constructor(
		private app: App,
		private label: string,
		private template: string,
	) {}

	async appendNotes(
		file: TFile,
		analysis: LLMAnalysis,
		grade: number,
		sectionNames: string[],
	): Promise<void> {
		await this.append(
			file,
			buildNotesSection(this.label, this.template, analysis, grade, sectionNames),
		);
	}

	async appendCorrections(
		file: TFile,
		corrections: CorrectionsResult,
		sectionNames: string[],
	): Promise<void> {
		await this.append(file, buildCorrectionsSection(this.label, corrections, sectionNames));
	}

	private async append(file: TFile, text: string): Promise<void> {
		await this.app.vault.process(file, (current) => current + text);
	}
}

export function defaultTemplate(sectionNames: string[]): string {
	return [
		'### Summary\n{{summary}}',
		...sectionNames.map((name) => `### ${name}\n{{${toKey(name)}}}`),
	].join('\n\n');
}

export function buildNotesSection(
	label: string,
	template: string,
	analysis: LLMAnalysis,
	grade: number,
	sectionNames: string[],
): string {
	const values = new Map<string, string>([
		['summary', sanitizeLlmMarkdown(analysis.summary)],
		['grade', String(grade)],
	]);
	for (const name of sectionNames) {
		values.set(toKey(name), sanitizeLlmMarkdown(analysis.sections[name] ?? ''));
	}

	// One pass, so placeholder-like text inside the LLM output is never expanded.
	const body = (template.trim() ? template : defaultTemplate(sectionNames)).replace(
		/\{\{([^{}]+)\}\}/g,
		(_match, key: string) => values.get(toKey(key.trim())) ?? '',
	);
	return `\n\n# ${label} Notes\n**Grade:** ${grade}/100\n\n${body.trim()}`;
}

export function buildCorrectionsSection(
	label: string,
	corrections: CorrectionsResult,
	sectionNames: string[],
): string {
	const lines: string[] = [`\n\n# ${label} Review\n`];

	for (const section of sectionNames) {
		lines.push(`### ${section}`);
		const { additions, corrections: errors } = corrections.sections[section] ?? {
			additions: [],
			corrections: [],
		};
		if (additions.length === 0 && errors.length === 0) {
			lines.push('- *(none)*');
		}
		for (const item of additions) lines.push(`- **Missed:** ${sanitizeLlmLine(item)}`);
		for (const item of errors) lines.push(`- **Error:** ${sanitizeLlmLine(item)}`);
		lines.push('');
	}

	return lines.join('\n');
}
