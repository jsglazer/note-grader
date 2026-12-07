import { afterEach, describe, it, expect, vi } from 'vitest';
import { createLLMService, validateProviderConfig } from '../src/llm-service';
import { ContextLengthError, withSourceFallback } from '../src/base-llm-service';
import {
	DEFAULT_SETTINGS,
	isInsecureRemoteUrl,
	migrateSettings,
	type LLMProvider,
	type NoteGraderSettings,
} from '../src/settings';
import { makeNote } from './helpers';

const GRADE = JSON.stringify({
	grade: 80,
	feedback: 'ok',
	scores: { main_idea: 20, major_points: 20, accuracy: 20, depth: 20 },
});

const REPLIES: Record<'anthropic' | 'gemini' | 'openai', (text: string, stop: string) => unknown> =
	{
		anthropic: (text, stop) => ({
			type: 'message',
			content: [
				{ type: 'thinking', thinking: '' },
				{ type: 'text', text },
			],
			stop_reason: stop,
		}),
		gemini: (text, stop) => ({
			candidates: [
				{ content: { parts: [{ text: 'hmm', thought: true }, { text }] }, finishReason: stop },
			],
		}),
		openai: (text, stop) => ({ choices: [{ message: { content: text }, finish_reason: stop }] }),
	};

function service(llmProvider: LLMProvider, extra: Partial<NoteGraderSettings> = {}) {
	return createLLMService({
		...DEFAULT_SETTINGS,
		llmProvider,
		anthropicApiKey: 'KEY',
		openaiApiKey: 'KEY',
		geminiApiKey: 'KEY',
		...extra,
	});
}

function mockFetch(body: unknown, status = 200) {
	const mock = vi.fn(
		async (_url: string | URL | Request, _init?: RequestInit) =>
			new Response(JSON.stringify(body), {
				status,
				headers: { 'content-type': 'application/json' },
			}),
	);
	vi.stubGlobal('fetch', mock);
	return mock;
}

const sentBody = (mock: ReturnType<typeof mockFetch>) =>
	JSON.parse(String(mock.mock.calls[0][1]?.body));

afterEach(() => vi.unstubAllGlobals());

describe.each([
	['anthropic', 'end_turn', 'max_tokens', 'refusal'],
	['gemini', 'STOP', 'MAX_TOKENS', 'SAFETY'],
	['openai', 'stop', 'length', 'content_filter'],
] as const)('%s provider', (provider, done, truncated, refused) => {
	it('parses a complete reply', async () => {
		mockFetch(REPLIES[provider](GRADE, done));
		expect((await service(provider).gradeNote(makeNote())).grade).toBe(80);
	});

	it('reports truncation and refusal instead of a JSON error', async () => {
		mockFetch(REPLIES[provider]('{"summary": "cut', truncated));
		await expect(service(provider).generateNotes(makeNote())).rejects.toThrow('cut off');
		mockFetch(REPLIES[provider]('', refused));
		await expect(service(provider).generateNotes(makeNote())).rejects.toThrow('declined');
	});

	it('handles an empty reply shape', async () => {
		mockFetch(provider === 'anthropic' ? { content: [], stop_reason: done } : {});
		await expect(service(provider).gradeNote(makeNote())).rejects.toThrow('empty response');
	});

	it('recognises a context-length error', async () => {
		const message = 'maximum context length is 8192 tokens';
		mockFetch({ error: { message } }, 400);
		await expect(service(provider).gradeNote(makeNote(), 'PAPER')).rejects.toBeInstanceOf(
			ContextLengthError,
		);
	});
});

describe('requests', () => {
	it('sends the Gemini key in a header, not the URL', async () => {
		const mock = mockFetch(REPLIES.gemini(GRADE, 'STOP'));
		await service('gemini', { geminiModel: 'a/b' }).gradeNote(makeNote());
		const [url, init] = mock.mock.calls[0];
		expect(String(url)).toMatch(/models\/a%2Fb:generateContent$/);
		expect(init?.headers).toMatchObject({ 'x-goog-api-key': 'KEY' });
	});

	it('caches the Claude context only when there is a source', async () => {
		let mock = mockFetch(REPLIES.anthropic(GRADE, 'end_turn'));
		await service('anthropic').gradeNote(makeNote(), 'PAPER');
		expect(sentBody(mock).messages[0].content[0].cache_control).toEqual({ type: 'ephemeral' });
		mock = mockFetch(REPLIES.anthropic(GRADE, 'end_turn'));
		await service('anthropic').gradeNote(makeNote());
		expect(sentBody(mock).messages[0].content[0].cache_control).toBeUndefined();
	});

	it('allows long analyses but respects small OpenAI output limits', async () => {
		const reply = REPLIES.openai('{"summary":"s"}', 'stop');
		let mock = mockFetch(reply);
		await service('openai').generateNotes(makeNote());
		expect(sentBody(mock).max_tokens).toBe(16000);
		mock = mockFetch(reply);
		await service('openai', { openaiModel: 'gpt-4-turbo' }).generateNotes(makeNote());
		expect(sentBody(mock).max_tokens).toBe(4096);
	});

	it('gives up on a server that never answers', async () => {
		vi.stubGlobal(
			'fetch',
			(_url: string, init: RequestInit) =>
				new Promise((_resolve, reject) => {
					init.signal?.addEventListener('abort', () => reject(new Error('aborted')));
				}),
		);
		const svc = service('openai-compatible', { openaiCompatibleBaseUrl: 'http://localhost/v1' });
		(svc as unknown as { timeoutMs: number }).timeoutMs = 20;
		const keepAlive = setTimeout(() => {}, 1000);
		await expect(svc.gradeNote(makeNote())).rejects.toThrow('Local LLM did not respond');
		clearTimeout(keepAlive);
	});
});

describe('withSourceFallback', () => {
	it('retries without the source when the request is too long', async () => {
		const onFallback = vi.fn();
		const call = async (source?: string) => {
			if (source) throw new ContextLengthError('too long');
			return 'notes only';
		};
		expect(await withSourceFallback('PAPER', call, onFallback)).toEqual({ result: 'notes only' });
		expect(onFallback).toHaveBeenCalledOnce();
	});

	it('passes other errors through', async () => {
		const call = async () => {
			throw new Error('401');
		};
		await expect(withSourceFallback('PAPER', call, () => {})).rejects.toThrow('401');
	});
});

describe('settings', () => {
	it('flags unencrypted non-local endpoints', () => {
		expect(isInsecureRemoteUrl('http://192.168.1.5:11434/v1')).toBe(true);
		expect(isInsecureRemoteUrl('http://localhost.evil.com/v1')).toBe(true);
		for (const url of [
			'http://localhost:11434/v1',
			'http://127.0.0.1:1234/v1',
			'http://[::1]:1/v1',
			'https://example.com/v1',
			'',
		]) {
			expect(isInsecureRemoteUrl(url)).toBe(false);
		}
	});

	it('migrates retired models and the old field, and keeps custom templates', () => {
		const settings = {
			...DEFAULT_SETTINGS,
			geminiModel: 'gemini-2.0-flash',
			zoteroKeyField: '$itemKey',
			claudeNoteFormat: 'mine {{summary}}',
		};
		expect(migrateSettings(settings)).toBe(true);
		expect(settings).toEqual({ ...DEFAULT_SETTINGS, claudeNoteFormat: 'mine {{summary}}' });
		expect(migrateSettings(settings)).toBe(false);
	});

	it('requires a key for the selected provider', () => {
		expect(validateProviderConfig(DEFAULT_SETTINGS)).toContain('Anthropic API key');
		expect(validateProviderConfig({ ...DEFAULT_SETTINGS, llmProvider: 'gemini' })).toContain(
			'Gemini API key',
		);
	});
});
