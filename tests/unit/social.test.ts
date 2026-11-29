import { describe, expect, it } from 'vitest';
import { greeting, languageQuery, leagueFromXp, leagueQuery, rankCandidates, recommendationReason, recommendationScore, resetLabel, streakStatusLabel, toPublicCard, weeklyQuests, PUBLIC_CARD_FIELDS } from '../../src/lib/domain/social';

const me = { id: 'me', currentLanguage: 'fr', nativeLanguage: 'en', topics: ['travel', 'food'], lessonsCompleted: 3 };

describe('public cards', () => {
	it('keep only whitelisted fields: no email, birth date, location or anything else, and only https photos', () => {
		const card = toPublicCard('u1', { displayName: 'Ana', email: 'a@b.c', birthDate: '1990-01-01', city: 'Lyon', country: 'FR', location: { lat: 1, lng: 2 }, photoUrl: 'http://x/p.png', xp: 12, streakDays: 3, languageLevels: { fr: 'a2' }, topics: ['a'], isPremium: true, wallet: { coins: 5 } });
		expect(Object.keys(card).sort()).toEqual(['id', ...PUBLIC_CARD_FIELDS].sort());
		expect(JSON.stringify(card)).not.toMatch(/a@b\.c|Lyon|1990|coins|lat/);
		expect(card.photoUrl).toBeNull();
		expect(toPublicCard('u2', { photoUrl: 'https://x/p.png', xp: 'bad' })).toMatchObject({ photoUrl: 'https://x/p.png', xp: 0, displayName: '' });
	});
});

describe('leagues', () => {
	it('boundaries and queries', () => {
		expect([0, 999, 1000, 2499, 2500, 4999, 5000, 9999, 10000, 24999, 25000, 1e9].map((x) => leagueFromXp(x).league)).toEqual(['bronze', 'bronze', 'silver', 'silver', 'gold', 'gold', 'platinum', 'platinum', 'diamond', 'diamond', 'obsidian', 'obsidian']);
		expect(leagueQuery(leagueFromXp(1500))).toEqual({ kind: 'league', minXp: 1000, maxXp: 2499 });
		expect(leagueQuery(leagueFromXp(30000))).toEqual({ kind: 'league', minXp: 25000, maxXp: 9999999 });
		expect(languageQuery('fr')).toEqual({ kind: 'language', language: 'fr' });
	});
});

describe('recommendations (RecommendationEngine)', () => {
	const c = (o: Partial<typeof me>) => ({ ...me, id: 'c', ...o });
	it('scores: native speaker 10, same language 5, 2 per shared topic, 0.1 per lesson', () => {
		expect(recommendationScore(me, c({ nativeLanguage: 'fr', currentLanguage: 'en', topics: [], lessonsCompleted: 0 }))).toBe(10);
		expect(recommendationScore(me, c({ nativeLanguage: 'de', currentLanguage: 'fr', topics: ['travel', 'x'], lessonsCompleted: 10 }))).toBe(5 + 2 + 1);
	});
	it('reasons and ranking (me and nameless users removed, ties keep the order)', () => {
		expect(recommendationReason(me, c({ nativeLanguage: 'fr' }))).toBe('native');
		expect(recommendationReason(me, c({ nativeLanguage: 'de', currentLanguage: 'fr' }))).toBe('learning');
		expect(recommendationReason(me, c({ nativeLanguage: 'de', currentLanguage: 'es' }))).toBe('interests');
		const card = (id: string, name: string, extra: object): ReturnType<typeof toPublicCard> => toPublicCard(id, { displayName: name, ...extra });
		const ranked = rankCandidates(me, [card('a', 'A', { currentLanguage: 'es' }), card('me', 'Me', { nativeLanguage: 'fr' }), card('b', 'B', { nativeLanguage: 'fr' }), card('n', ' ', { nativeLanguage: 'fr' }), card('d', 'D', { currentLanguage: 'es' })]);
		expect(ranked.map((u) => u.id)).toEqual(['b', 'a', 'd']);
	});
});

describe('journey texts', () => {
	it('weekly quests', () => {
		const q = weeklyQuests({ wordsThisWeek: 12, streakDays: 9, xp: 1234 });
		expect(q.map((x) => [x.id, x.current, x.total, x.xp])).toEqual([['vocabulary', 12, 60, 1], ['streak', 7, 7, 100], ['xp_milestone', 34, 100, 25]]);
	});
	it('greeting and streak label', () => {
		expect(greeting('Ana Maria Lopez', 9)).toBe('Good morning, Ana!');
		expect(greeting('Ana', 12)).toBe('Good afternoon, Ana!');
		expect(greeting('Ana', 20)).toBe('Good evening, Ana!');
		const noon = new Date(2026, 0, 5, 12, 30);
		expect(resetLabel(noon)).toBe('11h 30m left');
		expect(resetLabel(new Date(2026, 0, 5, 23, 30))).toBe('30m left');
		expect(resetLabel(new Date(2026, 0, 5, 22, 0))).toBe('2h left');
		expect(streakStatusLabel(0, false, noon)).toBe('Start your streak today!');
		expect(streakStatusLabel(4, true, noon)).toBe('🔥 4 day streak · 11h 30m left');
		expect(streakStatusLabel(4, false, noon)).toBe('Your 4 day streak is ready when you are · 11h 30m left');
	});
});
