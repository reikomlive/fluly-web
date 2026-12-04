// Profile helpers: the Firestore update map of AuthUpdateUser, the "complete your profile" rule, the keyword index,
// and the PUBLIC view of another person's document (what may be shown, which is less than the rules allow reading).
import { isNewUser } from './people';
import { levelCode } from './profile-levels';
import { geo, snap } from './profile-privacy';


/** AuthBloc._generateSearchKeywords: incremental prefixes of the name, then each word and its prefixes, de-duplicated. */
export function generateSearchKeywords(name: string): string[] {
	const keywords: string[] = [];
	const lower = name.toLowerCase();
	let current = '';
	for (const ch of lower) {
		// Dart indexes UTF-16 code units; JS iterates code points: same for BMP text, which names almost always are
		current += ch;
		keywords.push(current);
	}
	for (const word of lower.split(' ')) {
		if (word !== '' && !keywords.includes(word)) {
			keywords.push(word);
			let sub = '';
			for (const ch of word) {
				sub += ch;
				if (!keywords.includes(sub)) keywords.push(sub);
			}
		}
	}
	return [...new Set(keywords)];
}

const PLACEHOLDER_NAMES = new Set(['', 'app user', 'apple user', 'new user', 'user']);
export const hasValidDisplayName = (displayName: string) => !PLACEHOLDER_NAMES.has(displayName.trim().toLowerCase());
export const needsProfileCompletion = (displayName: string) => !hasValidDisplayName(displayName);

export interface ProfileEdit {
	displayName?: string;
	bio?: string;
	city?: string | null;
	country?: string | null;
	countryCode?: string | null;
	nativeLanguage?: string;
	targetLanguages?: string[];
	languageLevels?: Record<string, string>;
	topics?: string[];
	learningGoal?: string;
	/** A new position (null clears it). Always snapped to the 0.2 degree grid before it is written, so a precise position is never stored. */
	location?: { lat: number; lng: number } | null;
}

/**
 * The `users/{uid}` update for AuthUpdateUser: only the fields that were provided, languages lowercased, and the search
 * keywords regenerated with a new display name. Never contains a Premium field (the rules reject those).
 */
export function buildProfileUpdate(e: ProfileEdit): Record<string, unknown> {
	const u: Record<string, unknown> = {};
	if (e.displayName !== undefined) {
		u.displayName = e.displayName;
		u.searchKeywords = generateSearchKeywords(e.displayName);
	}
	if (e.bio !== undefined) u.bio = e.bio;
	if (e.city !== undefined && e.city !== null) u.city = e.city;
	if (e.country !== undefined && e.country !== null) u.country = e.country;
	if (e.countryCode !== undefined && e.countryCode !== null) u.countryCode = e.countryCode;
	if (e.nativeLanguage !== undefined) u.nativeLanguage = e.nativeLanguage.toLowerCase();
	if (e.targetLanguages !== undefined) u.targetLanguages = e.targetLanguages.map((l) => l.toLowerCase());
	if (e.languageLevels !== undefined) u.languageLevels = Object.fromEntries(Object.entries(e.languageLevels).map(([k, v]) => [k.toLowerCase(), v]));
	if (e.topics !== undefined) u.topics = e.topics;
	if (e.learningGoal !== undefined) u.learningGoal = e.learningGoal;
	if (e.location !== undefined) u.location = e.location === null ? null : geo(snap(e.location.lat), snap(e.location.lng));
	return u;
}

export interface PublicProfile {
	id: string;
	displayName: string;
	photoUrl: string | null;
	bio: string | null;
	username: string | null;
	nativeLanguage: string | null;
	targetLanguages: string[];
	languageLevels: Record<string, string>;
	topics: string[];
	xp: number;
	streakDays: number;
	followers: number;
	following: number;
	isVerified: boolean;
	/** UserModel.fullLocation as text (city, country), or null. Only the text: the stored position and the email are never copied. */
	location: string | null;
	lessonsCompleted: number;
	isOnline: boolean;
	/** Joined within the last 7 days. */
	isNew: boolean;
	references: ProfileReference[];
}

export interface ProfileReference {
	authorName: string;
	authorPhotoUrl: string | null;
	text: string;
}

export interface LanguageChip {
	kind: 'native' | 'learns';
	code: string;
	level: string | null;
}

/** The Languages section of ProfileDetailsScreen: the native chip first, then one "Learns" chip per target language with its level. */
export function languageChips(p: Pick<PublicProfile, 'nativeLanguage' | 'targetLanguages' | 'languageLevels'>): LanguageChip[] {
	const chips: LanguageChip[] = [];
	if (p.nativeLanguage) chips.push({ kind: 'native', code: p.nativeLanguage, level: null });
	for (const l of p.targetLanguages) chips.push({ kind: 'learns', code: l, level: levelCode(p.languageLevels[l]) ?? (p.languageLevels[l]?.toUpperCase() || null) });
	return chips;
}

/** UserModel.fullLocation: "city, country", else whichever exists. */
export function fullLocation(city: unknown, country: unknown): string | null {
	const c = str(city);
	const k = str(country);
	return c && k ? `${c}, ${k}` : (k ?? c);
}

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v : null);
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
const int = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? Math.trunc(v) : 0);

/**
 * What another person's profile page may show. The rules let anyone read users/{uid} (including email, city, country and
 * location), but this view whitelists only what the Flutter profile card is for. The email and the stored position (latitude, longitude, country code) are NEVER copied; the city and country text are, because the Flutter profile shows them.
 */
function references(v: unknown): ProfileReference[] {
	if (!Array.isArray(v)) return [];
	const out: ProfileReference[] = [];
	for (const r of v.slice(0, 50)) {
		if (typeof r !== 'object' || r === null) continue;
		const o = r as Record<string, unknown>;
		const photo = str(o.authorPhotoUrl);
		out.push({ authorName: str(o.authorName) ?? 'Unknown', authorPhotoUrl: photo && /^https:\/\//.test(photo) ? photo : null, text: (str(o.text) ?? '').slice(0, 1000) });
	}
	return out;
}

export function publicProfile(id: string, d: Record<string, unknown>): PublicProfile {
	const levels: Record<string, string> = {};
	if (typeof d.languageLevels === 'object' && d.languageLevels !== null) {
		for (const [k, v] of Object.entries(d.languageLevels)) if (typeof v === 'string') levels[k] = v;
	}
	return {
		id,
		displayName: str(d.displayName) ?? 'Fluly learner',
		photoUrl: str(d.photoUrl) && /^https:\/\//.test(d.photoUrl as string) ? (d.photoUrl as string) : null,
		bio: str(d.bio),
		username: str(d.username),
		nativeLanguage: str(d.nativeLanguage),
		targetLanguages: strs(d.targetLanguages),
		languageLevels: levels,
		topics: strs(d.topics).slice(0, 20),
		xp: int(d.xp),
		streakDays: int(d.streakDays),
		followers: strs(d.followers).length,
		following: strs(d.following).length,
		isVerified: d.isVerified === true,
		location: fullLocation(d.city, d.country),
		lessonsCompleted: Math.max(0, int(d.lessonsCompleted)),
		isOnline: d.isOnline === true,
		isNew: isNewUser(d.createdAt),
		references: references(d.references)
	};
}
