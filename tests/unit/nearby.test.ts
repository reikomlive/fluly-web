import { describe, expect, it } from 'vitest';
import { boundingBox, coarseCenter, countryCards, geoOf, inBox, inBoxCards, mergeById, nearbyPeople, snapPoint, type NearbySource, type UserDoc } from '../../src/lib/domain/nearby';
import { buildProfileUpdate } from '../../src/lib/domain/profile';
import { splitProfileFields } from '../../src/lib/domain/profile-privacy';
import { COUNTRIES, countryByCode, flagOf } from '../../src/lib/domain/countries';
import { newLessonComment, parseLessonComment } from '../../src/lib/domain/community';

const gp = (lat: number, lng: number) => ({ latitude: lat, longitude: lng });
const user = (id: string, extra: Record<string, unknown> = {}): UserDoc => ({ id, data: { displayName: id, nativeLanguage: 'en', targetLanguages: ['fr'], ...extra } });

describe('positions', () => {
	it('reads GeoPoints in the three shapes and rejects anything out of range', () => {
		expect(geoOf(gp(1, 2))).toEqual({ lat: 1, lng: 2 });
		expect(geoOf({ _lat: 3, _long: 4 })).toEqual({ lat: 3, lng: 4 });
		expect(geoOf({ lat: 5, lng: 6 })).toEqual({ lat: 5, lng: 6 });
		expect(geoOf(gp(91, 0))).toBeNull();
		expect(geoOf(gp(0, 181))).toBeNull();
		expect(geoOf('x')).toBeNull();
		expect(geoOf(null)).toBeNull();
	});

	it('the centre is the public coarse position; a private or legacy exact position is snapped before use, never used as it is', () => {
		expect(coarseCenter({ coarseLocation: gp(33.6, -7.6) })).toEqual({ lat: 33.6, lng: -7.6 });
		expect(coarseCenter({ location: gp(33.5731, -7.5898) })).toEqual({ lat: 33.6, lng: -7.6 });
		expect(coarseCenter({ coarseLocation: gp(33.6, -7.6), location: gp(10, 10) })).toEqual({ lat: 33.6, lng: -7.6 });
		expect(coarseCenter({})).toBeNull();
		expect(snapPoint({ lat: 48.8566, lng: 2.3522 })).toEqual({ lat: 48.8, lng: 2.4 });
	});

	it('the box is 300 km: a latitude delta of 2.7 degrees, a wider longitude delta away from the equator, clamped at the poles', () => {
		const b = boundingBox({ lat: 0, lng: 0 });
		expect(b.maxLat - b.minLat).toBeCloseTo(2 * (300 / 111), 6);
		expect(b.maxLng - b.minLng).toBeCloseTo(2 * (300 / 111), 6);
		const north = boundingBox({ lat: 60, lng: 10 });
		expect(north.maxLng - north.minLng).toBeCloseTo(2 * (300 / 111 / 0.5), 3);
		const pole = boundingBox({ lat: 89.9, lng: 0 });
		expect(pole.maxLat).toBe(90);
		expect(Number.isFinite(pole.maxLng)).toBe(true);
		expect(inBox({ lat: 1, lng: 1 }, b)).toBe(true);
		expect(inBox({ lat: 5, lng: 0 }, b)).toBe(false);
		expect(inBox({ lat: 0, lng: 5 }, b)).toBe(false);
	});
});

describe('selecting people', () => {
	const box = boundingBox({ lat: 33.6, lng: -7.6 });
	it('the box keeps people inside it, never me or a blocked person, and returns cards without any position', () => {
		const docs = [user('in', { coarseLocation: gp(33.8, -7.4), email: 'secret@example.com' }), user('far', { coarseLocation: gp(33.8, 20) }), user('me', { coarseLocation: gp(33.6, -7.6) }), user('bad', { coarseLocation: gp(33.6, -7.6) }), user('none')];
		const cards = inBoxCards(docs, 'coarseLocation', box, 'me', ['bad']);
		expect(cards.map((c) => c.id)).toEqual(['in']);
		const text = JSON.stringify(cards);
		for (const forbidden of ['latitude', 'longitude', 'coarseLocation', 'location', '33.8', 'secret@example.com', 'email']) expect(text).not.toContain(forbidden);
	});

	it('the country fallback drops people with no position at all (PeopleScreen: coarseLocation ?? location != null)', () => {
		const docs = [user('a', { countryCode: 'MA', coarseLocation: gp(34, -6) }), user('b', { countryCode: 'MA', location: gp(34.123, -6.456) }), user('c', { countryCode: 'MA' }), user('me', { countryCode: 'MA', coarseLocation: gp(34, -6) })];
		expect(countryCards(docs, 'me', []).map((c) => c.id)).toEqual(['a', 'b']);
	});

	it('merges the coarse and the legacy results without duplicates', () => {
		const a = inBoxCards([user('x', { coarseLocation: gp(33.6, -7.6) })], 'coarseLocation', box, 'me', []);
		const b = inBoxCards([user('x', { location: gp(33.6, -7.6) }), user('y', { location: gp(33.7, -7.5) })], 'location', box, 'me', []);
		expect(mergeById([a, b]).map((c) => c.id)).toEqual(['x', 'y']);
	});
});

describe('nearbyPeople', () => {
	const all = [user('near', { coarseLocation: gp(33.8, -7.4), countryCode: 'MA' }), user('legacy', { location: gp(33.55, -7.62), countryCode: 'MA' }), user('rabat', { coarseLocation: gp(34.0, -6.8), countryCode: 'MA' }), user('paris', { coarseLocation: gp(48.8, 2.4), countryCode: 'FR' })];
	const calls: string[] = [];
	const src: NearbySource = {
		async box(field, b) {
			calls.push(`box:${field}`);
			return all.filter((d) => d.data[field] && (geoOf(d.data[field])!.lat >= b.minLat && geoOf(d.data[field])!.lat <= b.maxLat));
		},
		async country(code) {
			calls.push(`country:${code}`);
			return all.filter((d) => d.data.countryCode === code);
		}
	};
	const q = { me: 'me', blocked: [] as string[] };

	it('queries the coarse and the legacy field and merges them', async () => {
		calls.length = 0;
		const r = await nearbyPeople({ ...q, center: { lat: 33.6, lng: -7.6 }, countryCode: 'MA' }, src);
		expect(r.map((c) => c.id).sort()).toEqual(['legacy', 'near', 'rabat']);
		expect(calls).toEqual(['box:coarseLocation', 'box:location']);
	});

	it('falls back to the country when nobody is in the box, and to nothing when the person has neither a position nor a country', async () => {
		calls.length = 0;
		const r = await nearbyPeople({ ...q, center: { lat: -40, lng: 100 }, countryCode: 'FR' }, src);
		expect(r.map((c) => c.id)).toEqual(['paris']);
		expect(calls).toEqual(['box:coarseLocation', 'box:location', 'country:FR']);
		calls.length = 0;
		expect(await nearbyPeople({ ...q, center: null, countryCode: null }, src)).toEqual([]);
		expect(calls).toEqual([]);
		expect((await nearbyPeople({ ...q, center: null, countryCode: 'MA' }, src)).length).toBe(3);
	});

	it('an error in either read is swallowed (Flutter returns an empty list)', async () => {
		const bad: NearbySource = { box: async () => Promise.reject(new Error('x')), country: async () => Promise.reject(new Error('y')) };
		expect(await nearbyPeople({ ...q, center: { lat: 0, lng: 0 }, countryCode: 'MA' }, bad)).toEqual([]);
	});
});

describe('storing a location', () => {
	it('a position in a profile edit is snapped before it is written: the private position is never more precise than the public grid', () => {
		const update = buildProfileUpdate({ location: { lat: 33.57311, lng: -7.58984 } });
		expect(update.location).toEqual({ $geo: { lat: 33.6, lng: -7.6 } });
		const s = splitProfileFields(update);
		expect(s.private.location).toEqual({ $geo: { lat: 33.6, lng: -7.6 } });
		expect(s.public.coarseLocation).toEqual({ $geo: { lat: 33.6, lng: -7.6 } });
		expect(JSON.stringify(s)).not.toContain('33.57');
		expect(JSON.stringify(s)).not.toContain('7.58');
	});
	it('removing the location clears both copies', () => {
		const s = splitProfileFields(buildProfileUpdate({ location: null }));
		expect(s.private.location).toBeNull();
		expect(s.public.coarseLocation).toBeNull();
		expect(buildProfileUpdate({ bio: 'x' })).not.toHaveProperty('location');
	});
});

describe('countries', () => {
	it('has the 193 countries of the picker with capitals and flags', () => {
		expect(COUNTRIES.length).toBe(193);
		expect(countryByCode('ma')).toMatchObject({ code: 'MA', name: 'Morocco', capital: [34.0253, -6.8361] });
		expect(COUNTRIES.every((c) => c.capital !== null)).toBe(true);
		expect(flagOf('MA')).toBe('\u{1F1F2}\u{1F1E6}');
		expect(flagOf('')).toBe('');
	});
});

describe('lesson comments', () => {
	it('parses a comment (text, Anonymous when no name, https photos only) and builds the one the backend writes', () => {
		const c = parseLessonComment('c1', { authorId: 'u', text: 'hola', authorPhoto: 'http://x/y.png', createdAt: { seconds: 1700000000, nanoseconds: 0 } });
		expect(c).toMatchObject({ id: 'c1', authorName: 'Anonymous', text: 'hola', authorPhoto: null });
		expect(c.createdAt.getTime()).toBe(1700000000000);
		expect(newLessonComment({ uid: 'u1', displayName: '  ', photoUrl: null, text: '  hi  ' })).toEqual({ authorId: 'u1', authorName: 'User', authorPhoto: null, text: 'hi' });
		expect(newLessonComment({ uid: 'u1', displayName: 'Ana', photoUrl: 'https://p', text: 'x'.repeat(2000) }).text.length).toBe(1000);
	});
});
