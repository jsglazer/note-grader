/**
 * Make LLM output safe to write into a note. A hostile paper can steer the model into emitting
 * Markdown that runs code (dataviewjs blocks, `$=` inline queries, Templater tags), loads a remote
 * image, or links to an app URI. Plain formatting, math and web links are left alone.
 */
export function sanitizeLlmMarkdown(text: string): string {
	return (
		text
			// Code fences and inline code. Escaping is not enough: a preceding backslash would undo it.
			.replace(/`/g, "'")
			.replace(/~{3,}/g, '~~')
			// HTML and Templater tags. A space (not an entity) keeps math such as $a<b$ valid.
			.replace(/<(?=[a-z/!?%])/gi, '< ')
			// Images and embeds become ordinary links.
			.replace(/!+\[/g, '[')
			// Link targets other than web, mail, or vault paths.
			.replace(/(\]\(\s*)(?!https?:|mailto:)([a-z][a-z0-9+.-]*):/gi, '$1#blocked-$2-')
			// Bare app URIs such as obsidian://
			.replace(/\b(?!https?:)([a-z][a-z0-9+.-]*):\/\//gi, (match: string, scheme: string) =>
				/https?$/i.test(scheme) ? match : `${scheme}: //`,
			)
	);
}

/** Same, for text that must stay on one line (a list item). */
export function sanitizeLlmLine(text: string): string {
	return sanitizeLlmMarkdown(text).replace(/\s+/g, ' ').trim();
}
