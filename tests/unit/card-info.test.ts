import { describe, expect, it } from 'vitest';
import { cardInfo, chipTags, humanize, isInfoCard, levelOf, readMinutes, READING_WPM } from '../../src/lib/domain/card-info';
import { toCard } from '../../src/lib/domain/card';
import { mapCatalogLesson } from '../../src/lib/domain/lesson';
import type { LessonCard } from '../../src/lib/domain/card';

const card = (extra: Partial<LessonCard> = {}): LessonCard => ({
	id: 'x', title: 'T', language: 'tl', type: 'text', owner: 'system_generated', imageUrl: null, difficulty: 'A1', genre: 'daily_life', seriesId: 'system_generated_A1',
	seriesTitle: 'Guided Lessons · A1', seriesIndex: 1, tags: ['neighbor', 'introduction', 'greeting'], durationSeconds: null, createdAt: null, createdAtKind: 'missing',
	mediaKind: 'none', preview: 'Introducing yourself to a new neighbor', previewKind: 'topic', ...extra
});

describe('card info', () => {
	it('level: CEFR code with its band, or the band word', () => {
		expect(levelOf('A1')).toEqual({ code: 'A1', band: 'Beginner' });
		expect(levelOf('a2')).toEqual({ code: 'A2', band: 'Beginner' });
		expect(levelOf('B1').band).toBe('Intermediate');
		expect(levelOf('B2').band).toBe('Intermediate');
		expect(levelOf('C1').band).toBe('Advanced');
		expect(levelOf('C2')).toEqual({ code: 'C2', band: 'Advanced' });
		expect(levelOf('intermediate')).toEqual({ code: null, band: 'Intermediate' });
		expect(levelOf('Beginner').band).toBe('Beginner');
		expect(levelOf('')).toEqual({ code: null, band: null });
	});
	it('humanises genre keys and tags', () => {
		expect(humanize('daily_life')).toBe('Daily life');
		expect(humanize('short-story')).toBe('Short story');
		expect(humanize('  TRAVEL ')).toBe('Travel');
		expect(humanize('')).toBe('');
	});
	it('tags: at most three, no repeats, never the genre again', () => {
		expect(chipTags(['neighbor', 'Neighbor', 'travel', 'greeting', 'food'], 'travel')).toEqual(['Neighbor', 'Greeting', 'Food']);
		expect(chipTags(['daily_life', 'home'], 'daily_life')).toEqual(['Home']);
		expect(chipTags([], 'x')).toEqual([]);
	});
	it('reading time: whole minutes at one documented speed, at least one, none without words', () => {
		expect(READING_WPM).toBe(150);
		expect(readMinutes(150)).toBe(1);
		expect(readMinutes(30)).toBe(1);
		expect(readMinutes(600)).toBe(4);
		expect(readMinutes(0)).toBeNull();
		expect(readMinutes(undefined)).toBeNull();
	});
	it('info card: a text card with only the topic (or nothing) as preview; real text keeps the text card', () => {
		expect(isInfoCard(card())).toBe(true);
		expect(isInfoCard(card({ preview: undefined, previewKind: undefined }))).toBe(true);
		expect(isInfoCard(card({ preview: 'Ang pusa ay natutulog.', previewKind: undefined }))).toBe(false);
		expect(isInfoCard(card({ text: 'Ang pusa ay natutulog.' }))).toBe(false);
	});
	it('maps a card to what it shows, without ids or metadata', () => {
		const info = cardInfo(card({ words: 300 }));
		expect(info).toEqual({ topic: 'Introducing yourself to a new neighbor', code: 'A1', band: 'Beginner', genre: 'Daily life', tags: ['Neighbor', 'Introduction', 'Greeting'], words: 300, minutes: 2, part: 1 });
		expect(cardInfo(card({ seriesId: null, seriesIndex: null })).part).toBeNull();
		expect(cardInfo(card()).words).toBeNull();
	});
	it('toCard marks a topic-only preview, and keeps real text unmarked', () => {
		const base = { id: 'a', userId: 'system_generated', title: 'T', language: 'tl', type: 'text', difficulty: 'A1', genre: 'daily_life', tags: [] };
		const topic = mapCatalogLesson({ ...base, metadata: { topic: 'Planning a party' } }, 'tl', 'system_generated')!;
		expect(toCard(topic, 'system_generated')).toMatchObject({ preview: 'Planning a party', previewKind: 'topic' });
		const real = mapCatalogLesson({ ...base, content: 'Ang pusa ay natutulog.', metadata: { topic: 'Planning a party' } }, 'tl', 'system_generated')!;
		const c = toCard(real, 'system_generated');
		expect(c.preview).toBe('Ang pusa ay natutulog.');
		expect(c.previewKind).toBeUndefined();
	});
});
