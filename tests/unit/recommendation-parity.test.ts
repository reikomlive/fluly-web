import { describe, expect, it } from 'vitest';
import { clearRecommendationCache, parseWordFrequencies, rankLessons, type RecLesson, type RecUser } from '../../src/lib/domain/recommendation';
import { parseVocabularyItem, type VocabularyItem } from '../../src/lib/domain/vocabulary';
import { uniqueVideos, videoIdentity } from '../../src/lib/domain/video-identity';
import { wordFrequencies } from '../../scripts/lib/catalog-builder';
import { loadTrustedAdaptiveLevel } from '../../src/lib/features/recommendation/signals';
import type { LessonCard } from '../../src/lib/domain/card';

const L = (id: string, difficulty: string, extra: Partial<RecLesson> = {}): RecLesson => ({
	id, title: id, genre: 'general', seriesTitle: null, tags: [], metadata: {}, difficulty, createdAt: null, text: '', ...extra
});
const user: RecUser = { currentLanguage: 'fr', languageLevels: { fr: 'A2' }, topics: [], learningGoal: null };
const known = (words: string[]) => {
	const m = new Map<string, VocabularyItem>();
	words.forEach((w) => m.set(w, parseVocabularyItem({ word: w, baseForm: w, language: 'fr', status: 4, translation: 'x' }, w)));
	return m;
};
const lessonText = (text: string) => ({ content: text }) as unknown as Parameters<typeof wordFrequencies>[0];

describe('recommendation parity with the app', () => {
	const vocab = known(['le', 'chat', 'dort', 'il', 'fait', 'beau', 'la', 'maison', 'est', 'grande', 'un', 'chien', 'mange', 'pain', 'et', 'nous', 'avons']);
	const easy = 'Le chat dort. Il fait beau. La maison est grande. Le chat dort et le chien mange.';
	const hard = 'Les considérations épistémologiques contemporaines nécessitent une réévaluation approfondie des paradigmes.';

	it('word counts from the build give the same ranking as the whole text', () => {
		const byText = rankLessons({ lessons: [L('hard', 'A2', { text: hard }), L('easy', 'A2', { text: easy })], vocab, user }).map((l) => l.id);
		clearRecommendationCache();
		const f = (t: string) => parseWordFrequencies(wordFrequencies(lessonText(t)));
		const byFreq = rankLessons({ lessons: [L('hard', 'A2', { freq: f(hard) }), L('easy', 'A2', { freq: f(easy) })], vocab, user }).map((l) => l.id);
		expect(byText).toEqual(['easy', 'hard']);
		expect(byFreq).toEqual(byText);
	});

	it('wordFrequencies counts tokens as the app does (lower case, longer than one letter) and keeps the most frequent first', () => {
		const [total, list] = wordFrequencies(lessonText('Le chat, le CHAT et a le chien.'));
		expect(total).toBe(7); // le x3, chat x2, et, chien; "a" is dropped
		expect(list.split(' ').slice(0, 4)).toEqual(['le', '3', 'chat', '2']);
		expect(parseWordFrequencies([total, list])?.counts.get('chien')).toBe(1);
		expect(parseWordFrequencies('nope')).toBeUndefined();
	});

	it('the placement level is trusted only at confidence 0.55 or more', async () => {
		const backend = (doc: Record<string, unknown> | null) => ({ getPlacementProfile: async () => doc }) as never;
		expect(await loadTrustedAdaptiveLevel(backend({ overallLevel: 'B1', overallConfidence: 0.7 }), 'u1', 'fr')).toBe('B1');
		expect(await loadTrustedAdaptiveLevel(backend({ overallLevel: 'B1', overallConfidence: 0.5 }), 'u1', 'fr')).toBeNull();
		expect(await loadTrustedAdaptiveLevel(backend(null), 'u1', 'fr')).toBeNull();
	});

	it('an inferred level moves the ranking to that level', () => {
		const lessons = [L('a2', 'A2'), L('b2', 'B2')];
		expect(rankLessons({ lessons, vocab: new Map(), user })[0].id).toBe('a2');
		expect(rankLessons({ lessons, vocab: new Map(), user, inferredLevel: 'B2' })[0].id).toBe('b2');
	});

	it('videos are listed once per YouTube video, without the excluded one', () => {
		const card = (id: string, imageUrl: string | null, type = 'video'): LessonCard =>
			({ id, imageUrl, type, mediaKind: 'video' }) as LessonCard;
		const a = card('a', 'https://i.ytimg.com/vi/AAAAAAAAAAA/hqdefault.jpg');
		const a2 = card('a2', 'https://i.ytimg.com/vi/AAAAAAAAAAA/mqdefault.jpg');
		const b = card('yt_BBBBBBBBBBB', null);
		const text = { ...card('t', null, 'text'), mediaKind: 'none' } as LessonCard;
		expect(videoIdentity(a)).toBe('youtube:aaaaaaaaaaa');
		expect(videoIdentity(b)).toBe('youtube:bbbbbbbbbbb');
		expect(uniqueVideos([a, a2, b, text]).map((c) => c.id)).toEqual(['a', 'yt_BBBBBBBBBBB']);
		expect(uniqueVideos([a, b], videoIdentity(a)).map((c) => c.id)).toEqual(['yt_BBBBBBBBBBB']);
	});
});
