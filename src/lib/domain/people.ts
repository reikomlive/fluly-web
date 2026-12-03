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
	additionalNativeLanguages: string[];
	targetLanguages: string[];
	languageLevels: Record<string, string>;
	topics: string[];
	isOnline: boolean;
	referenceCount: number;
	gender: string;
	isPremium: boolean;
	streakDays: number;
	/** Joined within the last 7 days (UserModel.isNewUser). */
	isNew: boolean;
}

export const PERSON_FIELDS = ['displayName', 'photoUrl', 'bio', 'nativeLanguage', 'additionalNativeLanguages', 'targetLanguages', 'languageLevels', 'topics', 'isOnline', 'references', 'gender', 'isPremium', 'streakDays', 'createdAt'] as const;

const strs = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : []);
function joinedAt(v: unknown): number | null {
	if (v && typeof v === 'object' && typeof (v as { seconds?: unknown }).seconds === 'number') return (v as { seconds: number }).seconds * 1000;
	if (typeof v === 'string' || typeof v === 'number') {
		const t = new Date(v).getTime();
		return Number.isNaN(t) ? null : t;
	}
	return null;
}

export function toPersonCard(id: string, d: Raw, now = Date.now()): PersonCard {
	const levels: Record<string, string> = {};
	if (d.languageLevels && typeof d.languageLevels === 'object') for (const [k, v] of Object.entries(d.languageLevels as object)) levels[k] = String(v);
	return {
		id,
		displayName: typeof d.displayName === 'string' ? d.displayName : '',
		photoUrl: typeof d.photoUrl === 'string' && /^https:\/\//i.test(d.photoUrl) ? d.photoUrl : null,
		bio: typeof d.bio === 'string' ? d.bio.slice(0, 280) : '',
		nativeLanguage: typeof d.nativeLanguage === 'string' ? d.nativeLanguage : '',
		additionalNativeLanguages: strs(d.additionalNativeLanguages),
		targetLanguages: strs(d.targetLanguages),
		languageLevels: levels,
		topics: strs(d.topics),
		isOnline: d.isOnline === true,
		referenceCount: Array.isArray(d.references) ? d.references.length : 0,
		gender: typeof d.gender === 'string' ? d.gender : '',
		isPremium: d.isPremium === true,
		streakDays: typeof d.streakDays === 'number' && d.streakDays > 0 ? Math.floor(d.streakDays) : 0,
		isNew: ((t) => t !== null && now - t <= 7 * 86_400_000)(joinedAt(d.createdAt))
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
