// Tutor (shared_models/src/speak/tutor.dart), TutorBloc's filtering and create, TutorCard, create_tutor_profile_screen.dart validation and
// TutorCardJoinHandler (the live check and the room a tutor session runs in).
import { memberToMap, type ChatRoom } from './rooms';

type Raw = Record<string, unknown>;

export interface TimeSlot {
	startHour: number;
	startMinute: number;
	endHour: number;
	endMinute: number;
}
export interface DaySchedule {
	dayId: string;
	dayName: string;
	isDayOff: boolean;
	slots: TimeSlot[];
}
export interface Tutor {
	id: string;
	userId: string;
	name: string;
	imageUrl: string;
	description: string;
	countryOfBirth: string;
	timezone: string | null;
	isNative: boolean;
	language: string;
	level: string;
	specialties: string[];
	otherLanguages: string[];
	rating: number;
	reviews: number;
	totalHoursTaught: number;
	totalStudents: number;
	pricePerHour: number;
	currency: string;
	isVerified: boolean;
	isSuperTutor: boolean;
	isOnline: boolean;
	profileCompletion: number;
	availability: DaySchedule[];
	createdAt: number;
}

/** CreateTutorProfileScreen._levels and ._specialties; the stored values are these English words. */
export const TUTOR_LEVELS = ['Beginner', 'Intermediate', 'Advanced', 'Native'] as const;
export const TUTOR_SPECIALTIES = ['IELTS', 'Business', 'Conversation', 'Grammar', 'Kids', 'Exam Prep'] as const;
export const WEEK: ReadonlyArray<readonly [string, string]> = [
	['mon', 'Monday'],
	['tue', 'Tuesday'],
	['wed', 'Wednesday'],
	['thu', 'Thursday'],
	['fri', 'Friday'],
	['sat', 'Saturday'],
	['sun', 'Sunday']
];
export const MAX_SLOTS_PER_DAY = 3;
/** The room the tutor session runs in is `rooms/{tutor.id}`; this is its `roomType`. */
export const TUTOR_ROOM_TYPE = 'tutor_session';

const str = (v: unknown, d = ''): string => (typeof v === 'string' ? v : d);
const num = (v: unknown, d = 0): number => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
/** An int of milliseconds, or a Firestore Timestamp ({seconds}). */
function ms(v: unknown, d: number): number {
	if (typeof v === 'number') return v;
	if (v && typeof v === 'object' && typeof (v as { seconds?: unknown }).seconds === 'number') return (v as { seconds: number }).seconds * 1000;
	return d;
}

const pad = (n: number): string => String(n).padStart(2, '0');
export const slotText = (s: TimeSlot): string => `${pad(s.startHour)}:${pad(s.startMinute)}-${pad(s.endHour)}:${pad(s.endMinute)}`;
/** "09:30" for an `<input type="time">`. */
export const timeValue = (h: number, m: number): string => `${pad(h)}:${pad(m)}`;
export function parseTime(v: string): { h: number; m: number } | null {
	const x = /^(\d{1,2}):(\d{2})$/.exec(v);
	if (!x) return null;
	const h = Number(x[1]);
	const m = Number(x[2]);
	return h <= 23 && m <= 59 ? { h, m } : null;
}

function parseSlot(m: unknown): TimeSlot {
	const r = (m && typeof m === 'object' ? m : {}) as Raw;
	return { startHour: num(r.startHour, 9), startMinute: num(r.startMinute, 0), endHour: num(r.endHour, 17), endMinute: num(r.endMinute, 0) };
}
function parseDay(m: unknown): DaySchedule {
	const r = (m && typeof m === 'object' ? m : {}) as Raw;
	return { dayId: str(r.dayId, 'mon'), dayName: str(r.dayName, 'Monday'), isDayOff: r.isDayOff === true, slots: Array.isArray(r.slots) ? r.slots.map(parseSlot) : [] };
}

/** Tutor.fromMap, including the old availability map ("Mon": "9-5") which becomes 09:00-17:00 on that day. */
export function parseTutor(id: string, m: Raw, now = Date.now()): Tutor {
	let availability: DaySchedule[] = [];
	if (Array.isArray(m.availability)) availability = m.availability.map(parseDay);
	else if (m.availability && typeof m.availability === 'object') {
		availability = Object.keys(m.availability as Raw).map((k) => ({ dayId: k.toLowerCase(), dayName: k, isDayOff: false, slots: [{ startHour: 9, startMinute: 0, endHour: 17, endMinute: 0 }] }));
	}
	return {
		id,
		userId: str(m.userId),
		name: str(m.name),
		imageUrl: str(m.imageUrl),
		description: str(m.description),
		countryOfBirth: str(m.countryOfBirth),
		timezone: typeof m.timezone === 'string' ? m.timezone : null,
		isNative: m.isNative === true,
		language: str(m.language, 'English'),
		level: str(m.level, 'Native'),
		specialties: strings(m.specialties),
		otherLanguages: strings(m.otherLanguages),
		rating: num(m.rating),
		reviews: Math.trunc(num(m.reviews)),
		totalHoursTaught: Math.trunc(num(m.totalHoursTaught)),
		totalStudents: Math.trunc(num(m.totalStudents)),
		pricePerHour: num(m.pricePerHour),
		currency: str(m.currency, 'USD'),
		isVerified: m.isVerified === true,
		isSuperTutor: m.isSuperTutor === true,
		isOnline: m.isOnline === true,
		profileCompletion: num(m.profileCompletion),
		availability,
		createdAt: ms(m.createdAt, now)
	};
}

/** Tutor.toMap: the document `createTutorProfile` writes (set with merge, times as int milliseconds). */
export function tutorDoc(t: Tutor, now = Date.now()): Raw {
	return {
		id: t.id,
		userId: t.userId,
		name: t.name,
		imageUrl: t.imageUrl,
		description: t.description,
		countryOfBirth: t.countryOfBirth,
		timezone: t.timezone,
		isNative: t.isNative,
		language: t.language,
		level: t.level,
		specialties: t.specialties,
		otherLanguages: t.otherLanguages,
		rating: t.rating,
		reviews: t.reviews,
		totalHoursTaught: t.totalHoursTaught,
		totalStudents: t.totalStudents,
		pricePerHour: t.pricePerHour,
		currency: t.currency,
		isVerified: t.isVerified,
		isSuperTutor: t.isSuperTutor,
		isOnline: t.isOnline,
		profileCompletion: t.profileCompletion,
		introVideoUrl: null,
		videoThumbnailUrl: null,
		socialLinks: {},
		availability: t.availability.map((d) => ({ dayId: d.dayId, dayName: d.dayName, isDayOff: d.isDayOff, slots: d.slots.map((s) => ({ ...s })) })),
		lessons: [],
		metadata: {},
		createdAt: t.createdAt,
		lastUpdatedAt: now
	};
}

export interface TutorForm {
	name: string;
	imageUrl: string;
	country: string;
	bio: string;
	language: string;
	isNative: boolean;
	level: string;
	specialties: string[];
	availability: DaySchedule[];
	price: string;
	/** The picture failed to upload and the person chose to go on without one. */
	skipPhoto: boolean;
}
export type TutorFormError = 'name' | 'photo' | 'photo-scheme' | 'country' | 'bio' | 'price' | 'availability' | 'slot';

export const emptyWeek = (): DaySchedule[] => WEEK.map(([dayId, dayName]) => ({ dayId, dayName, isDayOff: true, slots: [] }));
export const hasAvailability = (week: DaySchedule[]): boolean => week.some((d) => !d.isDayOff && d.slots.length > 0);

/** The checks of the screen: name and country not empty, a bio of 20 or more characters, an http(s) photo link (unless skipped after a failed upload), one open time slot. */
export function validateTutorForm(f: TutorForm): Partial<Record<TutorFormError, true>> {
	const e: Partial<Record<TutorFormError, true>> = {};
	if (f.name.trim() === '') e.name = true;
	if (!f.skipPhoto || f.imageUrl.trim() !== '') {
		const u = parseUrl(f.imageUrl.trim());
		if (!u) e.photo = true;
		else if (u.protocol !== 'https:' && u.protocol !== 'http:') e['photo-scheme'] = true;
	}
	if (f.country.trim() === '') e.country = true;
	if (f.bio.length < 20) e.bio = true;
	const p = Number(f.price.trim());
	if (f.price.trim() === '' || !Number.isFinite(p) || p < 0) e.price = true;
	if (!hasAvailability(f.availability)) e.availability = true;
	if (f.availability.some((d) => !d.isDayOff && d.slots.some((s) => !slotOk(s)))) e.slot = true;
	return e;
}
function parseUrl(s: string): URL | null {
	try {
		const u = new URL(s);
		return u.host ? u : null;
	} catch {
		return null;
	}
}

/** The end must be after the start (_pickTimeSlot). */
export const slotOk = (s: TimeSlot): boolean => s.endHour * 60 + s.endMinute > s.startHour * 60 + s.startMinute;

/** CreateTutorProfileEvent -> the Tutor TutorBloc builds (new profiles start online with a 5.0 rating and 100% complete). An existing profile keeps its numbers and date. */
export function newTutor(a: { uid: string; form: TutorForm; existing?: Tutor | null; now?: number }): Tutor {
	const now = a.now ?? Date.now();
	const f = a.form;
	const old = a.existing ?? null;
	return {
		id: a.uid,
		userId: a.uid,
		name: f.name.trim(),
		imageUrl: f.skipPhoto ? '' : f.imageUrl.trim(),
		description: f.bio.trim(),
		countryOfBirth: f.country.trim(),
		timezone: old?.timezone ?? null,
		isNative: f.isNative,
		language: f.language,
		level: f.level,
		specialties: [...f.specialties],
		otherLanguages: old?.otherLanguages ?? [],
		rating: old?.rating ?? 5,
		reviews: old?.reviews ?? 0,
		totalHoursTaught: old?.totalHoursTaught ?? 0,
		totalStudents: old?.totalStudents ?? 0,
		pricePerHour: Number(f.price.trim()),
		currency: 'USD',
		isVerified: old?.isVerified ?? false,
		isSuperTutor: old?.isSuperTutor ?? false,
		isOnline: true,
		profileCompletion: 1,
		availability: f.availability.map((d) => ({ ...d, slots: d.slots.map((s) => ({ ...s })) })),
		createdAt: old?.createdAt ?? now
	};
}

export function formFromTutor(t: Tutor): TutorForm {
	return { name: t.name, imageUrl: t.imageUrl, country: t.countryOfBirth, bio: t.description, language: t.language, isNative: t.isNative, level: t.level, specialties: [...t.specialties], availability: mergeWeek(t.availability), price: String(t.pricePerHour), skipPhoto: false };
}
/** All seven days in order, with the saved ones filled in. */
export function mergeWeek(saved: DaySchedule[]): DaySchedule[] {
	return emptyWeek().map((d) => saved.find((s) => s.dayId === d.dayId) ?? d);
}

/** TutorBloc._applyFilters: my own profile always stays; the name search and the level; hosts I blocked are left out like their rooms. */
export function visibleTutors(list: Tutor[], f: { query?: string; level?: string; me?: string; blocked?: string[] }): Tutor[] {
	const q = (f.query ?? '').trim().toLowerCase();
	return list.filter((t) => {
		if (f.me && t.userId === f.me) return true;
		if (f.blocked?.includes(t.userId)) return false;
		if (q && !t.name.toLowerCase().includes(q)) return false;
		if (f.level && f.level !== 'Any' && t.level !== f.level) return false;
		return true;
	});
}

export type FeedItem = { kind: 'room'; room: ChatRoom; at: number } | { kind: 'tutor'; tutor: Tutor; at: number };
/** The All tab: rooms and tutors together, newest first (_buildMixedList). */
export function mixFeed(rooms: ChatRoom[], tutors: Tutor[]): FeedItem[] {
	const items: FeedItem[] = [...rooms.map((room) => ({ kind: 'room' as const, room, at: room.createdAt })), ...tutors.map((tutor) => ({ kind: 'tutor' as const, tutor, at: tutor.createdAt }))];
	return items.sort((a, b) => b.at - a.at);
}

/** TutorCardJoinHandler._validateRoomIsLive: the room exists, has members, the tutor is in it as host, and it is less than 24 hours old. */
export function isTutorLive(room: ChatRoom | null | undefined, tutor: Pick<Tutor, 'userId'>, now = Date.now()): boolean {
	if (!room) return false;
	if (room.members.length === 0) return false;
	if (!room.members.some((m) => m.uid === tutor.userId && m.isHost)) return false;
	return now - room.createdAt < 24 * 3600_000;
}

export interface TutorCardModel {
	isMe: boolean;
	rating: string;
	reviews: number;
	/** null: free (a rate of 0). */
	price: string | null;
	specialties: string[];
	photo: string | null;
	online: boolean;
	cta: 'start' | 'book';
}
export function tutorCardModel(t: Tutor, me: string): TutorCardModel {
	const isMe = !!me && t.userId === me;
	return { isMe, rating: t.rating.toFixed(1), reviews: t.reviews, price: t.pricePerHour > 0 ? `$${t.pricePerHour.toFixed(2)}` : null, specialties: t.specialties.slice(0, 3), photo: /^https?:\/\//i.test(t.imageUrl.trim()) ? t.imageUrl.trim() : null, online: t.isOnline, cta: isMe ? 'start' : 'book' };
}

/** The days with open hours, as the offline sheet lists them. */
export const activeDays = (t: Pick<Tutor, 'availability'>): Array<{ dayName: string; times: string }> =>
	t.availability.filter((d) => !d.isDayOff && d.slots.length > 0).map((d) => ({ dayName: d.dayName, times: d.slots.map(slotText).join(', ') }));

/** TutorCardJoinHandler._createRoomWrapper + _syncWithFirestore (host): the room document of a tutor session, id = the tutor's id. The code is never stored: its hash goes to private/secret. */
export function tutorRoomDoc(a: { tutor: Tutor; hostAvatarUrl: string | null; xp: number; password: string; now?: number }): Raw {
	const now = a.now ?? Date.now();
	const t = a.tutor;
	const hasCode = a.password.trim() !== '';
	return {
		id: t.id,
		hostId: t.userId,
		title: `${t.name}'s Class`,
		description: t.description,
		language: t.language,
		level: t.level,
		memberCount: 1,
		maxMembers: 10,
		isPaid: true,
		entryPrice: null,
		isPrivate: false,
		hasPassword: hasCode,
		hostName: t.name,
		hostAvatarUrl: t.imageUrl || a.hostAvatarUrl || null,
		liveKitRoomId: t.id,
		createdAt: now,
		expireAt: now + 24 * 3600_000,
		lastUpdatedAt: null,
		members: [memberToMap({ uid: t.userId, displayName: t.name, avatarUrl: t.imageUrl || a.hostAvatarUrl || null, joinedAt: now, isHost: true, xp: a.xp })],
		tags: [...t.specialties],
		roomType: TUTOR_ROOM_TYPE,
		isActive: true,
		spotlightedUserId: null,
		activeFeature: null,
		activeFeatureData: null,
		activeFeatureState: null,
		boardRequests: [],
		youtubeRequests: [],
		joinRequests: [],
		bannedUserIds: []
	};
}

/** SpeakService.reportTutor: `reports` add; `reporterId` must be me (the rules). */
export function tutorReport(tutorId: string, reporterId: string, reason: string): { targetId: string; type: 'tutor_profile'; reporterId: string; reason: string } {
	return { targetId: tutorId, type: 'tutor_profile', reporterId, reason: reason.trim() };
}
