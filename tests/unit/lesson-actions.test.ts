import { describe, expect, it } from 'vitest';
import type { LessonCard } from '../../src/lib/domain/card';
import { isCreatedByMe, isOwnLesson, menuEntries, playlistThumbnail, publishBlocked, viewToLessonDoc } from '../../src/lib/domain/lesson-actions';
import type { LessonView } from '../../src/lib/domain/lesson-view';

const card = (over: Partial<LessonCard> = {}) => ({ id: 'a', owner: 'u1', imageUrl: null, ...over }) as LessonCard;
const labels = (c: LessonCard, uid: string | null) => menuEntries(c, uid).map((e) => e.label);

describe('lesson options menu', () => {
	it('the owner gets Publish, Favorite, Playlist, Share, Delete in Flutter\'s order', () => {
		expect(labels(card(), 'u1')).toEqual(['Publish', 'Favorite', 'Playlist', 'Share', 'Delete']);
		expect(menuEntries(card(), 'u1').map((e) => e.action)).toEqual(['publish', 'favorite', 'playlist', 'share', 'delete']);
	});
	it('labels follow the lesson state: Unpublish and Unfavorite', () => {
		expect(labels(card({ isPublic: true, isFavorite: true }), 'u1')).toEqual(['Unpublish', 'Unfavorite', 'Playlist', 'Share', 'Delete']);
	});
	it('somebody else\'s lesson (catalog or community) is Save & Copy, with no publish or delete', () => {
		expect(labels(card({ owner: 'system_course' }), 'u1')).toEqual(['Save & Copy', 'Playlist', 'Share']);
	});
	it('guests only get Share', () => {
		expect(labels(card({ owner: 'system_course' }), null)).toEqual(['Share']);
		expect(labels(card(), null)).toEqual(['Share']);
	});
	it('owner and creator checks', () => {
		expect(isOwnLesson(card(), 'u1')).toBe(true);
		expect(isOwnLesson(card(), 'u2')).toBe(false);
		expect(isOwnLesson(card(), null)).toBe(false);
		expect(isCreatedByMe(card({ originalAuthorId: null }), 'u1')).toBe(true);
		expect(isCreatedByMe(card({ originalAuthorId: 'u1' }), 'u1')).toBe(true);
		expect(isCreatedByMe(card({ originalAuthorId: 'someone' }), 'u1')).toBe(false); // a saved copy: "Remove this from your library?"
	});
	it('a local video cannot be published', () => {
		expect(publishBlocked(card({ isLocal: true, type: 'video' }))).toBe(true);
		expect(publishBlocked(card({ isLocal: true, mediaKind: 'video' }))).toBe(true);
		expect(publishBlocked(card({ isLocal: false, type: 'video' }))).toBe(false);
		expect(publishBlocked(card({ isLocal: true, type: 'text', mediaKind: 'none' }))).toBe(false);
	});
	it('the playlist thumbnail is the card image, a YouTube thumbnail for yt ids, or empty', () => {
		expect(playlistThumbnail(card({ imageUrl: 'https://x/i.jpg' }))).toBe('https://x/i.jpg');
		expect(playlistThumbnail(card({ id: 'yt_abcdefghijk' }))).toBe('https://i.ytimg.com/vi/abcdefghijk/mqdefault.jpg');
		expect(playlistThumbnail(card())).toBe('');
	});
});

describe('Save & Copy of a bundled lesson', () => {
	const view: LessonView = {
		id: 'lesson_1', title: 'Hola', language: 'es', lang: 'es', dir: 'ltr', type: 'audio', difficulty: 'A1', genre: 'general', seriesTitle: 'Serie', tags: ['x'],
		imageUrl: null, mediaUrl: 'https://a/b.mp3', mediaKind: 'audio', chunks: ['Hola.', 'Adiós.'], starts: [0, 2], ends: [2, 4], durationSeconds: 4, subtitleUrl: null, description: ''
	};
	it('keeps the text, the timing and the media, and names the original author', () => {
		const doc = viewToLessonDoc(view, { uid: 'u1', originalAuthorId: 'system_course', now: new Date('2026-05-01T00:00:00Z') });
		expect(doc).toMatchObject({ userId: 'u1', originalAuthorId: 'system_course', title: 'Hola', language: 'es', type: 'audio', content: 'Hola. Adiós.', videoUrl: 'https://a/b.mp3', createdAt: '2026-05-01T00:00:00.000Z', metadata: { durationSeconds: 4 } });
		expect(doc.transcript).toEqual([{ text: 'Hola.', start: 0, end: 2 }, { text: 'Adiós.', start: 2, end: 4 }]);
		expect(doc.sentences).toEqual(['Hola.', 'Adiós.']);
	});
	it('an untimed lesson has no transcript', () => {
		expect(viewToLessonDoc({ ...view, starts: null, ends: null }, { uid: 'u1', originalAuthorId: 's', now: new Date() }).transcript).toEqual([]);
	});
});
