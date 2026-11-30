import { describe, expect, it } from 'vitest';
import { ownCardsFromDocs, sectionOwn } from '../../src/lib/domain/own-lessons';

const doc = (id: string, over: Record<string, unknown> = {}) => ({
	id,
	data: { userId: 'u1', title: `T ${id}`, language: 'fr', type: 'text', content: 'Le chat dort. Il fait beau.', createdAt: '2026-01-01T00:00:00.000Z', isFavorite: false, isLocal: false, ...over }
});
const ids = (l: Array<{ id: string }>) => l.map((c) => c.id);

describe('My Library sections', () => {
	it('puts favourite text and ai_story in Saved Stories, favourite videos in Favorite Videos, isLocal in Imported', () => {
		const cards = ownCardsFromDocs(
			[
				doc('fav-text', { isFavorite: true }),
				doc('story', { type: 'ai_story' }),
				doc('fav-video', { type: 'video', videoUrl: 'https://youtu.be/abc', isFavorite: true }),
				doc('video-by-url', { videoUrl: 'https://youtu.be/abc', isFavorite: true }),
				doc('local', { isLocal: true, isFavorite: true })
			],
			'u1'
		);
		const s = sectionOwn(cards);
		expect(ids(s.stories)).toEqual(['fav-text', 'story']);
		expect(ids(s.videos)).toEqual(['fav-video', 'video-by-url']);
		expect(ids(s.imported)).toEqual(['local']);
	});

	it('lists a cloud lesson that is neither a favourite nor an AI story under Imported (a web import must not vanish)', () => {
		const s = sectionOwn(ownCardsFromDocs([doc('imp'), doc('imp-video', { type: 'video' })], 'u1'));
		expect(ids(s.imported)).toEqual(['imp', 'imp-video']);
		expect(s.stories).toEqual([]);
	});

	it('cards carry the owner, the favourite and publish flags and a text sample for "% known"', () => {
		const [c] = ownCardsFromDocs([doc('a', { isPublic: true, isFavorite: true, originalAuthorId: 'u2' })], 'u1');
		expect(c).toMatchObject({ owner: 'u1', isPublic: true, isFavorite: true, originalAuthorId: 'u2', language: 'fr' });
		expect(c.text).toBe('Le chat dort. Il fait beau.');
	});
});
