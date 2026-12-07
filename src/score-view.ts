import type { GradeResult } from './llm-service';

export function renderSubscores(containerEl: HTMLElement, scores: GradeResult['scores']): void {
	containerEl.createDiv({ cls: 'note-grader-subscores' }).createSpan({
		text: `Main idea: ${scores.main_idea}/25  |  Major points: ${scores.major_points}/25  |  Accuracy: ${scores.accuracy}/25  |  Depth: ${scores.depth}/25`,
		cls: 'note-grader-subscores-text',
	});
}
