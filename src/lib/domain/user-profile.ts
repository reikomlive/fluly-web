// What Flutter writes to users/{uid} on registration: UserModel.toMap() of a new UserModel
// (packages/shared_models/lib/src/user/user_model.dart) with the values AuthService.signUp / signInWithGoogle /
// signIn(recovery) pass. Premium fields are NEVER written by clients (firestore.rules:40-57).

export type TimestampPlaceholder = { $timestamp: string };

export const PREMIUM_FIELDS = [
	'isPremium', 'premiumType', 'premiumStatus', 'premiumProductId', 'premiumCheckedAt',
	'premiumAdminGrant', 'subscriptionExpiry', 'subscriptionId', 'purchaseToken', 'lastPurchaseDate'
] as const;

export interface NewUserInput {
	uid?: string;
	email: string;
	displayName: string;
	photoUrl?: string | null;
	createdAt: Date;
	/** Google first sign-in and email sign-up set these; the recovery path leaves the model defaults. */
	languages?: { nativeLanguage: string; currentLanguage: string; targetLanguages: string[] };
}

const ts = (d: Date): TimestampPlaceholder => ({ $timestamp: d.toISOString() });

/** Same key set and defaults as UserModel.toMap() (nested wallet/earnings/content stats included). */
export function newUserDoc(i: NewUserInput): Record<string, unknown> {
	const langs = i.languages ?? { nativeLanguage: 'en', currentLanguage: '', targetLanguages: [] };
	return {
		email: i.email,
		displayName: i.displayName,
		photoUrl: i.photoUrl ?? null,
		username: null,
		bio: null,
		isVerified: false,
		roles: ['student'],
		birthDate: null,
		gender: null,
		practicePartnerGenderPreference: 'any',
		prefersSimilarAgePracticePartners: false,
		city: null,
		country: null,
		countryCode: null,
		location: null,
		nativeLanguage: langs.nativeLanguage,
		additionalNativeLanguages: [],
		currentLanguage: langs.currentLanguage,
		targetLanguages: langs.targetLanguages,
		languageLevels: {},
		completedLevels: [],
		topics: [],
		learningGoal: null,
		correctionStyle: 'gentle',
		communicationStyles: ['text'],
		references: [],
		isOnline: false,
		notificationsEnabled: false,
		lastActiveAt: null,
		friends: [],
		following: [],
		followers: [],
		blockedUsers: [],
		xp: 0,
		streakDays: 0,
		lastLoginDate: null,
		todayLessonsCompleted: 0,
		lastLessonDate: null,
		lessonsCompleted: 0,
		totalListeningMinutes: 0,
		todayListeningDate: null,
		todayListeningMinutes: 0,
		pronunciationsCompleted: 0,
		todayPronunciationsCompleted: 0,
		lastPronunciationDate: null,
		todaySpeakingPracticesCompleted: 0,
		lastSpeakingPracticeDate: null,
		dailyGoalMinutes: 15,
		badges: [],
		createdAt: ts(i.createdAt),
		isPremium: false,
		premiumDetails: null,
		canMonetize: false,
		subscribers: [],
		subscriptions: [],
		wallet: { coins: 0, realMoney: 0, pendingEarnings: 0, currency: 'USD' },
		transactionHistory: [],
		payoutSettings: null,
		earningsStats: {
			totalEarned: 0, monthlyEarnings: 0, weeklyEarnings: 0, totalWithdrawn: 0, availableForWithdrawal: 0,
			totalSubscribers: 0, totalPurchases: 0, lastPayoutDate: null, lastPayoutAmount: 0
		},
		lessonsCreated: [],
		lessonsPurchased: [],
		subscriptionTiers: [],
		contentStats: { totalViews: 0, totalLikes: 0, totalComments: 0, totalShares: 0, averageRating: 0, totalRatings: 0 },
		giftsReceived: [],
		giftsSent: [],
		totalGiftsValue: 0,
		searchKeywords: []
	};
}

/** The user doc as created by AuthService.signUp (email) and the Google first sign-in. */
export function registrationDoc(i: Omit<NewUserInput, 'languages'>): Record<string, unknown> {
	return newUserDoc({ ...i, languages: { nativeLanguage: 'en', currentLanguage: 'en', targetLanguages: ['es'] } });
}

/** firestore.rules `allow create` for users/{userId}, evaluated on a plain document. */
export function passesUserCreateRule(doc: Record<string, unknown>): boolean {
	if ((doc.isPremium ?? false) !== false) return false;
	return !Object.keys(doc).some((k) => k !== 'isPremium' && (PREMIUM_FIELDS as readonly string[]).includes(k));
}

/** Languages a profile is considered set up with (router: hasSavedLearningLanguage). */
export function hasSavedLearningLanguage(p: { nativeLanguage: string; currentLanguage: string; languageLevels: Record<string, string> }): boolean {
	return p.nativeLanguage.trim() !== '' && Object.keys(p.languageLevels).some((k) => k.toLowerCase() === p.currentLanguage.toLowerCase());
}
