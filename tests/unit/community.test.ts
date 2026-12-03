import { languageFlag } from '../../src/lib/domain/flags';
import { describe, expect, it } from 'vitest';
import { newForumPost, parseForumComment, parseForumPost, timeAgo, visiblePosts } from '../../src/lib/domain/community';
import { PERSON_FIELDS, filterPeople, toPersonCard } from '../../src/lib/domain/people';

describe('forum models', () => {
	it('ForumPost.fromMap defaults, https photo only, timestamps', () => {
		const now = new Date('2026-03-01T00:00:00Z');
		const p = parseForumPost('p1', { authorId: 'a', authorPhoto: 'http://x/p.png', content: 'Hi', likes: 3.9, createdAt: { seconds: 1767225600, nanoseconds: 0 } }, now);
		expect(p).toMatchObject({ id: 'p1', authorId: 'a', authorName: 'Anonymous', authorPhoto: null, language: 'en', likes: 3, commentCount: 0, tags: [] });
		expect(p.createdAt.toISOString()).toBe('2026-01-01T00:00:00.000Z');
		expect(parseForumPost('p2', {}, now).createdAt).toBe(now);
		expect(parseForumComment('c1', { authorId: 'a', content: 'x' })).toMatchObject({ authorName: 'User', authorPhoto: '' });
	});
	it('a new post has the ForumPost.toMap fields', () => {
		const d = newForumPost({ id: 'x', uid: 'u1', displayName: '  ', photoUrl: null, content: '  How do you say hi?  ', language: 'fr' });
		expect(d).toEqual({ authorId: 'u1', authorName: 'User', authorPhoto: null, content: 'How do you say hi?', language: 'fr', audioUrl: null, imageUrls: [], likes: 0, commentCount: 0, createdAt: { $serverTimestamp: true }, tags: [] });
	});
	it('blocked authors are hidden; time ago', () => {
		const mk = (id: string, a: string) => parseForumPost(id, { authorId: a });
		expect(visiblePosts([mk('1', 'a'), mk('2', 'b')], ['b']).map((p) => p.id)).toEqual(['1']);
		const now = new Date('2026-03-10T12:00:00Z');
		expect([30, 300, 7200, 3 * 86400].map((s) => timeAgo(new Date(now.getTime() - s * 1000), now))).toEqual(['now', '5m', '2h', '3d']);
	});
});

describe('people', () => {
	const card = (id: string, o: Record<string, unknown>) => toPersonCard(id, { displayName: id, ...o });
	it('cards keep only public fields (never email, birth date or location)', () => {
		const c = toPersonCard('u', { displayName: 'A', email: 'a@b.c', birthDate: '1990', location: { lat: 1 }, city: 'X', countryCode: 'FR', gender: 'female', references: [{}, {}], isOnline: true, bio: 'b'.repeat(500), photoUrl: 'https://x/p.png' });
		expect(Object.keys(c).sort()).toEqual(['id', 'displayName', 'photoUrl', 'bio', 'nativeLanguage', 'additionalNativeLanguages', 'targetLanguages', 'languageLevels', 'topics', 'isOnline', 'referenceCount', 'gender', 'isPremium', 'streakDays', 'isNew'].sort());
		expect(JSON.stringify(c)).not.toMatch(/a@b\.c|1990|lat|FR/);
		expect(c).toMatchObject({ referenceCount: 2, isOnline: true });
		expect(c.bio).toHaveLength(280);
		expect(PERSON_FIELDS).toContain('references');
	});
	it('streak, premium and new (joined within 7 days, UserModel.isNewUser)', () => {
		const now = Date.UTC(2026, 11, 10);
		const at = (days: number) => ({ seconds: (now - days * 86_400_000) / 1000, nanoseconds: 0 });
		expect(toPersonCard('u', { createdAt: at(3), streakDays: 4, isPremium: true }, now)).toMatchObject({ isNew: true, streakDays: 4, isPremium: true });
		expect(toPersonCard('u', { createdAt: at(8) }, now)).toMatchObject({ isNew: false, streakDays: 0, isPremium: false });
		expect(toPersonCard('u', { createdAt: new Date(now - 86_400_000).toISOString() }, now).isNew).toBe(true);
		expect(toPersonCard('u', {}, now).isNew).toBe(false);
	});
	it('language flags follow LanguageHelper.getFlagEmoji', () => {
		expect(languageFlag('fr')).toBe('🇫🇷');
		expect(languageFlag('French')).toBe('🇫🇷');
		expect(languageFlag('en')).toBe('🇬🇧');
		expect(languageFlag('zz')).toBe('🌍');
	});
	it('the filters of _applyFilters', () => {
		const people = [
			card('a', { nativeLanguage: 'FR', targetLanguages: ['en'], isOnline: true, topics: ['Travel'], references: [{}], gender: 'female' }),
			card('b', { nativeLanguage: 'de', targetLanguages: ['fr'], topics: ['food'] }),
			card('c', { nativeLanguage: 'es', additionalNativeLanguages: ['Fr'], gender: 'male' }),
			card('d', { nativeLanguage: 'es', targetLanguages: ['it'] })
		];
		const f = { languageCode: 'fr', genderPreference: 'any', onlineOnly: false, hasReviews: false, topic: null as string | null };
		expect(filterPeople(people, f).map((p) => p.id)).toEqual(['a', 'b', 'c']);
		expect(filterPeople(people, { ...f, genderPreference: 'female' }).map((p) => p.id)).toEqual(['a']);
		expect(filterPeople(people, { ...f, onlineOnly: true }).map((p) => p.id)).toEqual(['a']);
		expect(filterPeople(people, { ...f, hasReviews: true }).map((p) => p.id)).toEqual(['a']);
		expect(filterPeople(people, { ...f, topic: 'TRAVEL' }).map((p) => p.id)).toEqual(['a']);
	});
});
