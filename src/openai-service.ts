import type { NoteGraderSettings } from './settings';
import { BaseLLMService, postJson, type LLMReply, type LLMRequest } from './base-llm-service';

interface OpenAIResponse {
	choices?: Array<{ message?: { content?: string | null }; finish_reason?: string }>;
}

// These reject a request that asks for more output than they support.
const OUTPUT_LIMITS: Record<string, number> = { 'gpt-4-turbo': 4096, 'gpt-3.5-turbo': 4096 };
// Local servers often have small context windows that the output allowance counts against.
const LOCAL_OUTPUT_LIMIT = 8192;
const LOCAL_TIMEOUT_MS = 15 * 60 * 1000;

export class OpenAIService extends BaseLLMService {
	private isCompatible: boolean;

	constructor(private settings: NoteGraderSettings) {
		const isCompatible = settings.llmProvider === 'openai-compatible';
		super(isCompatible ? 'Local LLM' : 'OpenAI');
		this.isCompatible = isCompatible;
		if (isCompatible) this.timeoutMs = LOCAL_TIMEOUT_MS;
	}

	protected async send({ prompt, maxTokens, signal }: LLMRequest): Promise<LLMReply> {
		const s = this.settings;
		const baseUrl = this.isCompatible
			? s.openaiCompatibleBaseUrl.replace(/\/+$/, '')
			: 'https://api.openai.com/v1';
		const apiKey = this.isCompatible ? s.openaiCompatibleApiKey : s.openaiApiKey;
		const model = this.isCompatible ? s.openaiCompatibleModel : s.openaiModel;
		const limit = this.isCompatible ? LOCAL_OUTPUT_LIMIT : (OUTPUT_LIMITS[model] ?? maxTokens);

		const data = (await postJson(
			this.label,
			`${baseUrl}/chat/completions`,
			apiKey ? { Authorization: `Bearer ${apiKey}` } : {},
			{
				model,
				messages: [{ role: 'user', content: prompt.context + prompt.instructions }],
				max_tokens: Math.min(maxTokens, limit),
			},
			signal,
		)) as OpenAIResponse | null;

		const choice = data?.choices?.[0];
		return { text: choice?.message?.content ?? '', stopReason: choice?.finish_reason };
	}
}
