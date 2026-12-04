import { describe, expect, it } from 'vitest';
import type { LessonCard } from '../../src/lib/domain/card';
import { isCreatedByMe, isOwnLesson, menuEntries, playlistThumbnail, publishBlocked } from '../../src/lib/domain/lesson-actions';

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
