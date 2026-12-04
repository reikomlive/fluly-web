// PeopleScreen: the community list and its filters (screens/people/people_screen.dart _applyFilters, PeopleService.getCommunityUsers).
// Only fields that are public on a profile are used. `gender` is read for the practice partner filter only and is never displayed;
// location, email and birth date are never read.
type Raw = Record<string, unknown>;

export interface PersonCard {
	id: string;
	displayName: string;
	photoUrl: string | null;
	bio: string;
	nativeLanguage: string;
	/** The language they are focusing on (`currentLanguage`). */
	currentLanguage: string;
	additionalNativeLanguages: string[];
	targetLanguages: string[];
	languageLevels: Record<string, string>;
	topics: string[];
	isOnline: boolean;
	referenceCount: number;
	gender: string;
	isPremium: boolean;
	streakDays: number;
	/** Lessons finished (the activity signal of RecommendationEngine). */
	lessonsCompleted: number;
	/** Joined within the last 7 days (UserModel.isNewUser). */
	isNew: boolean;
}

export const PERSON_FIELDS = ['displayName', 'photoUrl', 'bio', 'nativeLanguage', 'currentLanguage', 'additionalNativeLanguages', 'targetLanguages', 'languageLevels', 'topics', 'isOnline', 'references', 'gender', 'isPremium', 'streakDays', 'lessonsCompleted', 'createdAt'] as const;

const strs = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : []);
export function joinedAt(v: unknown): number | null {
	if (v && typeof v === 'object' && typeof (v as { seconds?: unknown }).seconds === 'number') return (v as { seconds: number }).seconds * 1000;
	if (typeof v === 'string' || typeof v === 'number') {
		const t = new Date(v).getTime();
		return Number.isNaN(t) ? null : t;
	}
	return null;
}

/** UserModel.isNewUser: joined within the last 7 days. */
export const isNewUser = (createdAt: unknown, now = Date.now()): boolean => ((t) => t !== null && now - t <= 7 * 86_400_000)(joinedAt(createdAt));

export function toPersonCard(id: string, d: Raw, now = Date.now()): PersonCard {
	const levels: Record<string, string> = {};
	if (d.languageLevels && typeof d.languageLevels === 'object') for (const [k, v] of Object.entries(d.languageLevels as object)) levels[k] = String(v);
	return {
		id,
		displayName: typeof d.displayName === 'string' ? d.displayName : '',
		photoUrl: typeof d.photoUrl === 'string' && /^https:\/\//i.test(d.photoUrl) ? d.photoUrl : null,
		bio: typeof d.bio === 'string' ? d.bio.slice(0, 280) : '',
		nativeLanguage: typeof d.nativeLanguage === 'string' ? d.nativeLanguage : '',
		currentLanguage: typeof d.currentLanguage === 'string' ? d.currentLanguage : '',
		additionalNativeLanguages: strs(d.additionalNativeLanguages),
		targetLanguages: strs(d.targetLanguages),
		languageLevels: levels,
		topics: strs(d.topics),
		isOnline: d.isOnline === true,
		referenceCount: Array.isArray(d.references) ? d.references.length : 0,
		gender: typeof d.gender === 'string' ? d.gender : '',
		isPremium: d.isPremium === true,
		streakDays: typeof d.streakDays === 'number' && d.streakDays > 0 ? Math.floor(d.streakDays) : 0,
		lessonsCompleted: typeof d.lessonsCompleted === 'number' && d.lessonsCompleted > 0 ? d.lessonsCompleted : 0,
		isNew: isNewUser(d.createdAt, now)
	};
}

export interface PeopleFilters {
	languageCode: string;
	genderPreference: string;
	onlineOnly: boolean;
	hasReviews: boolean;
	topic: string | null;
}

/** Native or learning the chosen language, the gender preference, online, reviews and topic (case insensitive). */
export function filterPeople(people: PersonCard[], f: PeopleFilters): PersonCard[] {
	const code = f.languageCode.toLowerCase();
	return people.filter((u) => {
		const matches = u.nativeLanguage.toLowerCase() === code || u.additionalNativeLanguages.some((l) => l.toLowerCase() === code) || u.targetLanguages.some((l) => l.toLowerCase() === code);
		if (!matches) return false;
		if (f.genderPreference !== 'any' && u.gender !== f.genderPreference) return false;
		if (f.onlineOnly && !u.isOnline) return false;
		if (f.hasReviews && u.referenceCount === 0) return false;
		if (f.topic !== null && !u.topics.some((t) => t.toLowerCase() === f.topic!.toLowerCase())) return false;
		return true;
	});
}

export const PEOPLE_PAGE_SIZE = 15;

/** What RecommendationEngine reads of the signed-in person. */
export interface PartnerSeeker {
	uid: string;
	currentLanguage: string;
	topics: string[];
	blockedUsers: readonly string[];
}

/** RecommendationEngine.calculateScore: native in what I learn +10, learning the same language +5, 2 per shared topic, 0.1 per lesson completed. */
export function partnerScore(me: PartnerSeeker, c: PersonCard): number {
	const lang = me.currentLanguage.toLowerCase();
	let score = 0;
	if ((c.nativeLanguage || 'en').toLowerCase() === lang) score += 10;
	if (c.currentLanguage.toLowerCase() === lang) score += 5;
	score += me.topics.filter((t) => c.topics.includes(t)).length * 2;
	return score + c.lessonsCompleted * 0.1;
}

export const RECOMMENDED_PARTNERS = 5;

/** InboxRecommendedPartnersSection: not me, named, not blocked, not already in a chat with me; best score first; the top 5. */
export function recommendPartners(me: PartnerSeeker, candidates: PersonCard[], chatUserIds: ReadonlySet<string>, limit = RECOMMENDED_PARTNERS): PersonCard[] {
	return candidates
		.filter((c) => c.id !== me.uid && c.displayName.trim() !== '' && !me.blockedUsers.includes(c.id) && !chatUserIds.has(c.id))
		.map((c) => ({ c, s: partnerScore(me, c) }))
		.sort((a, b) => b.s - a.s)
		.slice(0, limit)
		.map((x) => x.c);
}

/** The "Complete your profile" card shows without a photo or without a bio (blank counts as missing). */
export const profileIncomplete = (doc: Record<string, unknown>): boolean => !(typeof doc.photoUrl === 'string' && doc.photoUrl.trim() !== '') || !(typeof doc.bio === 'string' && doc.bio.trim() !== '');
