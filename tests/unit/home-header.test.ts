import { describe, expect, it } from 'vitest';
import { currentLevelIndex, knownWordCount, levelButtonParts, levelDetails, switchLanguageUpdate, switchLevelUpdate } from '../../src/lib/domain/home-header';
import { searchLessons } from '../../src/lib/domain/home-filters';
import { searchLanguages } from '../../src/lib/domain/language-list';

describe('levelDetails (HomeDialogs.getLevelDetails)', () => {
	it('counts towards the next milestone: 500, 1000, 2000, 4000, 8000, 16000', () => {
		expect([0, 499, 500, 999, 1000, 1999, 2000, 3999, 4000, 7999, 8000, 20000].map((n) => levelDetails(n).nextGoal)).toEqual([500, 500, 1000, 1000, 2000, 2000, 4000, 4000, 8000, 8000, 16000, 16000]);
	});
	it('progress is the share of the current band', () => {
		expect(levelDetails(250).progress).toBe(0.5);
		expect(levelDetails(1500).progress).toBe(0.5);
		expect(levelDetails(12000).progress).toBe(0.5);
		expect(levelDetails(20000).progress).toBe(1);
	});
	it('names the bands', () => {
		expect(levelDetails(0).fullLabel).toBe('A1 - Newcomer');
		expect(levelDetails(3000).nextLevel).toBe('B2');
	});
});

describe('knownWordCount', () => {
	it('counts status above zero in the language only', () => {
		const items = [{ status: 0, language: 'fr' }, { status: 1, language: 'fr' }, { status: 3, language: 'FR' }, { status: 2, language: 'es' }];
		expect(knownWordCount(items, 'fr')).toBe(2);
	});
});

describe('levels', () => {
	it('both A1 rows resolve to the first, as the Flutter list does', () => {
		expect(currentLevelIndex('a1')).toBe(0);
		expect(currentLevelIndex('B1')).toBe(3);
		expect(currentLevelIndex('B2 - Upper Intermediate')).toBe(4);
		expect(currentLevelIndex(null)).toBe(0);
	});
	it('the button shows the code and the name', () => {
		expect(levelButtonParts('b1')).toEqual({ code: 'B1', name: 'Intermediate' });
		expect(levelButtonParts(null)).toEqual({ code: 'A1', name: 'Newcomer' });
	});
});

describe('switchLanguageUpdate (AuthTargetLanguageChanged)', () => {
	const p = { currentLanguage: 'fr', targetLanguages: ['fr'], languageLevels: { FR: 'B1' } };
	it('adds a new language to the targets and starts it at A1', () => {
		expect(switchLanguageUpdate(p, 'ES')).toEqual({ currentLanguage: 'es', targetLanguages: ['fr', 'es'], languageLevels: { fr: 'B1', es: 'A1' } });
	});
	it('keeps the level of a known language and does not duplicate the target', () => {
		expect(switchLanguageUpdate({ ...p, targetLanguages: ['fr', 'es'], languageLevels: { fr: 'B1', es: 'C1' } }, 'es')).toEqual({ currentLanguage: 'es', targetLanguages: ['fr', 'es'] });
	});
});

describe('switchLevelUpdate (AuthLanguageLevelChanged)', () => {
	const p = { currentLanguage: 'FR', targetLanguages: ['fr'], languageLevels: { FR: 'B1', es: 'A2' } };
	it('writes the level under the lower-cased current language, lower-casing the other keys', () => {
		expect(switchLevelUpdate(p, 'B2 - Upper Intermediate')).toEqual({ languageLevels: { fr: 'B2', es: 'A2' } });
	});
	it('sends A1 as a1, as the sheet does', () => {
		expect(switchLevelUpdate(p, 'a1')).toEqual({ languageLevels: { fr: 'a1', es: 'A2' } });
	});
});

describe('language search', () => {
	it('matches the name or the code and leaves the native language out', () => {
		expect(searchLanguages('fren').map(([c]) => c)).toContain('fr');
		expect(searchLanguages('fr').map(([c]) => c)).toContain('fr');
		expect(searchLanguages('', 'en').map(([c]) => c)).not.toContain('en');
		expect(searchLanguages('zzzz')).toEqual([]);
	});
});

describe('searchLessons', () => {
	const card = (id: string, title: string, genre = '', tags: string[] = []) => ({ id, title, genre, tags, seriesTitle: null }) as never;
	it('needs every word in the title, genre or tags', () => {
		const l = [card('1', 'The Tall Man', 'fiction'), card('2', 'Le petit chat', 'vlog', ['animals'])];
		expect(searchLessons(l, 'tall').map((c) => c.id)).toEqual(['1']);
		expect(searchLessons(l, 'chat animals').map((c) => c.id)).toEqual(['2']);
		expect(searchLessons(l, '  ')).toEqual([]);
	});
});
