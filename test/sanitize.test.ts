import { describe, it, expect } from 'vitest';
import { sanitizeLlmMarkdown } from '../src/sanitize';

describe('sanitizeLlmMarkdown', () => {
	it.each([
		['```dataviewjs\nevil()\n```', "'''dataviewjs\nevil()\n'''"],
		['~~~~dataviewjs', '~~dataviewjs'],
		['\\`$= evil()`', "\\'$= evil()'"],
		['<img src=x onerror=y></img>', '< img src=x onerror=y>< /img>'],
		['<%* evil() %>', '< %* evil() %>'],
		['![x](https://track.er/p.png)', '[x](https://track.er/p.png)'],
		['!![[Secret]]', '[[Secret]]'],
		['[x](obsidian://run?a=1)', '[x](#blocked-obsidian-//run?a=1)'],
		['[x]( javascript:alert(1))', '[x]( #blocked-javascript-alert(1))'],
		['see obsidian://open', 'see obsidian: //open'],
	])('neutralises %j', (input, expected) => {
		expect(sanitizeLlmMarkdown(input)).toBe(expected);
	});

	it.each([
		'**Panel data:** $E < 1$, p <0.05, *see* [doi](https://doi.org/10.1/x) and http://a.b',
		'- [Other note](Folder/Note.md) ~~old~~ [[Link]]',
	])('leaves ordinary Markdown alone: %j', (text) => {
		expect(sanitizeLlmMarkdown(text)).toBe(text);
	});
});
