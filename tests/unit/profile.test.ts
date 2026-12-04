import { describe, expect, it } from 'vitest';
import { PREMIUM_FIELDS } from '../../src/lib/domain/user-profile';
import { buildProfileUpdate, fullLocation, languageChips, generateSearchKeywords, hasValidDisplayName, needsProfileCompletion, publicProfile } from '../../src/lib/domain/profile';

describe('search keywords (AuthBloc._generateSearchKeywords)', () => {
	it('prefixes of the whole name, then each word and its prefixes, without duplicates', () => {
		expect(generateSearchKeywords('Asad Drissa')).toEqual(['a', 'as', 'asa', 'asad', 'asad ', 'asad d', 'asad dr', 'asad dri', 'asad dris', 'asad driss', 'asad drissa', 'drissa', 'd', 'dr', 'dri', 'dris', 'driss']); // the word itself is added before its prefixes (Dart order)
		expect(generateSearchKeywords('Al')).toEqual(['a', 'al']);
		expect(generateSearchKeywords('')).toEqual([]);
	});
});

describe('profile completion rule', () => {
	it('placeholder names need completion', () => {
		for (const n of ['', ' ', 'New User', 'app user', 'APPLE USER', 'user']) expect(needsProfileCompletion(n)).toBe(true);
		expect(hasValidDisplayName('Ana')).toBe(true);
	});
});

describe('buildProfileUpdate (AuthUpdateUser)', () => {
	it('only provided fields, languages lowercased, keywords with the name, no Premium field', () => {
		const u = buildProfileUpdate({ displayName: 'Ana', bio: '', nativeLanguage: 'EN', targetLanguages: ['FR', 'Es'], languageLevels: { FR: 'A2' }, topics: ['music'], learningGoal: 'travel', city: null });
		expect(Object.keys(u).sort()).toEqual(['bio', 'displayName', 'languageLevels', 'learningGoal', 'nativeLanguage', 'searchKeywords', 'targetLanguages', 'topics']);
		expect(u).toMatchObject({ nativeLanguage: 'en', targetLanguages: ['fr', 'es'], languageLevels: { fr: 'A2' }, bio: '' });
		for (const f of PREMIUM_FIELDS) expect(u).not.toHaveProperty(f);
		expect(buildProfileUpdate({})).toEqual({});
	});
});

describe('publicProfile: what may be shown about someone else', () => {
	const doc = {
		displayName: 'Ana', email: 'ana@example.com', city: 'Lisbon', country: 'Portugal', countryCode: 'PT', location: { latitude: 38.7, longitude: -9.1 },
		bio: 'Hi', photoUrl: 'https://img.example/a.png', targetLanguages: ['fr'], languageLevels: { fr: 'A2' }, topics: ['music'], xp: 120, streakDays: 3,
		followers: ['a', 'b'], following: [], isVerified: true, isPremium: true, birthDate: { seconds: 1, nanoseconds: 0 }, friends: ['x'], blockedUsers: ['y']
	};
	it('never includes the email, the stored position or other private data, even though the rules allow reading them', () => {
		const p = publicProfile('u9', doc);
		const flat = JSON.stringify(p);
		for (const secret of ['ana@example.com', 'latitude', '38.7', 'email', 'countryCode', 'birthDate', 'isPremium', 'friends', 'blockedUsers']) {
			expect(flat, secret).not.toContain(secret);
		}
		expect(p).toMatchObject({ id: 'u9', displayName: 'Ana', xp: 120, streakDays: 3, followers: 2, following: 0, targetLanguages: ['fr'], languageLevels: { fr: 'A2' } });
	});
	it('shows the city and country as text (fullLocation)', () => {
		expect(publicProfile('u9', doc).location).toBe('Lisbon, Portugal');
		expect(fullLocation('Lisbon', null)).toBe('Lisbon');
		expect(fullLocation('', 'Portugal')).toBe('Portugal');
		expect(fullLocation(undefined, undefined)).toBeNull();
	});
	it('badges, lessons and references', () => {
		const now = Date.now();
		const p = publicProfile('u', { isOnline: true, createdAt: { seconds: Math.floor(now / 1000) - 3 * 86400 }, lessonsCompleted: 12, references: [{ authorName: 'Bo', authorPhotoUrl: 'http://x/p.png', text: 'Great', rating: 5 }, 'junk', { text: 'No name' }] });
		expect(p).toMatchObject({ isOnline: true, isNew: true, lessonsCompleted: 12 });
		expect(p.references).toEqual([{ authorName: 'Bo', authorPhotoUrl: null, text: 'Great' }, { authorName: 'Unknown', authorPhotoUrl: null, text: 'No name' }]);
		expect(publicProfile('u', { createdAt: { seconds: Math.floor(now / 1000) - 30 * 86400 } })).toMatchObject({ isOnline: false, isNew: false, references: [], lessonsCompleted: 0 });
	});
	it('rejects non-https photos and tolerates garbage', () => {
		expect(publicProfile('u', { photoUrl: 'javascript:alert(1)' }).photoUrl).toBeNull();
		expect(publicProfile('u', { displayName: 5, xp: 'x', topics: 'no' })).toMatchObject({ displayName: 'Fluly learner', xp: 0, topics: [] });
	});
});

describe('languageChips', () => {
	it('native first, then one Learns chip per target with an upper-case level', () => {
		expect(languageChips({ nativeLanguage: 'en', targetLanguages: ['fr', 'es'], languageLevels: { fr: 'b1' } })).toEqual([
			{ kind: 'native', code: 'en', level: null },
			{ kind: 'learns', code: 'fr', level: 'B1' },
			{ kind: 'learns', code: 'es', level: null }
		]);
		expect(languageChips({ nativeLanguage: null, targetLanguages: [], languageLevels: {} })).toEqual([]);
	});
});
