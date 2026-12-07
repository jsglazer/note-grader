import Anthropic from '@anthropic-ai/sdk';
import type { NoteGraderSettings } from './settings';
import { BaseLLMService, apiError, type LLMReply, type LLMRequest } from './base-llm-service';

export class ClaudeService extends BaseLLMService {
	private client: Anthropic;

	constructor(private settings: NoteGraderSettings) {
		super('Claude');
		this.client = new Anthropic({
			apiKey: settings.anthropicApiKey,
			dangerouslyAllowBrowser: true,
		});
	}

	protected async send({ prompt, hasSource, maxTokens, signal }: LLMRequest): Promise<LLMReply> {
		const context: Anthropic.TextBlockParam = { type: 'text', text: prompt.context };
		// AI Notes and AI Review resend the same paper, so let them read it from the cache.
		if (hasSource) context.cache_control = { type: 'ephemeral' };

		try {
			const message = await this.client.messages.create(
				{
					model: this.settings.claudeModel,
					max_tokens: maxTokens,
					messages: [
						{ role: 'user', content: [context, { type: 'text', text: prompt.instructions }] },
					],
				},
				{ signal },
			);
			const text = message.content.map((b) => (b.type === 'text' ? b.text : '')).join('');
			return { text, stopReason: message.stop_reason };
		} catch (e) {
			if (e instanceof Anthropic.APIError && typeof e.status === 'number') {
				throw apiError(this.label, e.status, e.message);
			}
			throw e;
		}
	}
}
