import { describe, expect, it } from 'vitest';
import type { LessonCard } from '../../src/lib/domain/card';
import { difficultyRank, pickFirstLesson, pickFirstLessonFromCatalog, targetDifficultyFor } from '../../src/lib/domain/first-lesson';

const card = (id: string, difficulty: string) => ({ id, difficulty }) as LessonCard;

describe('first lesson picker (first_lesson_picker.dart)', () => {
	it('ranks labels like difficultyRank', () => {
		expect(difficultyRank('Advanced')).toBe(2);
		expect(difficultyRank('C1')).toBe(2);
		expect(difficultyRank('mastery')).toBe(2);
		expect(difficultyRank('Upper Intermediate')).toBe(1);
		expect(difficultyRank('B1')).toBe(1);
		expect(difficultyRank('Beginner')).toBe(0);
		expect(difficultyRank('A2')).toBe(0);
		expect(difficultyRank('Newcomer')).toBe(0);
		expect(difficultyRank('')).toBeNull();
		expect(difficultyRank('hard')).toBeNull();
	});
	it('maps the learner level the way _loadLesson does', () => {
		expect(targetDifficultyFor('A1')).toBe('beginner');
		expect(targetDifficultyFor('a2')).toBe('beginner');
		expect(targetDifficultyFor('B1')).toBe('intermediate');
		expect(targetDifficultyFor('B2')).toBe('intermediate');
		expect(targetDifficultyFor('C1')).toBe('advanced');
		expect(targetDifficultyFor('C2')).toBe('advanced');
	});
	it('exact match first, then the nearest easier one, then an unlabelled one, never harder', () => {
		expect(pickFirstLesson([card('adv', 'C1'), card('mid', 'B1'), card('easy', 'A1')], 'intermediate')?.id).toBe('mid');
		expect(pickFirstLesson([card('adv', 'C1'), card('easy', 'A1')], 'intermediate')?.id).toBe('easy');
		expect(pickFirstLesson([card('adv', 'C1'), card('mid', 'B2')], 'beginner')).toBeNull();
		expect(pickFirstLesson([card('adv', 'C1'), card('none', '')], 'beginner')?.id).toBe('none');
		expect(pickFirstLesson([], 'beginner')).toBeNull();
		expect(pickFirstLesson([card('b', 'A1')], 'weird')?.id).toBe('b'); // unknown target counts as beginner
	});
});

describe('pickFirstLessonFromCatalog (StepFirstActivity._loadLesson over all.json)', () => {
	const c = (id: string, owner: string, difficulty: string, language = 'Hindi') => ({ id, owner, difficulty, language }) as LessonCard;
	const code = (l: string) => (l === 'Hindi' ? 'hi' : l === 'Turkish' ? 'tr' : 'fr');
	it('tries course videos, guided, beginner books, then native; podcasts are not a source', () => {
		const cards = [c('pod', 'system_podcast', 'Beginner'), c('nat', 'system_native', 'Beginner'), c('gui', 'system', 'Beginner'), c('course', 'system_course', 'Beginner')];
		expect(pickFirstLessonFromCatalog(cards, 'hi', 'beginner', code)?.id).toBe('course');
		expect(pickFirstLessonFromCatalog(cards.filter((x) => x.id !== 'course'), 'hi', 'beginner', code)?.id).toBe('gui');
		expect(pickFirstLessonFromCatalog([c('pod', 'system_podcast', 'Beginner'), c('nat', 'system_native', 'Beginner')], 'hi', 'beginner', code)?.id).toBe('nat');
		expect(pickFirstLessonFromCatalog([c('pod', 'system_podcast', 'Beginner')], 'hi', 'beginner', code)).toBeNull();
	});
	it('keeps only the learner level and language; finds lessons that are past the first twelve of a section', () => {
		const filler = Array.from({ length: 30 }, (_, i) => c(`b${i}`, 'system', 'Beginner', 'Hindi'));
		const cards = [...filler, c('adv', 'system', 'Advanced'), c('fr_adv', 'system', 'Advanced', 'French')];
		expect(pickFirstLessonFromCatalog(cards, 'hi', 'advanced', code)?.id).toBe('adv');
		expect(pickFirstLessonFromCatalog(cards, 'hi', 'intermediate', code)).toBeNull();
	});
	it('reads only the first 50 lessons of a source list', () => {
		const cards = [...Array.from({ length: 50 }, (_, i) => c(`b${i}`, 'system', 'Beginner', 'Turkish')), c('late_adv', 'system', 'Advanced', 'Turkish')];
		expect(pickFirstLessonFromCatalog(cards, 'tr', 'advanced', code)).toBeNull();
	});
});
