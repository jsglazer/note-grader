import type { ParsedNote } from './note-parser';
import type { GradeResult, LLMAnalysis, CorrectionsResult, LLMService } from './llm-service';
import {
	buildGradingPrompt,
	buildAnalysisPrompt,
	buildCorrectionsPrompt,
	parseGradeResult,
	parseAnalysis,
	parseCorrections,
	type Prompt,
} from './llm-prompts';

// Includes hidden reasoning on models that think before answering.
export const GRADE_MAX_TOKENS = 8192;
export const ANALYSIS_MAX_TOKENS = 16000;

const REQUEST_TIMEOUT_MS = 5 * 60 * 1000;

/** The request is larger than the model accepts. Callers can retry without the source text. */
export class ContextLengthError extends Error {}

export interface LLMRequest {
	prompt: Prompt;
	hasSource: boolean;
	maxTokens: number;
	signal: AbortSignal;
}

export interface LLMReply {
	text: string;
	/** The provider's stop/finish reason. */
	stopReason?: string | null;
}

const TRUNCATED = ['max_tokens', 'length', 'model_context_window_exceeded'];
const REFUSED = [
	'refusal',
	'content_filter',
	'safety',
	'recitation',
	'prohibited_content',
	'blocklist',
	'spii',
];

/** Everything except the HTTP exchange, which each provider supplies as `send`. */
export abstract class BaseLLMService implements LLMService {
	protected timeoutMs = REQUEST_TIMEOUT_MS;

	protected constructor(readonly label: string) {}

	protected abstract send(request: LLMRequest): Promise<LLMReply>;

	async gradeNote(note: ParsedNote, sourceText?: string): Promise<GradeResult> {
		const prompt = buildGradingPrompt(note, sourceText);
		return parseGradeResult(await this.call(prompt, !!sourceText, GRADE_MAX_TOKENS));
	}

	async generateNotes(note: ParsedNote, sourceText?: string): Promise<LLMAnalysis> {
		const prompt = buildAnalysisPrompt(note, sourceText);
		const raw = await this.call(prompt, !!sourceText, ANALYSIS_MAX_TOKENS);
		return parseAnalysis(raw, note.sectionNames);
	}

	async generateCorrections(note: ParsedNote, sourceText?: string): Promise<CorrectionsResult> {
		const prompt = buildCorrectionsPrompt(note, sourceText);
		const raw = await this.call(prompt, !!sourceText, ANALYSIS_MAX_TOKENS);
		return parseCorrections(raw, note.sectionNames);
	}

	private async call(prompt: Prompt, hasSource: boolean, maxTokens: number): Promise<string> {
		const signal = AbortSignal.timeout(this.timeoutMs);
		let reply: LLMReply;
		try {
			reply = await this.send({ prompt, hasSource, maxTokens, signal });
		} catch (e) {
			if (signal.aborted) {
				throw new Error(
					`${this.label} did not respond within ${Math.round(this.timeoutMs / 60000)} minutes.`,
				);
			}
			throw e;
		}

		const reason = reply.stopReason?.toLowerCase() ?? '';
		if (TRUNCATED.includes(reason)) {
			throw new Error(
				`${this.label}'s response was cut off at its output limit, so nothing was saved. Try again, or use fewer note sections or a different model.`,
			);
		}
		if (REFUSED.includes(reason)) {
			throw new Error(`${this.label} declined to answer (${reason}).`);
		}
		if (!reply.text.trim()) {
			throw new Error(`${this.label} returned an empty response.`);
		}
		return reply.text;
	}
}

/** Turn an HTTP error into a ContextLengthError when that is what it reports. */
export function apiError(label: string, status: number, detail: string): Error {
	const tooLong =
		status === 413 ||
		(status === 400 &&
			/context.{0,20}(length|window|limit|size)|prompt is too long|token count.{0,60}exceeds|too many tokens/i.test(
				detail,
			));
	const message = `${label} API error ${status}: ${detail.slice(0, 500)}`;
	return tooLong ? new ContextLengthError(message) : new Error(message);
}

export async function postJson(
	label: string,
	url: string,
	headers: Record<string, string>,
	body: unknown,
	signal: AbortSignal,
): Promise<unknown> {
	// fetch, not requestUrl: requestUrl cannot be aborted, so a stalled server would hang the review.
	const response = await fetch(url, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json', ...headers },
		body: JSON.stringify(body),
		signal,
	});
	if (!response.ok) throw apiError(label, response.status, await response.text());
	return response.json();
}

/**
 * Run an LLM call with the source text, retrying without it if the request is too long.
 * Returns the source text that was actually used, for later calls to reuse.
 */
export async function withSourceFallback<T>(
	sourceText: string | undefined,
	call: (sourceText?: string) => Promise<T>,
	onFallback: () => void,
): Promise<{ result: T; sourceText?: string }> {
	try {
		return { result: await call(sourceText), sourceText };
	} catch (e) {
		if (!sourceText || !(e instanceof ContextLengthError)) throw e;
		onFallback();
		return { result: await call(undefined) };
	}
}
