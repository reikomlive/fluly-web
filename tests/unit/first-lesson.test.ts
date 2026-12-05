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

describe('quick start picks (landing "Get started")', () => {
	const c = (id: string, owner: string, difficulty: string, extra: Partial<LessonCard> = {}) => ({ id, owner, difficulty, language: 'French', seriesId: null, seriesIndex: null, ...extra }) as LessonCard;
	const code = () => 'fr';
	it('the level bands save the CEFR code the app maps back to the same band', async () => {
		const { START_LEVELS } = await import('../../src/lib/domain/first-lesson');
		expect(START_LEVELS.map((l) => l.code)).toEqual(['A1', 'B1', 'C1']);
		expect(START_LEVELS.map((l) => targetDifficultyFor(l.code))).toEqual(['beginner', 'intermediate', 'advanced']);
	});
	it('prefers the onboarding pick, then the nearest easier system lesson, never a person\'s own lesson, else null', async () => {
		const { pickStartLesson } = await import('../../src/lib/domain/first-lesson');
		expect(pickStartLesson([c('g', 'system', 'A1'), c('course', 'system_course', 'A1')], 'fr', 'beginner', code)?.id).toBe('course');
		expect(pickStartLesson([c('adv', 'system', 'C1'), c('easy', 'system_podcast', 'A2')], 'fr', 'intermediate', code)?.id).toBe('easy');
		expect(pickStartLesson([c('mine', 'uid123', 'A1')], 'fr', 'beginner', code)).toBeNull();
		expect(pickStartLesson([c('adv', 'system', 'C1')], 'fr', 'beginner', code)).toBeNull();
		expect(pickStartLesson([], 'fr', 'beginner', code)).toBeNull();
	});
	it('next lesson: the next episode of the series, else the following lesson of the level, never the same lesson', async () => {
		const { pickNextLesson } = await import('../../src/lib/domain/first-lesson');
		const s = (id: string, i: number) => c(id, 'system_course', 'A1', { seriesId: 'S', seriesIndex: i });
		const cur = { id: 'e1', seriesId: 'S', seriesIndex: 1 };
		expect(pickNextLesson([s('e3', 3), s('e1', 1), s('e2', 2)], cur, 'fr', 'beginner', code)?.id).toBe('e2');
		const plain = [c('a', 'system', 'A1'), c('b', 'system', 'A1'), c('c', 'system', 'A1')];
		expect(pickNextLesson(plain, { id: 'a', seriesId: null, seriesIndex: null }, 'fr', 'beginner', code)?.id).toBe('b');
		expect(pickNextLesson(plain, { id: 'c', seriesId: null, seriesIndex: null }, 'fr', 'beginner', code)?.id).toBe('a'); // the end of the list wraps to the first
		expect(pickNextLesson(plain, { id: 'zzz', seriesId: null, seriesIndex: null }, 'fr', 'beginner', code)?.id).toBe('a');
		expect(pickNextLesson([c('only', 'system', 'A1')], { id: 'only', seriesId: null, seriesIndex: null }, 'fr', 'beginner', code)).toBeNull();
	});
});
