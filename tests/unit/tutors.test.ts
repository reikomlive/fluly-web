import { describe, expect, it } from 'vitest';
import { parseRoom } from '../../src/lib/domain/rooms';
import { activeDays, emptyWeek, formFromTutor, isTutorLive, mergeWeek, mixFeed, newTutor, parseTime, parseTutor, slotOk, slotText, tutorCardModel, tutorDoc, tutorReport, tutorRoomDoc, validateTutorForm, visibleTutors, type TutorForm } from '../../src/lib/domain/tutors';

const raw = (o: Record<string, unknown> = {}) => ({ userId: 'u1', name: 'Hana', imageUrl: 'https://x.test/a.jpg', description: 'Teaches French with patience and games.', language: 'French', level: 'Native', specialties: ['IELTS', 'Kids', 'Grammar', 'Business'], rating: 4.86, reviews: 12, pricePerHour: 15, isOnline: true, createdAt: 1000, availability: [{ dayId: 'mon', dayName: 'Monday', isDayOff: false, slots: [{ startHour: 9, startMinute: 0, endHour: 10, endMinute: 30 }] }, { dayId: 'tue', dayName: 'Tuesday', isDayOff: true, slots: [] }], ...o });
const form = (o: Partial<TutorForm> = {}): TutorForm => ({ name: 'Hana', imageUrl: 'https://x.test/a.jpg', country: 'France', bio: 'x'.repeat(20), language: 'French', isNative: true, level: 'Native', specialties: ['Kids'], availability: mergeWeek([{ dayId: 'mon', dayName: 'Monday', isDayOff: false, slots: [{ startHour: 9, startMinute: 0, endHour: 17, endMinute: 0 }] }]), price: '15.00', skipPhoto: false, ...o });

describe('parseTutor', () => {
	it('reads the fields with the defaults of Tutor.fromMap', () => {
		const t = parseTutor('u1', raw());
		expect(t).toMatchObject({ id: 'u1', userId: 'u1', name: 'Hana', language: 'French', rating: 4.86, reviews: 12, currency: 'USD', timezone: null, isVerified: false, createdAt: 1000 });
		expect(t.availability[0].slots[0]).toEqual({ startHour: 9, startMinute: 0, endHour: 10, endMinute: 30 });
		const d = parseTutor('x', {});
		expect(d).toMatchObject({ language: 'English', level: 'Native', rating: 0, pricePerHour: 0, availability: [] });
	});
	it('turns the old availability map into 09:00-17:00 days and reads a Timestamp createdAt', () => {
		const t = parseTutor('u', raw({ availability: { Mon: '9-5' }, createdAt: { seconds: 5 } }));
		expect(t.availability).toEqual([{ dayId: 'mon', dayName: 'Mon', isDayOff: false, slots: [{ startHour: 9, startMinute: 0, endHour: 17, endMinute: 0 }] }]);
		expect(t.createdAt).toBe(5000);
	});
});

describe('card model', () => {
	it('shows one decimal rating, the first three specialties, the price, and Start Class for my own card', () => {
		const t = parseTutor('u1', raw());
		expect(tutorCardModel(t, 'other')).toMatchObject({ isMe: false, rating: '4.9', reviews: 12, price: '$15.00', specialties: ['IELTS', 'Kids', 'Grammar'], cta: 'book', online: true, photo: 'https://x.test/a.jpg' });
		expect(tutorCardModel(t, 'u1')).toMatchObject({ isMe: true, cta: 'start' });
	});
	it('a rate of 0 is free and a non-http picture is not shown', () => {
		const t = parseTutor('u1', raw({ pricePerHour: 0, imageUrl: 'javascript:alert(1)' }));
		expect(tutorCardModel(t, '')).toMatchObject({ price: null, photo: null });
	});
	it('lists only the days with open hours', () => {
		expect(activeDays(parseTutor('u1', raw()))).toEqual([{ dayName: 'Monday', times: '09:00-10:30' }]);
		expect(slotText({ startHour: 7, startMinute: 5, endHour: 8, endMinute: 0 })).toBe('07:05-08:00');
	});
});

describe('filters and feed', () => {
	const a = parseTutor('a', raw({ userId: 'a', name: 'Anna', level: 'Beginner', createdAt: 3 }));
	const b = parseTutor('b', raw({ userId: 'b', name: 'Bob', level: 'Native', createdAt: 5 }));
	it('searches the name, filters the level, always keeps my own profile and hides blocked people', () => {
		expect(visibleTutors([a, b], { query: 'an' }).map((x) => x.id)).toEqual(['a']);
		expect(visibleTutors([a, b], { level: 'Native' }).map((x) => x.id)).toEqual(['b']);
		expect(visibleTutors([a, b], { query: 'zzz', level: 'Native', me: 'a' }).map((x) => x.id)).toEqual(['a']);
		expect(visibleTutors([a, b], { blocked: ['b'] }).map((x) => x.id)).toEqual(['a']);
		expect(visibleTutors([a, b], { level: 'Any' })).toHaveLength(2);
	});
	it('mixes rooms and tutors newest first', () => {
		const room = parseRoom('r', { createdAt: 4, title: 'R' });
		expect(mixFeed([room], [a, b]).map((x) => (x.kind === 'room' ? x.room.id : x.tutor.id))).toEqual(['b', 'r', 'a']);
	});
});

describe('isTutorLive', () => {
	const t = { userId: 'h' };
	const room = (o: Record<string, unknown> = {}) => parseRoom('h', { createdAt: Date.now() - 1000, members: [{ uid: 'h', isHost: true, joinedAt: 1 }], ...o });
	it('needs the host in the members and a room younger than 24 hours', () => {
		expect(isTutorLive(room(), t)).toBe(true);
		expect(isTutorLive(null, t)).toBe(false);
		expect(isTutorLive(room({ members: [] }), t)).toBe(false);
		expect(isTutorLive(room({ members: [{ uid: 'h', isHost: false }] }), t)).toBe(false);
		expect(isTutorLive(room({ members: [{ uid: 'x', isHost: true }] }), t)).toBe(false);
		expect(isTutorLive(room({ createdAt: Date.now() - 25 * 3600_000 }), t)).toBe(false);
	});
});

describe('profile validation', () => {
	it('accepts a complete form', () => expect(validateTutorForm(form())).toEqual({}));
	it('flags every missing piece', () => {
		const e = validateTutorForm(form({ name: ' ', country: '', bio: 'short', price: 'abc', availability: emptyWeek(), imageUrl: '' }));
		expect(Object.keys(e).sort()).toEqual(['availability', 'bio', 'country', 'name', 'photo', 'price']);
	});
	it('wants an http(s) photo link, unless skipped after a failed upload', () => {
		expect(validateTutorForm(form({ imageUrl: 'ftp://x.test/a.png' }))).toEqual({ 'photo-scheme': true });
		expect(validateTutorForm(form({ imageUrl: 'not a url' }))).toEqual({ photo: true });
		expect(validateTutorForm(form({ imageUrl: '', skipPhoto: true }))).toEqual({});
	});
	it('rejects a negative rate and a slot that ends before it starts', () => {
		expect(validateTutorForm(form({ price: '-1' })).price).toBe(true);
		expect(validateTutorForm(form({ price: '0' })).price).toBeUndefined();
		const bad = form({ availability: mergeWeek([{ dayId: 'mon', dayName: 'Monday', isDayOff: false, slots: [{ startHour: 10, startMinute: 0, endHour: 9, endMinute: 0 }] }]) });
		expect(validateTutorForm(bad).slot).toBe(true);
		expect(slotOk({ startHour: 9, startMinute: 0, endHour: 9, endMinute: 1 })).toBe(true);
		expect(slotOk({ startHour: 9, startMinute: 0, endHour: 9, endMinute: 0 })).toBe(false);
	});
	it('parses times', () => {
		expect(parseTime('09:30')).toEqual({ h: 9, m: 30 });
		expect(parseTime('25:00')).toBeNull();
		expect(parseTime('')).toBeNull();
	});
});

describe('documents', () => {
	it('a new tutor starts online, 5.0, 0 reviews, 100% complete, as TutorBloc builds it', () => {
		const t = newTutor({ uid: 'u1', form: form({ name: ' Hana ', price: '20' }), now: 7 });
		expect(t).toMatchObject({ id: 'u1', userId: 'u1', name: 'Hana', rating: 5, reviews: 0, isOnline: true, profileCompletion: 1, pricePerHour: 20, currency: 'USD', createdAt: 7, imageUrl: 'https://x.test/a.jpg', description: 'x'.repeat(20) });
		expect(newTutor({ uid: 'u1', form: form({ skipPhoto: true, imageUrl: '' }) }).imageUrl).toBe('');
	});
	it('editing keeps the rating, reviews and creation date', () => {
		const old = parseTutor('u1', raw({ rating: 4.5, reviews: 9, createdAt: 11 }));
		expect(newTutor({ uid: 'u1', form: formFromTutor(old), existing: old, now: 99 })).toMatchObject({ rating: 4.5, reviews: 9, createdAt: 11 });
	});
	it('tutorDoc writes Flutter\'s fields with times as milliseconds', () => {
		const d = tutorDoc(newTutor({ uid: 'u1', form: form(), now: 7 }), 8);
		expect(Object.keys(d).sort()).toEqual(['availability', 'countryOfBirth', 'createdAt', 'currency', 'description', 'id', 'imageUrl', 'introVideoUrl', 'isNative', 'isOnline', 'isSuperTutor', 'isVerified', 'language', 'lastUpdatedAt', 'lessons', 'level', 'metadata', 'name', 'otherLanguages', 'pricePerHour', 'profileCompletion', 'rating', 'reviews', 'socialLinks', 'specialties', 'timezone', 'totalHoursTaught', 'totalStudents', 'userId', 'videoThumbnailUrl']);
		expect(d).toMatchObject({ createdAt: 7, lastUpdatedAt: 8, lessons: [], socialLinks: {}, introVideoUrl: null });
		expect((d.availability as unknown[]).length).toBe(7);
	});
	it('the class room is rooms/{tutor id}: tutor_session, 10 places, the tutor as host, the code only as a flag', () => {
		const t = parseTutor('u1', raw({ userId: 'u1' }));
		const r = tutorRoomDoc({ tutor: t, hostAvatarUrl: null, xp: 3, password: ' 1234 ', now: 5 });
		expect(r).toMatchObject({ id: 'u1', hostId: 'u1', title: "Hana's Class", roomType: 'tutor_session', maxMembers: 10, memberCount: 1, isPaid: true, hasPassword: true, hostName: 'Hana', tags: ['IELTS', 'Kids', 'Grammar', 'Business'], createdAt: 5 });
		expect(JSON.stringify(r)).not.toContain('1234');
		expect((r.members as Array<Record<string, unknown>>)[0]).toMatchObject({ uid: 'u1', isHost: true, displayName: 'Hana', xp: 3 });
		expect(tutorRoomDoc({ tutor: t, hostAvatarUrl: null, xp: 0, password: '' }).hasPassword).toBe(false);
	});
	it('the report is the tutor_profile report', () => expect(tutorReport('t1', 'me', ' spam ')).toEqual({ targetId: 't1', type: 'tutor_profile', reporterId: 'me', reason: 'spam' }));
});
