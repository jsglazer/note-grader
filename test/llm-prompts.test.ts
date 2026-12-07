import { describe, it, expect } from 'vitest';
import {
	buildAnalysisPrompt,
	buildCorrectionsPrompt,
	buildGradingPrompt,
	extractJson,
	parseAnalysis,
	parseCorrections,
	parseGradeResult,
	toKey,
} from '../src/llm-prompts';
import { makeNote } from './helpers';

describe('toKey', () => {
	it('lowercases and underscores section names', () => {
		expect(toKey('Methods And Results')).toBe('methods_and_results');
	});
});

describe('extractJson', () => {
	it('pulls JSON out of a fenced code block', () => {
		expect(extractJson('prefix\n```json\n{"a":1}\n```\nsuffix')).toBe('{"a":1}');
	});

	it('falls back to the outermost braces', () => {
		expect(extractJson('noise {"b":2} trailing')).toBe('{"b":2}');
	});

	it('keeps JSON whose strings contain a code fence', () => {
		const json = JSON.stringify({ a: 'x ```js\n{}\n``` y' });
		expect(extractJson(json)).toBe(json);
	});

	it('uses the fence when the surrounding prose has braces', () => {
		expect(extractJson('{note}\n```json\n{"a":1}\n```\n{end}')).toBe('{"a":1}');
	});

	it('rejects text without JSON', () => {
		expect(() => extractJson('sorry')).toThrow('Could not extract JSON');
	});
});

describe('prompts', () => {
	it('share an identical context, so the paper can be cached across calls', () => {
		const note = makeNote();
		const contexts = [buildGradingPrompt, buildAnalysisPrompt, buildCorrectionsPrompt].map(
			(build) => build(note, 'PAPER').context,
		);
		expect(contexts[0]).toContain('PAPER');
		expect(new Set(contexts).size).toBe(1);
	});

	it('omits the paper block when there is no source', () => {
		expect(buildGradingPrompt(makeNote()).context).not.toContain('[PAPER TEXT]');
	});
});

describe('parseGradeResult', () => {
	const scores = { main_idea: 30, major_points: 20.4, accuracy: -1, depth: 'x' };

	it('clamps and rounds scores', () => {
		const result = parseGradeResult(JSON.stringify({ grade: 120, feedback: 'ok', scores }));
		expect(result).toEqual({
			grade: 100,
			feedback: 'ok',
			scores: { main_idea: 25, major_points: 20, accuracy: 0, depth: 0 },
		});
	});

	it.each([
		{ grade: 80, feedback: 'ok', scores: null },
		{ grade: 80, feedback: 'ok', scores: [] },
		{ grade: '80', feedback: 'ok', scores },
		{ grade: 80, scores },
	])('rejects a malformed reply: %j', (reply) => {
		expect(() => parseGradeResult(JSON.stringify(reply))).toThrow('unexpected grading format');
	});

	it('reports invalid JSON clearly', () => {
		expect(() => parseGradeResult('{"grade": 80, }')).toThrow('not valid JSON');
	});
});

describe('parseAnalysis', () => {
	it('maps section keys and flattens lists', () => {
		const raw = JSON.stringify({ summary: 'S', core_claims: ['a', 'b'] });
		expect(parseAnalysis(raw, ['Core Claims', 'Methodology'])).toEqual({
			summary: 'S',
			sections: { 'Core Claims': '- a\n- b', Methodology: '' },
		});
	});

	it('rejects a reply with no usable content', () => {
		expect(() => parseAnalysis('{"x":1}', ['Core Claims'])).toThrow('unexpected analysis format');
	});
});

describe('parseCorrections', () => {
	it('normalises lists and drops labels the appender adds itself', () => {
		const raw = JSON.stringify({
			sections: { A: { additions: ['Missing: x', null], corrections: 'Error: y' } },
		});
		expect(parseCorrections(raw, ['A', 'B'])).toEqual({
			sections: {
				A: { additions: ['x'], corrections: ['y'] },
				B: { additions: [], corrections: [] },
			},
		});
	});

	it.each(['{}', '{"sections":null}', '{"sections":[]}', '{"sections":{"Other":{}}}'])(
		'rejects a malformed reply instead of reporting no corrections: %s',
		(raw) => {
			expect(() => parseCorrections(raw, ['A'])).toThrow('unexpected review format');
		},
	);
});
