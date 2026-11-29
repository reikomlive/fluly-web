import { describe, expect, it } from 'vitest';
import { MAX_RETRIES, RETRY_COOLDOWN_SECONDS, STORY_IDEAS, STORY_LEVELS, buildStoryLessonDoc, parseStory } from '../../src/lib/domain/story';

describe('AI story creator rules', () => {
	it('has the sheet\'s six levels and fifteen ideas, and Flutter\'s retry policy', () => {
		expect(STORY_LEVELS).toEqual(['A1', 'A2', 'B1', 'B2', 'C1', 'C2']);
		expect(STORY_IDEAS).toHaveLength(15);
		expect(RETRY_COOLDOWN_SECONDS).toBe(60);
		expect(MAX_RETRIES).toBe(2);
	});
	it('accepts only what GeminiService.generateLesson accepts', () => {
		const good = { title: 'T', content: 'C', sentences: ['a', 'b'] };
		expect(parseStory(good)).toMatchObject(good);
		expect(parseStory({ ...good, difficulty: 'B1' })?.difficulty).toBe('B1');
		for (const bad of [null, [], 'x', { ...good, title: ' ' }, { ...good, content: '' }, { ...good, sentences: [] }, { ...good, sentences: ['a', ' '] }, { ...good, sentences: 'a' }, { content: 'C', sentences: ['a'] }]) {
			expect(parseStory(bad)).toBeNull();
		}
	});
	it('builds the document LessonModel.toMap writes, with the fields the bloc forces', () => {
		const now = new Date('2026-11-29T10:00:00Z');
		const doc = buildStoryLessonDoc({ title: 'T', content: 'C', sentences: ['a'] }, { id: 'id1', userId: 'u1', language: 'fr', level: 'B1', now });
		expect(doc).toMatchObject({ id: 'id1', userId: 'u1', type: 'ai_story', isLocal: false, language: 'fr', difficulty: 'B1', createdAt: '2026-11-29T10:00:00.000Z', isPublic: false, transcript: [], progress: 0 });
		// every key of LessonModel.toMap
		expect(Object.keys(doc).sort()).toEqual(['commentCount', 'content', 'createdAt', 'difficulty', 'genre', 'id', 'imageUrl', 'isFavorite', 'isLocal', 'isPublic', 'isPublished', 'language', 'likes', 'metadata', 'originalAuthorId', 'originality', 'progress', 'sentences', 'seriesId', 'seriesIndex', 'seriesTitle', 'source', 'subtitleUrl', 'tags', 'title', 'transcript', 'type', 'userId', 'videoUrl', 'views']);
		expect(buildStoryLessonDoc({ title: 'T', content: 'C', sentences: ['a'], difficulty: 'A2' }, { id: 'x', userId: 'u', language: 'fr', level: 'B1', now }).difficulty).toBe('A2');
	});
});
