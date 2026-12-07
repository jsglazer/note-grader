import type { NoteGraderSettings } from './settings';
import { BaseLLMService, postJson, type LLMReply, type LLMRequest } from './base-llm-service';

interface GeminiResponse {
	candidates?: Array<{
		content?: { parts?: Array<{ text?: string; thought?: boolean }> };
		finishReason?: string;
	}>;
	promptFeedback?: { blockReason?: string };
}

export class GeminiService extends BaseLLMService {
	constructor(private settings: NoteGraderSettings) {
		super('Gemini');
	}

	protected async send({ prompt, maxTokens, signal }: LLMRequest): Promise<LLMReply> {
		const model = encodeURIComponent(this.settings.geminiModel);
		const data = (await postJson(
			this.label,
			`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
			{ 'x-goog-api-key': this.settings.geminiApiKey },
			{
				contents: [{ role: 'user', parts: [{ text: prompt.context + prompt.instructions }] }],
				generationConfig: { maxOutputTokens: maxTokens },
			},
			signal,
		)) as GeminiResponse | null;

		const candidate = data?.candidates?.[0];
		const text = (candidate?.content?.parts ?? [])
			.map((p) => (p.thought ? '' : (p.text ?? '')))
			.join('');
		return { text, stopReason: candidate?.finishReason ?? data?.promptFeedback?.blockReason };
	}
}
