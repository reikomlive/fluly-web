// In-memory Backend for end-to-end tests (build mode "e2e" only). It records everything the app asks of
// Firebase so tests can assert on exact writes, listener counts and transaction results.
import { toPersonCard } from '../domain/people';
import { NEARBY_BOX_LIMIT, NEARBY_COUNTRY_LIMIT, geoOf, nearbyPeople } from '../domain/nearby';
import { toPublicCard } from '../domain/social';
import type { Backend, Profile, SessionUser, VocabularyDocRaw } from './backend';
import { validAnalyticsBatch, validAnalyticsPreference } from '../domain/analytics-rules';
import { splitProfileFields } from '../domain/profile-privacy';
import { passesUserCreateRule, registrationDoc, newUserDoc } from '../domain/user-profile';
import { appleUserDoc } from '../domain/apple-sign-in';
import { type Journal, clearMigrated } from '../domain/guest';
import { browserPrefs } from '../storage/prefs';
import { nextDictionaryUsage } from '../domain/usage';
import type { VocabularyWrite } from '../domain/vocabulary';
import { checkAdminWrites } from '../domain/admin-writes';
import { OWN_LESSON_PAGE, PLAYLIST_PAGE, readAllPages } from './paging';

export interface FakeSeed {
	/** Session restored at start (uid key into `users`). */
	sessionUid?: string | null;
	users?: Record<string, { email: string; password?: string; verified?: boolean; provider?: string; profile?: Partial<Profile> | null }>;
	/** Which user the Google popup signs in as. */
	googleUid?: string;
	/** Which account Apple sign-in resolves to, and what it answers when it does not succeed. */
	appleUid?: string;
	appleResult?: 'ok' | 'cancelled' | 'blocked' | 'error';
	/** What Google sign-in answers (default 'ok'); 'blocked' is a refused popup. */
	googleResult?: 'ok' | 'cancelled' | 'blocked' | 'error';
	vocab?: Record<string, Record<string, Record<string, unknown>>>;
	usage?: Record<string, Record<string, unknown>>;
	/** users/{uid}/lessons/{id} documents keyed `${uid}/${id}`. */
	ownLessons?: Record<string, Record<string, unknown>>;
	/** Make every analytics upload fail with a retryable error until state.analyticsFail is set to false. */
	analyticsFail?: boolean;
	/** Page size for getVocabularyPage (the real one is 1,000); tests use a small value to exercise pagination. */
	vocabPageSize?: number;
	/** What deleteAccount answers ('ok' by default). */
	deleteResult?: 'ok' | 'requires-recent-login' | 'error';
	/** users/{uid}/streakState/current documents to start from. */
	streakDocs?: Record<string, Record<string, unknown>>;
	/** placementItemBanks/{code}/items documents (each with an `id`), keyed by language code. */
	placementBanks?: Record<string, Array<Record<string, unknown>>>;
	/** quiz_levels documents. */
	quizLevels?: Record<string, { topic?: string; questions: unknown[] }>;
	/** Every user document of the app (full, with private fields on purpose): cards, suggestions and the leaderboard are built from these through the public whitelist. */
	allUsers?: Record<string, Record<string, unknown>>;
	/** follow writes fail (the rules do not let a user update someone else's document). */
	followFail?: boolean;
	/** users/{uid}/notifications: the documents (Timestamps as {seconds, nanoseconds}); each has `type`, `isRead` and `timestamp`. */
	notifications?: Record<string, Array<{ id: string; data: Record<string, unknown> }>>;
	/** Reading notifications fails (the listeners report an error). */
	notificationsFail?: boolean;
	/** markNotificationsRead rejects with permission-denied. */
	notificationWriteFail?: boolean;
	/** blockUser / unblockUser / reportUser reject with permission-denied. */
	safetyFail?: boolean;
	/** Web push: is it supported (default true), the starting permission (default 'default'), what the permission prompt answers (default 'granted'), and the failures. */
	pushSupported?: boolean;
	pushPermission?: 'granted' | 'denied' | 'default';
	pushPrompt?: 'granted' | 'denied';
	pushToken?: string | null;
	pushRegisterFail?: boolean;
	/** recommendationProfiles topic documents by `${uid}:${languageKey}`, and lesson_history ids by uid (newest first). */
	interestTopics?: Record<string, Array<{ id: string; data: Record<string, unknown> }>>;
	recentLessons?: Record<string, string[]>;
	/** writeInterestTopics fails (rules refusal or offline). */
	interestWritesFail?: boolean;
	/** getQuizContext result. */
	quizContext?: { vocabulary: string[]; history: string[] };
	/** Community: public lessons and forum posts (each {id, data}), by language code; comments by post id; liked ids by `${uid}:${collection}`. */
	/** getGameLeaderboard rejects (an unreadable leaderboard). */
	gameLeaderboardFail?: boolean;
	/** lessons/{id} documents for lesson previews ('fail' makes the read reject). */
	lessonDocs?: Record<string, Record<string, unknown> | 'fail'>;
	/** adminTopUsers rejects. */
	adminTopFail?: boolean;
	/** adminSetXp is refused. */
	adminWritesFail?: boolean;
	/** lessons/{id}/comments by lesson id (oldest first). */
	lessonComments?: Record<string, Array<{ id: string; data: Record<string, unknown> }>>;
	communityLessons?: Record<string, Array<{ id: string; data: Record<string, unknown> }>>;
	forumPosts?: Record<string, Array<{ id: string; data: Record<string, unknown> }>>;
	forumComments?: Record<string, Array<{ id: string; data: Record<string, unknown> }>>;
	likedIds?: Record<string, string[]>;
	/** The community writes of someone else's content fail, as the rules make them (likes, comment counters). */
	communityWritesFail?: boolean;
	/** private_chats parent documents and their messages (oldest first in the seed). */
	chats?: Array<{ id: string; data: Record<string, unknown> }>;
	chatMessages?: Record<string, Array<{ id: string; data: Record<string, unknown> }>>;
	/** Sending fails with a permission error. */
	chatWriteFail?: boolean;
	/** practice_posts (each {id, data}) and their corrections by post id. */
	practicePosts?: Array<{ id: string; data: Record<string, unknown> }>;
	practiceCorrections?: Record<string, Array<{ id: string; data: Record<string, unknown> }>>;
	practiceWritesFail?: boolean;
	/** Mastery evidence documents by uid, placement attempts by `uid:code`, activity_log documents by `uid:yyyy-mm-dd`. */
	masteryDocs?: Record<string, Array<{ id: string; data: Record<string, unknown> }>>;
	placementAttempts?: Record<string, Array<Record<string, unknown>>>;
	/** `uid/code` to a placement profile document. */
	placementProfiles?: Record<string, Record<string, unknown>>;
	activityLogs?: Record<string, Record<string, unknown>>;
	/** admin data: reports and bug_reports (each {id, data}), users by id via allUsers, promoClaims by uid. */
	reports?: Array<{ id: string; data: Record<string, unknown> }>;
	bugs?: Array<{ id: string; data: Record<string, unknown> }>;
	promoClaims?: Record<string, string[]>;
	promoCodes?: Array<{ id: string; data: Record<string, unknown> }>;
	/** users/{uid}/private/profile documents by uid. */
	privateProfiles?: Record<string, Record<string, unknown>>;
	/** Documents for the admin data ports by full path (analyticsDashboard/current, users/u1/activeDays/2026-11-01, lessons/x, ...). */
	adminDocs?: Record<string, Record<string, unknown>>;
	/** Path prefixes whose admin port reads reject with permission-denied. */
	adminDeniedPaths?: string[];
	/** games documents by full path (games/...). */
	gameDocs?: Record<string, Record<string, unknown>>;
	gameWritesFail?: boolean;
	/** rooms (each {id, data}); roomWritesFail makes room writes reject with permission-denied. */
	rooms?: Array<{ id: string; data: Record<string, unknown> }>;
	roomWritesFail?: boolean;
	/** tutors (each {id, data}); tutorWritesFail makes tutor writes, reports and favorites reject with permission-denied; tutorsFail makes the list reject. */
	tutors?: Array<{ id: string; data: Record<string, unknown> }>;
	tutorWritesFail?: boolean;
	tutorsFail?: boolean;
	/** getTutors answers after this many milliseconds (to see the loading skeleton). */
	tutorsDelayMs?: number;
	/** whiteboard objects by "roomId/ownerUid" */
	boards?: Record<string, Array<{ id: string; data: Record<string, unknown> }>>;
	/** failBank: loading the bank rejects. */
	placementBankFail?: boolean;
	/** users/{uid}/playlists/{id} documents keyed by `uid/id`. */
	playlistDocs?: Record<string, { name: string; kind?: string; language?: string; lessonIds: string[]; thumbnailUrl?: string }>;
	/** playlist order and remove writes reject with permission-denied. */
	playlistWritesFail?: boolean;
	/** Make streak transactions fail (offline) until state.streakFail is set to false. */
	streakFail?: boolean;
	/** Make password-reset requests fail. */
	resetFail?: boolean;
	/** Public users/{uid} documents by uid (for other people's profiles). */
	userDocs?: Record<string, Record<string, unknown>>;
	/** users/{uid}/preferences/reader.hasSeenStatusHint */
	readerStatusHintSeen?: Record<string, boolean>;
	/** users/{uid}/preferences/reader.autoMarkMode */
	readerAutoMark?: Record<string, string>;
	/** analyticsPreferences/{uid}.enabled */
	analyticsEnabled?: Record<string, boolean>;
	/** `lessons/{id}` documents of signed-in people (any userId), by id; listOwnLessons filters them and saveGeneratedLesson adds to them. */
	userLessons?: Record<string, Record<string, unknown>>;
	/** updateLessonFlags, deleteLesson and saveImportedLesson reject with permission-denied. */
	lessonWritesFail?: boolean;
	/** listOwnLessons rejects (offline). */
	ownLessonsFail?: boolean;
	/** searchSystemLessons answers by keyword (lower case): the documents and how long the answer takes; `fail` rejects. */
	systemSearch?: Record<string, { docs: Array<{ id: string; data: Record<string, unknown> }>; delayMs?: number; fail?: boolean }>;
	/** Public `lessons` documents, already in query order (newest first). */
	lessons?: Array<{ id: string; language: string; data: Record<string, unknown> }>;
	playlists?: Record<string, Array<{ id: string; language: string; name: string; kind?: string }>>;
}

export interface FakeState {
	listeners: number;
	vocabWrites: Array<{ uid: string; id: string; write: VocabularyWrite }>;
	xp: Record<string, number>;
	/** XP sent by the keepalive path (page hidden or closing), with the token it carried. */
	xpUnloads: Array<{ uid: string; xp: number; idToken: string }>;
	/** Reminder events written to users/{uid}/streakEvents (StreakTracker._logReminderEvent). */
	activityBeats: Array<{ uid: string; write: import('../domain/activity-heartbeat').HeartbeatWrite }>;
	reminderEvents: Array<{ uid: string; id: string; data: Record<string, unknown> }>;
	usage: Record<string, Record<string, unknown> | null>;
	migrations: Array<{ uid: string; guestId: string; journal: Journal }>;
	migrated: Set<string>;
	signOuts: number;
	/** Documents the app asked to create at users/{uid} (already checked against the create rule). */
	createdProfiles: Array<{ uid: string; doc: Record<string, unknown>; privateDoc: Record<string, unknown>; ruleOk: boolean }>;
	profileUpdates: Array<{ uid: string; fields: Record<string, unknown> }>;
	registrations: Array<{ email: string; displayName: string }>;
	passwordResets: string[];
	lessonQueries: Array<{ language: string; cursor: number }>;
	/** The keywords searchSystemLessons was asked for. */
	systemSearches: string[];
	/** Every analyticsJournal write the app attempted, with the rule verdict and the auth state it was sent under. */
	analytics: Array<{ id: string; payload: Record<string, unknown>; authUid: string | null; ruleOk: boolean }>;
	readerHintWrites: string[];
	readerAutoMarkWrites: Array<{ uid: string; mode: string }>;
	analyticsPreferenceWrites: Array<{ uid: string; data: Record<string, unknown>; ruleOk: boolean }>;
	analyticsFail: boolean;
	vocabPages: Array<{ uid: string; cursor: unknown; size: number }>;
	vocabSets: Array<{ uid: string; id: string; data: Record<string, unknown> }>;
	vocabDeletes: Array<{ uid: string; id: string }>;
	authNames: string[];
	authPhotos: string[];
	deletedAccounts: string[];
	/** Every call of deleteAccount, whatever it answered. */
	deleteAttempts: number;
	/** Documents written by saveGeneratedLesson (the AI story creator). */
	storyWrites: Array<Record<string, unknown>>;
	/** Documents written by saveImportedLesson (the import dialog). */
	importWrites: Array<Record<string, unknown>>;
	/** The options menu's lesson writes (flags and deletes). */
	lessonWrites: Array<{ op: 'update' | 'delete'; id: string; fields?: Record<string, unknown> }>;
	/** One entry per page read by listOwnLessons and listPlaylists (the real backend reads these lists with a cursor, a page at a time). */
	pageReads: Array<{ list: 'ownLessons' | 'playlists'; from: number; size: number }>;
	streakFail: boolean;
	masteryEvidence: Array<{ uid: string; id: string; data: Record<string, unknown>; firstAttemptOnly: boolean }>;
	placementProfiles: Record<string, Record<string, unknown>>;
	quizHistoryWrites: Array<{ uid: string; language: string; sentences: string[] }>;
	practiceLog: Array<{ op: string; args: unknown }>;
	roomLog: Array<{ op: string; args: unknown }>;
	gameLog: Array<{ op: string; args: unknown }>;
	adminLog: Array<{ op: string; args: unknown }>;
	/** What updateProfile would write: the public document fields and the private profile fields (merge). */
	profileWrites: Array<{ uid: string; public: Record<string, unknown>; private: Record<string, unknown> }>;
	/** Test hooks: another player's write (merged, placeholders resolved) and a raw read of a games document. */
	gamePatch: (path: string, patch: Record<string, unknown>) => void;
	gameRaw: (path: string) => Record<string, unknown> | null;
	/** Changes a room document as another client would (a host's ban, ...; null deletes it), then notifies the listeners. */
	roomPatch: (roomId: string, patch: Record<string, unknown> | null) => void;
	/** How many correction listeners are open (leak checks). */
	correctionListeners: () => number;
	chatLog: Array<{ op: string; args: unknown }>;
	chatSubscriptions: Array<{ chatId: string; limit: number }>;
	communityLog: Array<{ op: string; args: unknown }>;
	followWrites: Array<{ me: string; target: string; follow: boolean }>;
	notificationReads: Array<{ uid: string; ids: string[] }>;
	notificationQueries: Array<{ uid: string; types: string[]; limit: number | null }>;
	safetyWrites: Array<{ kind: 'block' | 'unblock' | 'report'; me: string; target: string; reason?: string }>;
	bugReports: Array<Record<string, unknown>>;
	/** Web push calls: the permission now, tokens sent to register-push / remove-push, deleteToken calls, permission prompts shown. */
	push: { permission: 'granted' | 'denied' | 'default'; registered: string[]; removed: string[]; deleted: number; prompts: number };
	leaderboardQueries: Array<{ q: unknown; cursor: unknown }>;
	placementSaves: Array<{ uid: string; code: string; profile: Record<string, unknown>; attempt: Record<string, unknown> }>;
	placementPriors: Array<{ uid: string; code: string; doc: Record<string, unknown> }>;
	/** writeInterestTopics calls (the topic documents they merged). */
	interestWrites: Array<{ uid: string; languageKey: string; writes: Array<{ docId: string; topic: string; increments: Record<string, number> }> }>;
	/** Playlist writes in the order they were made (the document is updated in seed.playlistDocs too). */
	playlistWrites: Array<{ op: 'replaceOrder' | 'remove' | 'rename' | 'delete' | 'add' | 'create' | 'downloads'; uid: string; playlistId: string; lessonIds?: string[]; lessonId?: string; name?: string; doc?: Record<string, unknown> }>;
	pronunciationCounterWrites: Array<{ uid: string; pronunciationsCompleted: number; todayPronunciationsCompleted: number; lastPronunciationDate: string }>;
	speakingCounterWrites: Array<{ uid: string; todaySpeakingPracticesCompleted: number; lastSpeakingPracticeDate: string }>;
	speakingAttempts: Array<{ uid: string; data: Record<string, unknown> }>;
	lessonCounterWrites: Array<{ uid: string; lessonsCompleted: number; todayLessonsCompleted: number; lastLessonDate: string }>;
	activityLog: Array<{ uid: string; dateId: string; minutes: number; xp: number; lessonId: string }>;
	/** What the streak transactions stored (Firestore paths relative to users/{uid}). */
	streak: Record<string, { state: Record<string, unknown> | null; days: Record<string, Record<string, unknown>>; events: Record<string, Record<string, unknown>>; repairs?: Record<string, Record<string, unknown>>; /** users/{uid} fields merged by repairWithCoins. */ userWrites?: Record<string, unknown>; transactions: number; skipped: number }>;
}

declare global {
	interface Window {
		__flulyFakeSeed?: FakeSeed;
		__flulyFake?: FakeState & { setSession(uid: string | null): void; setProfile(uid: string, patch: Partial<Profile>): void; receiveMessage(chatId: string, senderId: string, text: string): void; addNotification(uid: string, id: string, data: Record<string, unknown>): void };
	}
}

export function createFakeBackend(): Backend {
	const seed: FakeSeed = window.__flulyFakeSeed ?? {};
	const users = seed.users ?? {};
	const forum: Record<string, Array<{ id: string; data: Record<string, unknown> }>> = structuredClone(seed.forumPosts ?? {});
	const comments: Record<string, Array<{ id: string; data: Record<string, unknown> }>> = structuredClone(seed.forumComments ?? {});
	const forumCbs: Record<string, Set<(d: VocabularyDocRaw[]) => void>> = {};
	const commentCbs: Record<string, Set<(d: VocabularyDocRaw[]) => void>> = {};
	const lessonComments: Record<string, Array<{ id: string; data: Record<string, unknown> }>> = structuredClone(seed.lessonComments ?? {});
	const lessonCommentCbs: Record<string, Set<(d: VocabularyDocRaw[]) => void>> = {};
	/** The counters the rules allow others to bump (+1 each) on the seeded shared lessons. */
	const bumpLesson = (id: string, field: 'views' | 'commentCount') => {
		for (const [key, list] of Object.entries(seed.communityLessons ?? {})) {
			const l = list.find((x) => x.id === id);
			if (l) {
				l.data[field] = Number(l.data[field] ?? 0) + 1;
				lessonFeedCbs[key]?.forEach((cb) => cb(structuredClone(list)));
			}
		}
	};
	const lessonFeedCbs: Record<string, Set<(d: VocabularyDocRaw[]) => void>> = {};
	const liked: Record<string, string[]> = structuredClone(seed.likedIds ?? {});
	const savedLessons = new Set<string>();
	const chats: Array<{ id: string; data: Record<string, unknown> }> = structuredClone(seed.chats ?? []);
	const chatMsgs: Record<string, Array<{ id: string; data: Record<string, unknown> }>> = structuredClone(seed.chatMessages ?? {});
	const practice: Array<{ id: string; data: Record<string, unknown> }> = structuredClone(seed.practicePosts ?? []);
	const corrections: Record<string, Array<{ id: string; data: Record<string, unknown> }>> = structuredClone(seed.practiceCorrections ?? {});
	const correctionCbs: Record<string, Set<(d: VocabularyDocRaw[]) => void>> = {};
	const adminReports: Array<{ id: string; data: Record<string, unknown> }> = structuredClone(seed.reports ?? []);
	const adminPromos: Array<{ id: string; data: Record<string, unknown> }> = structuredClone(seed.promoCodes ?? []);
	const adminBugs: Array<{ id: string; data: Record<string, unknown> }> = structuredClone(seed.bugs ?? []);
	const gameStore = new Map<string, Record<string, unknown>>(Object.entries(structuredClone(seed.gameDocs ?? {})));
	const adminStore = new Map<string, Record<string, unknown>>(Object.entries(structuredClone(seed.adminDocs ?? {})));
	const adminDenied = (path: string) => {
		if ((seed.adminDeniedPaths ?? []).some((p) => path.startsWith(p))) throw Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' });
	};
	const adminComparable = (v: unknown): unknown => (v && typeof v === 'object' && 'seconds' in (v as object) ? Number((v as { seconds: number }).seconds) * 1000 : v && typeof v === 'object' && '$timestamp' in (v as object) ? Date.parse(String((v as { $timestamp: string }).$timestamp)) : v);
	const adminMatches = (q: import('./backend').AdminQuery) =>
		[...adminStore.entries()]
			.filter(([path]) => {
				const parts = path.split('/');
				return q.group ? parts.length % 2 === 0 && parts.at(-2) === q.path : parts.slice(0, -1).join('/') === q.path;
			})
			.filter(([, d]) =>
				(q.where ?? []).every(([k, op, v]) => {
					const a = adminComparable(d[k]) as number | string;
					const b = adminComparable(v) as number | string;
					if (op === 'in') return Array.isArray(v) && v.includes(d[k]);
					if (a === undefined || a === null) return false;
					return op === '==' ? a === b : op === '<' ? a < b : op === '<=' ? a <= b : op === '>' ? a > b : a >= b;
				})
			)
			.sort(([, x], [, y]) => {
				for (const [k, dir] of q.orderBy ?? []) {
					const a = adminComparable(x[k]) as number | string;
					const b = adminComparable(y[k]) as number | string;
					if (a !== b) return (a < b ? -1 : 1) * (dir === 'desc' ? -1 : 1);
				}
				return 0;
			})
			.filter(([, d]) => {
				const k = q.orderBy?.[0]?.[0];
				if (!k) return true;
				const v = String(d[k] ?? '');
				return (!q.startAt || v >= String(q.startAt[0])) && (!q.endAt || v <= String(q.endAt[0]));
			})
			.slice(0, q.limit ?? Infinity);
	const gameCbs = new Set<() => void>();
	const gameEmit = () => gameCbs.forEach((cb) => cb());
	const gameMat = (v: unknown): unknown => {
		if (Array.isArray(v)) return v.map(gameMat);
		if (v && typeof v === 'object') {
			const o = v as Record<string, unknown>;
			if ('$timestamp' in o) return { seconds: Math.floor(Date.parse(String(o.$timestamp)) / 1000), nanoseconds: 0 };
			if ('$serverTimestamp' in o) return { seconds: Math.floor(Date.now() / 1000), nanoseconds: 0 };
			return Object.fromEntries(Object.entries(o).map(([k, x]) => [k, gameMat(x)]));
		}
		return v;
	};
	const gameWrite = (op: string, args: unknown) => {
		state.gameLog.push({ op, args: structuredClone(args) });
		if (seed.gameWritesFail) throw Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' });
	};
	const gameChildren = (collection: string) => [...gameStore.entries()].filter(([p]) => p.startsWith(`${collection}/`) && !p.slice(collection.length + 1).includes('/')).map(([p, data]) => ({ id: p.split('/').pop() as string, data }));
	const gameMatch = (data: Record<string, unknown>, where: Array<[string, string, unknown]>) =>
		where.every(([k, op, v]) => {
			const x = data[k];
			const tv = gameMat(v);
			const n = (y: unknown) => (y && typeof y === 'object' && 'seconds' in (y as object) ? (y as { seconds: number }).seconds : y);
			return op === '==' ? n(x) === n(tv) : Number(n(x)) > Number(n(tv));
		});
	const rooms: Array<{ id: string; data: Record<string, unknown> }> = structuredClone(seed.rooms ?? []);
	const tutors: Array<{ id: string; data: Record<string, unknown> }> = structuredClone(seed.tutors ?? []);
	const tutorWrite = (op: string, args: unknown) => {
		state.roomLog.push({ op, args: structuredClone(args) });
		if (seed.tutorWritesFail) throw Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' });
	};
	const roomCbs = new Set<() => void>();
	const emitRooms = () => roomCbs.forEach((cb) => cb());
	// whiteboards: "roomId/owner" -> objects
	const boards: Record<string, Array<{ id: string; data: Record<string, unknown> }>> = structuredClone(seed.boards ?? {});
	const boardCbs = new Set<() => void>();
	const emitBoards = () => boardCbs.forEach((cb) => cb());
	const roomWrite = (op: string, args: unknown) => {
		state.roomLog.push({ op, args: structuredClone(args) });
		if (seed.roomWritesFail) throw Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' });
	};
	const inboxCbs = new Set<(d: VocabularyDocRaw[]) => void>();
	const unreadCbs = new Set<(d: VocabularyDocRaw[]) => void>();
	const msgCbs = new Map<(d: VocabularyDocRaw[]) => void, { chatId: string; limit: number }>();
	const sec = (v: unknown) => (v && typeof v === 'object' && typeof (v as { seconds?: number }).seconds === 'number' ? (v as { seconds: number }).seconds : 0);
	const chatsFor = (uid: string) => chats.filter((c) => ((c.data.participants as string[]) ?? []).includes(uid)).sort((a, b) => sec(b.data.lastMessageTime) - sec(a.data.lastMessageTime));
	const emitChats = () => {
		for (const cb of inboxCbs) cb(structuredClone(chatsFor(currentUid())));
		for (const cb of unreadCbs) cb(structuredClone(chatsFor(currentUid()).filter((c) => c.data.isRead === false && c.data.lastSenderId !== currentUid())));
		for (const [cb, w] of msgCbs) cb(structuredClone((chatMsgs[w.chatId] ?? []).slice().sort((a, b) => sec(b.data.createdAt) - sec(a.data.createdAt)).slice(0, w.limit)));
	};
	const currentUid = () => current ?? '';
	const notes: Record<string, Array<{ id: string; data: Record<string, unknown> }>> = structuredClone(seed.notifications ?? {});
	const noteCbs = new Set<() => void>();
	const noteSec = (d: Record<string, unknown>) => sec(d.timestamp);
	const notesOf = (uid: string, types: string[]) => (notes[uid] ?? []).filter((n) => types.includes(String(n.data.type)));
	const list = (v: unknown): string[] => (Array.isArray(v) ? (v as string[]) : []);
	const addTo = (v: unknown, id: string) => [...new Set([...list(v), id])];
	const removeFrom = (v: unknown, id: string) => list(v).filter((x) => x !== id);
	/** Applies a change to the signed-in person's own users/{uid} document (what a Firestore update does). */
	const patchOwnDoc = (uid: string, change: (doc: Record<string, unknown>) => Record<string, unknown>) => {
		const u = users[uid];
		if (u) u.profile = { ...DEFAULT_PROFILE, ...(u.profile ?? {}), doc: { ...(u.profile?.doc as object | undefined), ...change((u.profile?.doc ?? {}) as Record<string, unknown>) } };
	};
	const vocab: Record<string, Record<string, Record<string, unknown>>> = structuredClone(seed.vocab ?? {});
	const state: FakeState = {
		listeners: 0,
		vocabWrites: [],
		xp: {},
		xpUnloads: [],
		activityBeats: [],
		reminderEvents: [],
		usage: structuredClone((seed.usage ?? {}) as FakeState['usage']),
		migrations: [],
		migrated: new Set(),
		signOuts: 0,
		createdProfiles: [],
		profileUpdates: [],
		registrations: [],
		passwordResets: [],
		lessonQueries: [],
		systemSearches: [],
		analytics: [],
		analyticsPreferenceWrites: [],
		readerHintWrites: [],
		readerAutoMarkWrites: [],
		analyticsFail: seed.analyticsFail ?? false,
		streakFail: seed.streakFail ?? false,
		followWrites: [],
		safetyWrites: [],
		bugReports: [],
		push: { permission: seed.pushPermission ?? 'default', registered: [], removed: [], deleted: 0, prompts: 0 },
		notificationReads: [],
		notificationQueries: [],
		communityLog: [],
		chatLog: [],
		practiceLog: [],
		roomLog: [],
		gameLog: [],
		adminLog: [],
		profileWrites: [],
		gamePatch: () => {},
		gameRaw: () => null,
		roomPatch: () => {},
		correctionListeners: () => 0,
		chatSubscriptions: [],
		quizHistoryWrites: [],
		masteryEvidence: [],
		placementProfiles: structuredClone(seed.placementProfiles ?? {}),
		leaderboardQueries: [],
		placementSaves: [],
		placementPriors: [],
		interestWrites: [],
		playlistWrites: [],
		lessonCounterWrites: [],
		speakingCounterWrites: [],
		pronunciationCounterWrites: [],
		speakingAttempts: [],
		activityLog: [],
		streak: Object.fromEntries(Object.entries(seed.streakDocs ?? {}).map(([uid, d]) => [uid, { state: structuredClone(d), days: {}, events: {}, transactions: 0, skipped: 0 }])),
		vocabPages: [],
		vocabSets: [],
		vocabDeletes: [],
		authNames: [],
		authPhotos: [],
		deletedAccounts: [],
		deleteAttempts: 0,
		storyWrites: [],
		importWrites: [],
		lessonWrites: [],
		pageReads: []
	};
	state.roomPatch = (roomId, patch) => {
		const i = rooms.findIndex((x) => x.id === roomId);
		if (i >= 0 && patch === null) rooms.splice(i, 1);
		else if (i >= 0) Object.assign(rooms[i].data, structuredClone(patch));
		emitRooms();
	};
	state.correctionListeners = () => Object.values(correctionCbs).reduce((n, set) => n + set.size, 0);
	state.gamePatch = (path, patch) => {
		gameStore.set(path, { ...(gameStore.get(path) ?? {}), ...(gameMat(patch) as object) });
		gameEmit();
	};
	state.gameRaw = (path) => structuredClone(gameStore.get(path) ?? null);
	const DEFAULT_PROFILE: Profile = { isPremium: false, nativeLanguage: 'en', currentLanguage: '', targetLanguages: [], languageLevels: {}, displayName: '', email: '', topics: [], learningGoal: null, birthDate: null, doc: {} };
	const sessionCbs = new Set<(u: SessionUser | null) => void>();
	const vocabCbs = new Map<string, Set<(d: VocabularyDocRaw[]) => void>>();
	let current: string | null = seed.sessionUid ?? null;
	let warmUps = 0;

	// users/{uid}/playlists: seed.playlistDocs (keyed uid/id) plus the lighter seed.playlists lists, which become documents when first changed.
	const playlistWatchers = new Set<{ uid: string; language: string; cb: (p: import('./backend').PlaylistSummary[]) => void }>();
	const goneKeys = new Set<string>();
	const materialisePlaylist = (uid: string, id: string) => {
		const docs = (seed.playlistDocs ??= {});
		const key = `${uid}/${id}`;
		if (!docs[key] && !goneKeys.has(key)) {
			const light = seed.playlists?.[uid]?.find((p) => p.id === id);
			if (light) docs[key] = { name: light.name, kind: light.kind, language: light.language, lessonIds: [] };
		}
		return docs[key];
	};
	const playlistsFor = (uid: string, language: string): import('./backend').PlaylistSummary[] => {
		for (const p of seed.playlists?.[uid] ?? []) materialisePlaylist(uid, p.id);
		return Object.entries(seed.playlistDocs ?? {})
			.filter(([k, p]) => k.startsWith(`${uid}/`) && p.language === language)
			.map(([k, p]) => ({ id: k.slice(uid.length + 1), name: p.name, kind: p.kind ?? null, lessonIds: [...p.lessonIds], thumbnailUrl: p.thumbnailUrl ?? '' }));
	};
	const notifyPlaylists = (uid: string) => {
		for (const w of playlistWatchers) if (w.uid === uid) w.cb(playlistsFor(uid, w.language));
	};

	const sessionUser = (uid: string | null): SessionUser | null => {
		if (!uid || !users[uid]) return null;
		return { uid, email: users[uid].email, displayName: users[uid].email, provider: users[uid].provider ?? 'google.com', emailVerified: users[uid].verified !== false };
	};
	const emitSession = () => sessionCbs.forEach((cb) => cb(sessionUser(current)));
	const emitVocab = (uid: string) => {
		const docs = Object.entries(vocab[uid] ?? {}).map(([id, data]) => ({ id, data: structuredClone(data) }));
		vocabCbs.get(uid)?.forEach((cb) => cb(docs));
	};

	window.__flulyFake = Object.assign(state, {
		setSession(uid: string | null) {
			current = uid;
			emitSession();
		},
		/** Test hook: a notification arrives (as another person's write would make it). */
		addNotification(uid: string, id: string, data: Record<string, unknown>) {
			(notes[uid] ??= []).push({ id, data: structuredClone(data) });
			for (const emit of [...noteCbs]) emit();
		},
		/** Test hook: change a user's profile as the server would (for example Premium fields written by the Supabase function). */
		/** Test hook: a message from the other person arrives in an open conversation. */
		receiveMessage(chatId: string, senderId: string, text: string) {
			(chatMsgs[chatId] ??= []).push({ id: `in-${Date.now()}-${chatMsgs[chatId]?.length ?? 0}`, data: { senderId, text, createdAt: { seconds: Math.floor(Date.now() / 1000), nanoseconds: 0 }, isRead: false } });
			emitChats();
		},
		setProfile(uid: string, patch: Partial<Profile>) {
			const u = users[uid];
			if (u) u.profile = { ...DEFAULT_PROFILE, ...(u.profile ?? {}), ...patch, doc: { ...((u.profile?.doc as Record<string, unknown>) ?? {}), ...(patch.doc ?? {}) } };
		}
	});

	return {
		onSession(cb) {
			sessionCbs.add(cb);
			setTimeout(() => cb(sessionUser(current)), 0);
			return () => sessionCbs.delete(cb);
		},
		warmUp() {
			warmUps++;
			(globalThis as { __flulyWarmUps?: number }).__flulyWarmUps = warmUps;
		},
		async signInWithGoogle() {
			if (seed.googleResult && seed.googleResult !== 'ok') return seed.googleResult;
			current = seed.googleUid ?? Object.keys(users)[0] ?? null;
			emitSession();
			return 'ok';
		},
		async signInWithApple() {
			if (seed.appleResult && seed.appleResult !== 'ok') return seed.appleResult;
			current = seed.appleUid ?? Object.keys(users)[0] ?? null;
			emitSession();
			return 'ok';
		},
		async signInWithEmail(email, password) {
			const entry = Object.entries(users).find(([, u]) => u.email === email);
			if (!entry) return 'no-account';
			if ((entry[1].password ?? 'secret') !== password) return 'invalid';
			if (entry[1].verified === false) return 'unverified';
			current = entry[0];
			emitSession();
			return 'ok';
		},
		async signOut() {
			state.signOuts += 1;
			current = null;
			emitSession();
		},
		async getProfile(uid) {
			const p = users[uid]?.profile;
			if (p === null) return null;
			return { ...DEFAULT_PROFILE, email: users[uid]?.email ?? '', ...(p ?? {}) };
		},
		async registerWithEmail(email, _password, displayName) {
			if (Object.values(users).some((u) => u.email === email)) return 'email-in-use';
			const uid = `new_${Object.keys(users).length + 1}`;
			users[uid] = { email, password: _password, verified: false, profile: { ...DEFAULT_PROFILE, nativeLanguage: 'en', currentLanguage: 'en', targetLanguages: ['es'], displayName, email } };
			const full = registrationDoc({ email, displayName, createdAt: new Date() });
			const sp = splitProfileFields(full, true);
			const doc = sp.public;
			state.createdProfiles.push({ uid, doc, privateDoc: sp.private, ruleOk: passesUserCreateRule(doc) });
			state.registrations.push({ email, displayName });
			return 'ok';
		},
		async resendVerification() {
			return 'sent';
		},
		async resetPassword(email) {
			if (seed.resetFail) return false;
			state.passwordResets.push(email);
			return true;
		},
		async createProfile(user, kind) {
			const base = { email: user.email ?? '', displayName: kind === 'apple' ? (user.displayName?.trim() ?? '') : user.displayName?.trim() || 'New User', createdAt: new Date() };
			const sp = splitProfileFields(kind === 'apple' ? appleUserDoc({ email: base.email, photoUrl: null, createdAt: base.createdAt }) : kind === 'google' ? registrationDoc(base) : newUserDoc(base), true);
			const doc = sp.public;
			state.createdProfiles.push({ uid: user.uid, doc, privateDoc: sp.private, ruleOk: passesUserCreateRule(doc) });
			const p = users[user.uid];
			if (p) p.profile = { ...DEFAULT_PROFILE, email: base.email, displayName: base.displayName, nativeLanguage: kind === 'google' ? 'en' : 'en', currentLanguage: kind === 'google' ? 'en' : '', targetLanguages: kind === 'google' ? ['es'] : [] };
		},
		async runStreakTransaction(uid, plan) {
			if (state.streakFail) throw new Error('offline');
			const s = (state.streak[uid] ??= { state: null, days: {}, events: {}, transactions: 0, skipped: 0 });
			const userDoc = (users[uid]?.profile?.doc ?? null) as Record<string, unknown> | null;
			const p = plan(structuredClone(s.state), userDoc ? structuredClone(userDoc) : null);
			const w = p.writes;
			if (!w) {
				s.skipped++;
				return p.state;
			}
			s.transactions++;
			const stamp = (v: unknown): unknown => {
				if (Array.isArray(v)) return v.map(stamp);
				if (v && typeof v === 'object') {
					const o = v as Record<string, unknown>;
					if ('$serverTimestamp' in o) return new Date().toISOString();
					if ('$timestamp' in o) {
						const t = Date.parse(String(o.$timestamp));
						return { seconds: Math.floor(t / 1000), nanoseconds: (t % 1000) * 1e6 };
					}
					return Object.fromEntries(Object.entries(o).map(([k, x]) => [k, stamp(x)]));
				}
				return v;
			};
			for (const d of w.days) s.days[d.id] = structuredClone(d.data);
			for (const e of w.events) s.events[e.id] = stamp(e.data) as Record<string, unknown>;
			s.state = stamp(w.state) as Record<string, unknown>;
			const u = users[uid];
			if (u) {
				const doc: Record<string, unknown> = { ...(u.profile?.doc as Record<string, unknown> | undefined) };
				for (const [k, v] of Object.entries(w.user)) {
					if (v && typeof v === 'object' && '$delete' in (v as object)) delete doc[k];
					else if (k === 'wallet') doc.wallet = { ...(doc.wallet as object | undefined), ...(v as object) };
					else doc[k] = stamp(v);
				}
				u.profile = { ...DEFAULT_PROFILE, ...(u.profile ?? {}), doc };
			}
			return p.state;
		},
		async runStreakAction(uid, plan) {
			if (state.streakFail) throw new Error('offline');
			const s = (state.streak[uid] ??= { state: null, days: {}, events: {}, transactions: 0, skipped: 0 });
			const userDoc = (users[uid]?.profile?.doc ?? null) as Record<string, unknown> | null;
			const p = plan(structuredClone(s.state), userDoc ? structuredClone(userDoc) : null);
			if (!p) return null;
			const w = p.writes;
			s.transactions++;
			const stamp = (v: unknown): unknown => {
				if (Array.isArray(v)) return v.map(stamp);
				if (v && typeof v === 'object') {
					const o = v as Record<string, unknown>;
					if ('$serverTimestamp' in o) return new Date().toISOString();
					if ('$timestamp' in o) {
						const t = Date.parse(String(o.$timestamp));
						return { seconds: Math.floor(t / 1000), nanoseconds: (t % 1000) * 1e6 };
					}
					return Object.fromEntries(Object.entries(o).map(([k, x]) => [k, stamp(x)]));
				}
				return v;
			};
			for (const d of w.days) s.days[d.id] = structuredClone(d.data);
			for (const e of w.events) s.events[e.id] = stamp(e.data) as Record<string, unknown>;
			for (const r of w.repairs) (s.repairs ??= {})[r.id] = stamp(r.data) as Record<string, unknown>;
			s.state = stamp(w.state) as Record<string, unknown>;
			const u = users[uid];
			if (u && w.user) {
				const doc: Record<string, unknown> = { ...(u.profile?.doc as Record<string, unknown> | undefined) };
				for (const [k, v] of Object.entries(w.user)) {
					if (v && typeof v === 'object' && '$delete' in (v as object)) delete doc[k];
					else if (k === 'wallet') doc.wallet = { ...(doc.wallet as object | undefined), ...(v as object) };
					else doc[k] = stamp(v);
				}
				u.profile = { ...DEFAULT_PROFILE, ...(u.profile ?? {}), doc };
				s.userWrites = { ...s.userWrites, ...(stamp(w.user) as Record<string, unknown>) };
			}
			return p.result;
		},
		async setLessonCounters(uid, c) {
			state.lessonCounterWrites.push({ uid, lessonsCompleted: c.lessonsCompleted, todayLessonsCompleted: c.todayLessonsCompleted, lastLessonDate: c.lastLessonDate.toISOString() });
			const u = users[uid];
			if (u) {
				const doc = { ...(u.profile?.doc as Record<string, unknown> | undefined), lessonsCompleted: c.lessonsCompleted, todayLessonsCompleted: c.todayLessonsCompleted, lastLessonDate: { seconds: Math.floor(c.lastLessonDate.getTime() / 1000), nanoseconds: 0 } };
				u.profile = { ...DEFAULT_PROFILE, ...(u.profile ?? {}), doc };
			}
		},
		async setSpeakingCounters(uid, c) {
			state.speakingCounterWrites.push({ uid, todaySpeakingPracticesCompleted: c.todaySpeakingPracticesCompleted, lastSpeakingPracticeDate: c.lastSpeakingPracticeDate.toISOString() });
			const u = users[uid];
			if (u) {
				const doc = { ...(u.profile?.doc as Record<string, unknown> | undefined), todaySpeakingPracticesCompleted: c.todaySpeakingPracticesCompleted, lastSpeakingPracticeDate: { seconds: Math.floor(c.lastSpeakingPracticeDate.getTime() / 1000), nanoseconds: 0 } };
				u.profile = { ...DEFAULT_PROFILE, ...(u.profile ?? {}), doc };
			}
		},
		async setPronunciationCounters(uid, c) {
			state.pronunciationCounterWrites.push({ uid, pronunciationsCompleted: c.pronunciationsCompleted, todayPronunciationsCompleted: c.todayPronunciationsCompleted, lastPronunciationDate: c.lastPronunciationDate.toISOString() });
		},
		async addContentSpeakingAttempt(uid, data) {
			state.speakingAttempts.push({ uid, data: structuredClone(data) });
		},
		async logActivitySession(uid, dateId, a) {
			state.activityLog.push({ uid, dateId, minutes: a.minutes, xp: a.xp, lessonId: a.lessonId });
		},
		async loadPlacementBank(code) {
			if (seed.placementBankFail) throw new Error('bank unavailable');
			return (seed.placementBanks?.[code] ?? []).map((m) => ({ id: String(m.id), data: structuredClone(m) }));
		},
		async savePlacementAssessment(uid, code, docs) {
			state.placementSaves.push({ uid, code, profile: structuredClone(docs.profile), attempt: structuredClone(docs.attempt) });
		},
		async savePlacementPrior(uid, code, doc) {
			state.placementPriors.push({ uid, code, doc: structuredClone(doc) });
		},
		async getPlaylist(uid, id) {
			const p = seed.playlistDocs?.[`${uid}/${id}`];
			return p ? { id, name: p.name, kind: p.kind ?? null, lessonIds: [...p.lessonIds], language: p.language ?? null } : null;
		},
		async replacePlaylistLessonOrder(uid, playlistId, lessonIds) {
			const p = seed.playlistDocs?.[`${uid}/${playlistId}`];
			if (seed.playlistWritesFail) throw Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' });
			if (!p) throw Object.assign(new Error('No document to update.'), { code: 'not-found' });
			p.lessonIds = [...lessonIds];
			state.playlistWrites.push({ op: 'replaceOrder', uid, playlistId, lessonIds: [...lessonIds] });
		},
		async removeLessonFromPlaylist(uid, playlistId, lessonId) {
			const p = seed.playlistDocs?.[`${uid}/${playlistId}`];
			if (seed.playlistWritesFail) throw Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' });
			if (!p) throw Object.assign(new Error('No document to update.'), { code: 'not-found' });
			p.lessonIds = p.lessonIds.filter((id) => id !== lessonId);
			state.playlistWrites.push({ op: 'remove', uid, playlistId, lessonId });
		},
		async getQuizLevel(id) {
			const l = seed.quizLevels?.[id];
			return l ? { id, topic: l.topic ?? '', questions: structuredClone(l.questions) } : null;
		},
		async getPublicUsers(ids) {
			return ids.filter((id) => seed.allUsers?.[id]).map((id) => toPublicCard(id, seed.allUsers![id]));
		},
		async suggestUsers(excludeUid, limit) {
			return Object.entries(seed.allUsers ?? {}).filter(([id]) => id !== excludeUid).slice(0, limit).map(([id, d]) => toPublicCard(id, d));
		},
		async queryLeaderboard(q, cursor) {
			state.leaderboardQueries.push({ q, cursor });
			const size = q.kind === 'league' ? 30 : 50;
			const all = Object.entries(seed.allUsers ?? {})
				.map(([id, d]) => toPublicCard(id, d))
				.filter((c) => (q.kind === 'league' ? c.xp >= q.minXp && c.xp <= q.maxXp : c.currentLanguage === q.language))
				.sort((a, b) => b.xp - a.xp || (a.id < b.id ? -1 : 1));
			const from = typeof cursor === 'number' ? cursor : 0;
			const items = all.slice(from, from + size);
			return { items, next: from + size < all.length ? from + size : null };
		},
		async setFollow(me, target, follow) {
			state.followWrites.push({ me, target, follow });
			if (seed.followFail) throw Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' });
			const u = users[me];
			if (u) {
				const cur = new Set(((u.profile?.doc as { following?: string[] } | undefined)?.following ?? []) as string[]);
				if (follow) cur.add(target);
				else cur.delete(target);
				u.profile = { ...DEFAULT_PROFILE, ...(u.profile ?? {}), doc: { ...(u.profile?.doc as object | undefined), following: [...cur] } };
			}
		},
		watchNotifications(uid, types, limit, cb, onError) {
			state.notificationQueries.push({ uid, types, limit });
			const emit = () => (seed.notificationsFail ? onError?.(new Error('unavailable')) : cb(structuredClone(notesOf(uid, types).sort((a, b) => noteSec(b.data) - noteSec(a.data)).slice(0, limit))));
			noteCbs.add(emit);
			setTimeout(emit, 0);
			return () => noteCbs.delete(emit);
		},
		watchUnreadNotificationCount(uid, types, cb, onError) {
			state.notificationQueries.push({ uid, types, limit: null });
			const emit = () => (seed.notificationsFail ? onError?.(new Error('unavailable')) : cb(Math.min(101, notesOf(uid, types).filter((n) => n.data.isRead !== true).length)));
			noteCbs.add(emit);
			setTimeout(emit, 0);
			return () => noteCbs.delete(emit);
		},
		async markNotificationsRead(uid, ids) {
			state.notificationReads.push({ uid, ids: [...ids] });
			if (seed.notificationWriteFail) throw Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' });
			for (const n of notes[uid] ?? []) if (ids.includes(n.id)) n.data.isRead = true;
			for (const emit of [...noteCbs]) emit();
		},
		async blockUser(me, target) {
			state.safetyWrites.push({ kind: 'block', me, target });
			if (seed.safetyFail) throw Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' });
			patchOwnDoc(me, (d) => ({ blockedUsers: addTo(d.blockedUsers, target), following: removeFrom(d.following, target), friends: removeFrom(d.friends, target) }));
		},
		async unblockUser(me, target) {
			state.safetyWrites.push({ kind: 'unblock', me, target });
			if (seed.safetyFail) throw Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' });
			patchOwnDoc(me, (d) => ({ blockedUsers: removeFrom(d.blockedUsers, target) }));
		},
		async reportUser(me, target, reason) {
			state.safetyWrites.push({ kind: 'report', me, target, reason });
			if (seed.safetyFail) throw Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' });
		},
		async submitBugReport(r) {
			if (seed.safetyFail) throw Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' });
			state.bugReports.push({ ...structuredClone(r), status: 'open' });
		},
		async pushSupported() {
			return seed.pushSupported ?? true;
		},
		async pushPermission() {
			return state.push.permission;
		},
		async pushRequestPermission() {
			if (state.push.permission === 'default') {
				state.push.prompts += 1;
				state.push.permission = seed.pushPrompt ?? 'granted';
			}
			return state.push.permission;
		},
		async pushToken() {
			return state.push.permission === 'granted' ? (seed.pushToken === undefined ? 'fake-fcm-token' : seed.pushToken) : null;
		},
		async pushRegisterToken(token) {
			if (seed.pushRegisterFail) throw new Error('The service is temporarily unavailable.');
			state.push.registered.push(token);
		},
		async pushRemoveToken(token) {
			state.push.removed.push(token);
		},
		async pushDeleteToken() {
			state.push.deleted += 1;
		},
		async exportUserData(uid) {
			const profile = seed.userDocs?.[uid] ?? (users[uid]?.profile as Profile | undefined)?.doc ?? {};
			return {
				profile: structuredClone(profile),
				vocabulary: Object.values(vocab[uid] ?? {}).map((d) => structuredClone(d)),
				masteryEvidence: (seed.masteryDocs?.[uid] ?? []).map((d) => ({ id: d.id, ...structuredClone(d.data) }))
			};
		},
		async recordMasteryEvidence(uid, ev, firstAttemptOnly) {
			if (firstAttemptOnly && state.masteryEvidence.some((e) => e.uid === uid && e.id === ev.id)) return false;
			state.masteryEvidence.push({ uid, id: ev.id, data: structuredClone(ev.data), firstAttemptOnly });
			return true;
		},
		async getPlacementProfile(uid, code) {
			return structuredClone(state.placementProfiles[`${uid}/${code.toLowerCase()}`] ?? null);
		},
		async updatePlacementProfile(uid, code, update) {
			const key = `${uid}/${code}`;
			const next = update(state.placementProfiles[key] ? structuredClone(state.placementProfiles[key]) : null);
			if (next) state.placementProfiles[key] = { ...(state.placementProfiles[key] ?? {}), ...structuredClone(next) };
		},
		async getQuizContext() {
			return structuredClone(seed.quizContext ?? { vocabulary: [], history: [] });
		},
		async saveQuizHistory(uid, language, sentences) {
			state.quizHistoryWrites.push({ uid, language, sentences: [...sentences] });
		},
		async adminListReports(type) {
			return structuredClone(adminReports.filter((r) => r.data.type === type && r.data.status === 'pending'));
		},
		async adminResolveReport(reportId, target) {
			state.adminLog.push({ op: 'adminResolveReport', args: { reportId, target } });
			const r = adminReports.find((x) => x.id === reportId);
			if (r) Object.assign(r.data, { status: 'resolved', actionTaken: target ? 'banned' : 'dismissed' });
			if (target && seed.allUsers?.[target.id]) (seed.allUsers[target.id] as Record<string, unknown>).isBanned = true;
		},
		async adminListBugs(open) {
			return structuredClone(adminBugs.filter((b) => (open ? ['open', 'in_progress'] : ['resolved']).includes(String(b.data.status))));
		},
		async adminSetBugStatus(id, status) {
			state.adminLog.push({ op: 'adminSetBugStatus', args: { id, status } });
			const b = adminBugs.find((x) => x.id === id);
			if (b) b.data.status = status;
		},
		async adminSearchUsers(q) {
			const priv = seed.privateProfiles ?? {};
			const emailOf = (id: string, u: unknown) => String(priv[id]?.email ?? (u as { email?: string }).email ?? '');
			return Object.entries(seed.allUsers ?? {})
				.filter(([id, u]) => id === q || emailOf(id, u).startsWith(q) || String((u as { displayName?: string }).displayName ?? '').startsWith(q))
				.map(([id, u]) => ({ id, data: { ...structuredClone(u as Record<string, unknown>), email: emailOf(id, u) } }));
		},
		async adminTopUsers(limit) {
			if (seed.adminTopFail) throw new Error('unavailable');
			state.adminLog.push({ op: 'adminTopUsers', args: { limit } });
			return Object.entries(seed.allUsers ?? {})
				.map(([id, u]) => ({ id, data: structuredClone(u as Record<string, unknown>) }))
				.sort((a, b) => Number(b.data.xp ?? 0) - Number(a.data.xp ?? 0))
				.slice(0, limit);
		},
		async adminSetXp(uid, xp) {
			state.adminLog.push({ op: 'adminSetXp', args: { uid, xp } });
			if (seed.adminWritesFail) throw Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' });
			const u = seed.allUsers?.[uid] as Record<string, unknown> | undefined;
			if (u) u.xp = xp;
		},
		async adminPrivateEmail(uid) {
			const e = seed.privateProfiles?.[uid]?.email;
			return typeof e === 'string' ? e : null;
		},
		async adminListPromoCodes() {
			return structuredClone(adminPromos);
		},
		async adminCreatePromoCodes(codes) {
			state.adminLog.push({ op: 'adminCreatePromoCodes', args: structuredClone(codes) });
			for (const c of codes) adminPromos.unshift({ id: c.id, data: structuredClone(c.data) });
		},
		async adminDeletePromoCode(id) {
			state.adminLog.push({ op: 'adminDeletePromoCode', args: { id } });
			const i = adminPromos.findIndex((x) => x.id === id);
			if (i >= 0) adminPromos.splice(i, 1);
		},
		async adminClaimedCodes(uid) {
			return seed.promoClaims?.[uid] ?? [];
		},
		async adminGetDoc(path) {
			adminDenied(path);
			return structuredClone(adminStore.get(path) ?? null);
		},
		async adminQuery(q) {
			adminDenied(q.path);
			return adminMatches(q).map(([path, data]) => ({ id: path.split('/').at(-1)!, path, data: structuredClone(data) }));
		},
		async adminCount(q) {
			adminDenied(q.path);
			return adminMatches(q).length;
		},
		async adminWrite(ops) {
			checkAdminWrites(ops);
			state.adminLog.push({ op: 'adminWrite', args: structuredClone(ops) });
			if (seed.adminWritesFail) throw Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' });
			return ops.map((w) => {
				const path = w.op === 'add' ? `${w.path}/fake_${Math.random().toString(36).slice(2, 12)}` : w.path;
				if (w.op === 'delete') adminStore.delete(path);
				else if (w.op === 'update') {
					if (!adminStore.has(path)) throw Object.assign(new Error('No document to update.'), { code: 'not-found' });
					adminStore.set(path, { ...adminStore.get(path), ...(gameMat(w.data) as Record<string, unknown>) });
				} else adminStore.set(path, gameMat(w.data) as Record<string, unknown>);
				return path.split('/').at(-1)!;
			});
		},
		async gameGet(path) {
			return structuredClone(gameStore.get(path) ?? null);
		},
		gameWatch(path, cb) {
			const run = () => cb(structuredClone(gameStore.get(path) ?? null));
			gameCbs.add(run);
			setTimeout(run, 0);
			return () => gameCbs.delete(run);
		},
		gameWatchQuery(collection, where, cb) {
			const run = () => cb(structuredClone(gameChildren(collection).filter((d) => gameMatch(d.data, where))));
			gameCbs.add(run);
			setTimeout(run, 0);
			return () => gameCbs.delete(run);
		},
		async gameQuery(collection, where, limit) {
			return structuredClone(gameChildren(collection).filter((d) => gameMatch(d.data, where)).slice(0, limit));
		},
		async getGameLeaderboard(gameKey, limit) {
			if (seed.gameLeaderboardFail) throw new Error('unavailable');
			state.gameLog.push({ op: 'getGameLeaderboard', args: { gameKey, limit } });
			return structuredClone(gameChildren(`games/${gameKey}/leaderboards`).sort((a, b) => Number(b.data.xpFromGames ?? 0) - Number(a.data.xpFromGames ?? 0)).slice(0, limit));
		},
		async gameNewId(collection) {
			return `g${gameStore.size}-${Math.random().toString(36).slice(2, 7)}`;
		},
		async gameSet(path, data, merge) {
			gameWrite('gameSet', { path, data, merge });
			gameStore.set(path, merge ? { ...(gameStore.get(path) ?? {}), ...(gameMat(data) as object) } : (gameMat(data) as Record<string, unknown>));
			gameEmit();
		},
		async gameDelete(path) {
			gameWrite('gameDelete', { path });
			gameStore.delete(path);
			gameEmit();
		},
		async gameUpdate(path, data) {
			gameWrite('gameUpdate', { path, data });
			const cur = gameStore.get(path);
			if (!cur) throw Object.assign(new Error('not found'), { code: 'not-found' });
			gameStore.set(path, { ...cur, ...(gameMat(data) as object) });
			gameEmit();
		},
		async gameTransact(path, fn, how = 'update') {
			const cur = gameStore.get(path) ?? null;
			if (!cur && how === 'update') return;
			const upd = fn(structuredClone(cur));
			if (!upd) return;
			gameWrite('gameTransact', { path, upd });
			gameStore.set(path, { ...(cur ?? {}), ...(gameMat(upd) as object) });
			gameEmit();
		},
		watchMasteryEvidence(uid, language, cb) {
			setTimeout(() => cb(structuredClone((seed.masteryDocs?.[uid] ?? []).filter((d) => String(d.data.language ?? '').toLowerCase() === language.toLowerCase()))), 0);
			return () => {};
		},
		async getPlacementAttempts(uid, code) {
			return structuredClone(seed.placementAttempts?.[`${uid}:${code.toLowerCase()}`] ?? []);
		},
		async getActivityLogs(uid, ids) {
			return Object.fromEntries(ids.map((id) => [id, structuredClone(seed.activityLogs?.[`${uid}:${id}`] ?? null)]));
		},
		watchRooms(cb) {
			const run = () => cb(structuredClone(rooms.slice().sort((a, b) => Number(b.data.createdAt ?? 0) - Number(a.data.createdAt ?? 0))));
			roomCbs.add(run);
			setTimeout(run, 0);
			return () => roomCbs.delete(run);
		},
		watchRoom(roomId, cb) {
			const run = () => cb(structuredClone(rooms.find((r) => r.id === roomId) ?? null));
			roomCbs.add(run);
			setTimeout(run, 0);
			return () => roomCbs.delete(run);
		},
		async roomExists(roomId) {
			return rooms.some((r) => r.id === roomId);
		},
		async createRoom(roomId, data, secret) {
			roomWrite('createRoom', { roomId, data, secret });
			rooms.unshift({ id: roomId, data: structuredClone(data) });
			emitRooms();
		},
		async joinRoom(roomId, member) {
			roomWrite('joinRoom', { roomId, member });
			const { joinUpdate } = await import('../domain/rooms');
			const r = rooms.find((x) => x.id === roomId);
			if (!r) throw new Error('ROOM_MISSING');
			const upd = joinUpdate(r.data, member as never);
			if (upd) Object.assign(r.data, upd);
			emitRooms();
		},
		async leaveRoom(roomId, uid) {
			roomWrite('leaveRoom', { roomId, uid });
			const { leaveUpdate } = await import('../domain/rooms');
			const r = rooms.find((x) => x.id === roomId);
			const upd = r && leaveUpdate(r.data, uid);
			if (r && upd) Object.assign(r.data, upd);
			emitRooms();
		},
		async kickFromRoom(roomId, uid) {
			roomWrite('kickFromRoom', { roomId, uid });
			const { kickUpdate } = await import('../domain/rooms');
			const r = rooms.find((x) => x.id === roomId);
			if (r) Object.assign(r.data, kickUpdate(r.data, uid));
			emitRooms();
		},
		async requestRejoin(roomId, request) {
			roomWrite('requestRejoin', { roomId, request });
			const r = rooms.find((x) => x.id === roomId);
			if (r) r.data.joinRequests = [...((r.data.joinRequests as unknown[]) ?? []), request];
			emitRooms();
		},
		async resolveRejoin(roomId, uid, approve) {
			roomWrite('resolveRejoin', { roomId, uid, approve });
			const { resolveRejoinUpdate } = await import('../domain/rooms');
			const r = rooms.find((x) => x.id === roomId);
			if (r) Object.assign(r.data, resolveRejoinUpdate(r.data, uid, approve));
			emitRooms();
		},
		async deleteRoom(roomId) {
			roomWrite('deleteRoom', { roomId, secretToo: true });
			const i = rooms.findIndex((x) => x.id === roomId);
			if (i >= 0) rooms.splice(i, 1);
			emitRooms();
		},
		async updateRoom(roomId, fields, arrays) {
			roomWrite('updateRoom', { roomId, fields, arrays });
			const r = rooms.find((x) => x.id === roomId);
			if (!r) throw Object.assign(new Error('No document to update'), { code: 'not-found' });
			Object.assign(r.data, structuredClone(fields));
			const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
			for (const [k, v] of Object.entries(arrays?.union ?? {})) {
				const list = Array.isArray(r.data[k]) ? (r.data[k] as unknown[]) : [];
				r.data[k] = [...list, ...v.filter((x) => !list.some((y) => same(x, y)))];
			}
			for (const [k, v] of Object.entries(arrays?.remove ?? {})) r.data[k] = (Array.isArray(r.data[k]) ? (r.data[k] as unknown[]) : []).filter((y) => !v.some((x) => same(x, y)));
			emitRooms();
		},
		leaveRoomOnUnload(roomId, member, idToken) {
			state.roomLog.push({ op: 'leaveRoomOnUnload', args: structuredClone({ roomId, member, idToken }) });
		},
		watchBoard(roomId, owner, cb) {
			const run = () => cb(structuredClone((boards[`${roomId}/${owner}`] ?? []).slice().sort((a, b) => Number(a.data.createdAt) - Number(b.data.createdAt))));
			boardCbs.add(run);
			setTimeout(run, 0);
			return () => boardCbs.delete(run);
		},
		async setBoardObject(roomId, owner, id, data) {
			roomWrite('setBoardObject', { roomId, owner, id, data });
			const list = (boards[`${roomId}/${owner}`] ??= []);
			const i = list.findIndex((o) => o.id === id);
			if (i >= 0) list.splice(i, 1);
			list.push({ id, data: structuredClone(data) });
			emitBoards();
		},
		async moveBoardObject(roomId, owner, id, x, y) {
			roomWrite('moveBoardObject', { roomId, owner, id, x, y });
			const o = boards[`${roomId}/${owner}`]?.find((v) => v.id === id);
			if (o) Object.assign(o.data, { posX: x, posY: y });
			emitBoards();
		},
		async deleteBoardObject(roomId, owner, id) {
			roomWrite('deleteBoardObject', { roomId, owner, id });
			boards[`${roomId}/${owner}`] = (boards[`${roomId}/${owner}`] ?? []).filter((o) => o.id !== id);
			emitBoards();
		},
		async clearBoard(roomId, owner) {
			roomWrite('clearBoard', { roomId, owner });
			boards[`${roomId}/${owner}`] = [];
			emitBoards();
		},
		async getBlockedUsers(uid) {
			const u = (seed.allUsers?.[uid] as { blockedUsers?: string[] } | undefined) ?? (seed.users?.[uid]?.profile as { blockedUsers?: string[] } | undefined);
			return u?.blockedUsers ?? [];
		},
		async getPracticePosts(q, cursor) {
			state.practiceLog.push({ op: 'getPracticePosts', args: { q, cursor } });
			const all = practice
				.filter((p) => (q.kind === 'mine' ? p.data.userId === q.uid : p.data.language === q.language))
				.filter((p) => q.kind !== 'community' || q.words.length === 0 || ((p.data.relatedWords as string[]) ?? []).some((w) => q.words.slice(0, 10).includes(w)))
				.sort((a, b) => sec(b.data.createdAt) - sec(a.data.createdAt));
			const from = typeof cursor === 'number' ? cursor : 0;
			return { items: structuredClone(all.slice(from, from + 10)), next: from + 10 < all.length ? from + 10 : null };
		},
		async createPracticePost(data) {
			state.practiceLog.push({ op: 'createPracticePost', args: structuredClone(data) });
			if (seed.practiceWritesFail) throw Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' });
			const id = `pp-${practice.length}-${Date.now()}`;
			practice.unshift({ id, data: { ...structuredClone(data), createdAt: { seconds: Math.floor(Date.now() / 1000), nanoseconds: 0 } } });
			return id;
		},
		async deletePracticePost(postId) {
			state.practiceLog.push({ op: 'deletePracticePost', args: { postId } });
			const others = (corrections[postId] ?? []).some((c) => c.data.userId !== current);
			if (seed.practiceWritesFail || others) throw Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' });
			const i = practice.findIndex((p) => p.id === postId);
			if (i >= 0) practice.splice(i, 1);
			delete corrections[postId];
		},
		watchCorrections(postId, cb) {
			(correctionCbs[postId] ??= new Set()).add(cb);
			setTimeout(() => cb(structuredClone((corrections[postId] ?? []).slice().sort((a, b) => sec(b.data.createdAt) - sec(a.data.createdAt)))), 0);
			return () => correctionCbs[postId]?.delete(cb);
		},
		async createCorrection(postId, data) {
			state.practiceLog.push({ op: 'createCorrection', args: { postId, data: structuredClone(data) } });
			if (seed.practiceWritesFail) throw Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' });
			(corrections[postId] ??= []).push({ id: `co-${Date.now()}`, data: { ...structuredClone(data), createdAt: { seconds: Math.floor(Date.now() / 1000), nanoseconds: 0 } } });
			const post = practice.find((p) => p.id === postId);
			if (post) post.data.correctionCount = Number(post.data.correctionCount ?? 0) + 1;
			correctionCbs[postId]?.forEach((cb) => cb(structuredClone(corrections[postId])));
		},
		watchInbox(uid, cb) {
			inboxCbs.add(cb);
			setTimeout(() => cb(structuredClone(chatsFor(uid))), 0);
			return () => inboxCbs.delete(cb);
		},
		watchUnreadChats(uid, cb) {
			unreadCbs.add(cb);
			setTimeout(() => cb(structuredClone(chatsFor(uid).filter((c) => c.data.isRead === false && c.data.lastSenderId !== uid))), 0);
			return () => unreadCbs.delete(cb);
		},
		watchMessages(chatId, limit, cb) {
			state.chatSubscriptions.push({ chatId, limit });
			msgCbs.set(cb, { chatId, limit });
			setTimeout(() => cb(structuredClone((chatMsgs[chatId] ?? []).slice().sort((a, b) => sec(b.data.createdAt) - sec(a.data.createdAt)).slice(0, limit))), 0);
			return () => msgCbs.delete(cb);
		},
		async startChat(a) {
			const id = [a.me, a.other].sort().join('_');
			state.chatLog.push({ op: 'startChat', args: { id, ...a } });
			if (!chats.some((c) => c.id === id)) {
				chats.push({ id, data: { participants: [a.me, a.other], lastMessage: 'Started conversation', lastMessageTime: { seconds: Math.floor(Date.now() / 1000), nanoseconds: 0 }, lastSenderId: a.me, isRead: true, unreadCount: 0, participantData: { [a.me]: { name: a.myName, photo: a.myPhoto }, [a.other]: { name: a.otherName, photo: a.otherPhoto } } } });
				emitChats();
			}
			return id;
		},
		async sendChatMessage(a) {
			const otherId = a.chatId.split('_').find((p) => p !== a.senderId) ?? '';
			const blockedBy = ((seed.allUsers?.[otherId]?.blockedUsers as string[] | undefined) ?? []).includes(a.senderId);
			if (blockedBy) return 'blocked';
			if (seed.chatWriteFail) throw Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' });
			state.chatLog.push({ op: 'sendChatMessage', args: structuredClone(a) });
			const now = { seconds: Math.floor(Date.now() / 1000), nanoseconds: 0 };
			(chatMsgs[a.chatId] ??= []).push({ id: `m-${Date.now()}-${chatMsgs[a.chatId]?.length ?? 0}`, data: { senderId: a.senderId, text: a.text.trim(), createdAt: now, isRead: false } });
			let c = chats.find((x) => x.id === a.chatId);
			if (!c) chats.push((c = { id: a.chatId, data: {} }));
			c.data = { ...c.data, participants: a.chatId.split('_'), lastMessage: a.text.trim(), lastMessageTime: now, lastSenderId: a.senderId, isRead: false, unreadCount: Number(c.data.unreadCount ?? 0) + 1 };
			emitChats();
			return 'sent';
		},
		async markChatAsRead(chatId, me) {
			state.chatLog.push({ op: 'markChatAsRead', args: { chatId, me } });
			const c = chats.find((x) => x.id === chatId);
			if (c) c.data = { ...c.data, isRead: true, unreadCount: 0 };
			for (const m of chatMsgs[chatId] ?? []) if (m.data.senderId !== me) m.data.isRead = true;
			emitChats();
		},
		async getCommunityUsers(me, blocked, limit) {
			return Object.entries(seed.allUsers ?? {}).filter(([id]) => id !== me && !blocked.includes(id)).slice(0, limit).map(([id, d]) => toPersonCard(id, d));
		},
		async getNearbyPeople(q) {
			state.communityLog.push({ op: 'getNearbyPeople', args: structuredClone(q) });
			const all = Object.entries(seed.allUsers ?? {}).map(([id, data]) => ({ id, data: structuredClone(data) as Record<string, unknown> }));
			return nearbyPeople(q, {
				box: async (field, b) => all.filter((d) => d.data[field] !== undefined && d.data[field] !== null && (geoOf(d.data[field])?.lat ?? 999) >= b.minLat && (geoOf(d.data[field])?.lat ?? -999) <= b.maxLat).slice(0, NEARBY_BOX_LIMIT),
				country: async (code) => all.filter((d) => d.data.countryCode === code).slice(0, NEARBY_COUNTRY_LIMIT)
			});
		},
		watchCommunityLessons(language, cb) {
			const key = language.split('-')[0].toLowerCase();
			const set = (lessonFeedCbs[key] ??= new Set());
			set.add(cb);
			setTimeout(() => cb(structuredClone(seed.communityLessons?.[key] ?? [])), 0);
			return () => set.delete(cb);
		},
		watchForumPosts(language, cb) {
			const key = language.split('-')[0].toLowerCase();
			const set = (forumCbs[key] ??= new Set());
			set.add(cb);
			setTimeout(() => cb(structuredClone(forum[key] ?? [])), 0);
			return () => set.delete(cb);
		},
		watchForumComments(postId, cb) {
			const set = (commentCbs[postId] ??= new Set());
			set.add(cb);
			setTimeout(() => cb(structuredClone(comments[postId] ?? [])), 0);
			return () => set.delete(cb);
		},
		async getForumPost(postId) {
			for (const list of Object.values(forum)) {
				const hit = list.find((p) => p.id === postId);
				if (hit) return structuredClone(hit);
			}
			return null;
		},
		async createForumPost(id, data) {
			state.communityLog.push({ op: 'createForumPost', args: { id, data: structuredClone(data) } });
			const key = String(data.language ?? 'en').split('-')[0].toLowerCase();
			(forum[key] ??= []).unshift({ id, data: { ...structuredClone(data), createdAt: { seconds: Math.floor(Date.now() / 1000), nanoseconds: 0 }, likes: 0, commentCount: 0 } });
			forumCbs[key]?.forEach((cb) => cb(structuredClone(forum[key])));
		},
		async deleteForumPost(id) {
			state.communityLog.push({ op: 'deleteForumPost', args: { id } });
			for (const [key, list] of Object.entries(forum)) {
				forum[key] = list.filter((p) => p.id !== id);
				forumCbs[key]?.forEach((cb) => cb(structuredClone(forum[key])));
			}
		},
		async addForumComment(postId, c) {
			state.communityLog.push({ op: 'addForumComment', args: { postId, c } });
			if (seed.communityWritesFail) throw Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' });
			(comments[postId] ??= []).push({ id: `c-${Date.now()}-${comments[postId]?.length ?? 0}`, data: { ...c, createdAt: { seconds: Math.floor(Date.now() / 1000), nanoseconds: 0 } } });
			commentCbs[postId]?.forEach((cb) => cb(structuredClone(comments[postId])));
			for (const list of Object.values(forum)) {
				const p = list.find((x) => x.id === postId);
				if (p) p.data.commentCount = Number(p.data.commentCount ?? 0) + 1;
			}
		},
		async getSharedLesson(id) {
			state.communityLog.push({ op: 'getSharedLesson', args: { id } });
			const d = seed.lessonDocs?.[id];
			if (typeof d === 'string') throw new Error('Failed to load');
			return d ? { id, data: structuredClone(d) } : null;
		},
		watchLessonComments(lessonId, cb) {
			const set = (lessonCommentCbs[lessonId] ??= new Set());
			set.add(cb);
			setTimeout(() => cb(structuredClone([...(lessonComments[lessonId] ?? [])].reverse())), 0);
			return () => set.delete(cb);
		},
		async addLessonComment(lessonId, c) {
			state.communityLog.push({ op: 'addLessonComment', args: { lessonId, c } });
			if (seed.communityWritesFail) throw Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' });
			(lessonComments[lessonId] ??= []).push({ id: `lc-${Date.now()}-${lessonComments[lessonId]?.length ?? 0}`, data: { ...c, createdAt: { seconds: Math.floor(Date.now() / 1000), nanoseconds: 0 } } });
			lessonCommentCbs[lessonId]?.forEach((cb) => cb(structuredClone([...lessonComments[lessonId]].reverse())));
			bumpLesson(lessonId, 'commentCount');
		},
		async incrementLessonViews(lessonId) {
			state.communityLog.push({ op: 'incrementLessonViews', args: { lessonId } });
			if (seed.communityWritesFail) return;
			bumpLesson(lessonId, 'views');
		},
		async toggleLike(collection, docId, uid) {
			state.communityLog.push({ op: 'toggleLike', args: { collection, docId, uid } });
			if (seed.communityWritesFail) throw Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' });
			const key = `${uid}:${collection}`;
			const cur = new Set(liked[key] ?? []);
			const on = !cur.has(docId);
			if (on) cur.add(docId);
			else cur.delete(docId);
			liked[key] = [...cur];
			return on;
		},
		async getLikedIds(collection, uid) {
			return [...(liked[`${uid}:${collection}`] ?? [])];
		},
		async reportRoom(r) {
			state.roomLog.push({ op: 'reportRoom', args: structuredClone(r) });
		},
		async getTutors() {
			if (seed.tutorsDelayMs) await new Promise((r) => setTimeout(r, seed.tutorsDelayMs));
			if (seed.tutorsFail) throw new Error('unavailable');
			return structuredClone(tutors);
		},
		async saveTutor(id, data) {
			tutorWrite('saveTutor', { id, data });
			const i = tutors.findIndex((x) => x.id === id);
			if (i >= 0) tutors[i] = { id, data: { ...tutors[i].data, ...structuredClone(data) } };
			else tutors.unshift({ id, data: structuredClone(data) });
		},
		async deleteTutor(id) {
			tutorWrite('deleteTutor', { id });
			const i = tutors.findIndex((x) => x.id === id);
			if (i >= 0) tutors.splice(i, 1);
		},
		async reportTutor(r) {
			tutorWrite('reportTutor', r);
		},
		async setFavoriteTutor(me, tutorId, on) {
			tutorWrite('setFavoriteTutor', { me, tutorId, on });
			const u = users[me];
			if (u) {
				const cur = new Set(((u.profile?.doc as { favoriteTutors?: string[] } | undefined)?.favoriteTutors ?? []) as string[]);
				if (on) cur.add(tutorId);
				else cur.delete(tutorId);
				u.profile = { ...DEFAULT_PROFILE, ...(u.profile ?? {}), doc: { ...(u.profile?.doc as object | undefined), favoriteTutors: [...cur] } };
			}
		},
		async reportContent(r) {
			state.communityLog.push({ op: 'reportContent', args: structuredClone(r) });
		},
		async saveLessonToLibrary(lesson, uid, opts) {
			state.communityLog.push({ op: 'saveLessonToLibrary', args: { id: lesson.id, uid, ...(opts?.favorite ? { favorite: true } : {}) } });
			const key = `${uid}:${String(lesson.originalAuthorId ?? lesson.userId)}:${String(lesson.title)}`;
			if (savedLessons.has(key)) return false;
			savedLessons.add(key);
			const id = `copy_${savedLessons.size}`;
			(seed.userLessons ??= {})[id] = { ...structuredClone(lesson), id, userId: uid, originalAuthorId: lesson.originalAuthorId ?? lesson.userId, isPublic: false, isFavorite: opts?.favorite === true, isLocal: false, createdAt: new Date().toISOString() };
			return true;
		},
		async updateLessonFlags(lessonId, fields) {
			const d = seed.userLessons?.[lessonId];
			if (seed.lessonWritesFail) throw Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' });
			if (!d || d.userId !== current) throw Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' });
			Object.assign(d, fields);
			state.lessonWrites.push({ op: 'update', id: lessonId, fields: { ...fields } });
		},
		async deleteLesson(lessonId) {
			const d = seed.userLessons?.[lessonId];
			if (seed.lessonWritesFail || !d || d.userId !== current) throw Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' });
			delete seed.userLessons?.[lessonId];
			state.lessonWrites.push({ op: 'delete', id: lessonId });
		},
		async addLessonToPlaylist(uid, playlistId, lesson) {
			const p = materialisePlaylist(uid, playlistId);
			if (seed.playlistWritesFail) throw Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' });
			if (!p) throw Object.assign(new Error('not found'), { code: 'not-found' });
			if (!p.lessonIds.includes(lesson.id)) p.lessonIds.push(lesson.id);
			p.thumbnailUrl = lesson.imageUrl ?? '';
			state.playlistWrites.push({ op: 'add', uid, playlistId, lessonId: lesson.id });
			notifyPlaylists(uid);
		},
		async addLessonsToDownloadsPlaylist(uid, language, lessons) {
			if (seed.playlistWritesFail) throw Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' });
			const { downloadsPlaylistDoc } = await import('../domain/downloads');
			const d = downloadsPlaylistDoc(language, lessons);
			const docs = (seed.playlistDocs ??= {});
			const key = `${uid}/${d.id}`;
			const p = (docs[key] ??= { name: d.name, kind: d.kind, language, lessonIds: [] });
			for (const id of d.lessonIds) if (!p.lessonIds.includes(id)) p.lessonIds.push(id);
			p.thumbnailUrl = d.thumbnailUrl;
			state.playlistWrites.push({ op: 'downloads', uid, playlistId: d.id, lessonIds: [...d.lessonIds], doc: { ...d } });
			notifyPlaylists(uid);
		},
		async addLessonsToPlaylist(uid, playlistId, lessons) {
			const p = materialisePlaylist(uid, playlistId);
			if (seed.playlistWritesFail) throw Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' });
			if (!p) throw Object.assign(new Error('not found'), { code: 'not-found' });
			for (const l of lessons) if (!p.lessonIds.includes(l.id)) p.lessonIds.push(l.id);
			p.thumbnailUrl = lessons[0]?.imageUrl ?? '';
			state.playlistWrites.push({ op: 'add', uid, playlistId, lessonIds: lessons.map((l) => l.id) });
			notifyPlaylists(uid);
		},
		async createPlaylistWithLessons(uid, name, language, lessons) {
			if (seed.playlistWritesFail) throw Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' });
			const id = `new_${Object.keys(seed.playlistDocs ?? {}).length + 1}`;
			(seed.playlistDocs ??= {})[`${uid}/${id}`] = { name: name.trim(), language, lessonIds: lessons.map((l) => l.id), thumbnailUrl: lessons[0]?.imageUrl ?? '' };
			state.playlistWrites.push({ op: 'create', uid, playlistId: id, lessonIds: lessons.map((l) => l.id), name: name.trim() });
			notifyPlaylists(uid);
			return id;
		},
		async createPlaylistWithLesson(uid, name, lesson) {
			if (seed.playlistWritesFail) throw Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' });
			const id = `new_${Object.keys(seed.playlistDocs ?? {}).length + 1}`;
			(seed.playlistDocs ??= {})[`${uid}/${id}`] = { name: name.trim(), language: lesson.language, lessonIds: [lesson.id], thumbnailUrl: lesson.imageUrl ?? '' };
			state.playlistWrites.push({ op: 'create', uid, playlistId: id, lessonId: lesson.id, name: name.trim() });
			notifyPlaylists(uid);
			return id;
		},
		async saveImportedLesson(doc) {
			state.importWrites.push(structuredClone(doc));
			if (seed.lessonWritesFail) throw Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' });
			(seed.userLessons ??= {})[String(doc.id)] = structuredClone(doc);
		},
		async saveGeneratedLesson(doc) {
			state.storyWrites.push(structuredClone(doc));
			(seed.userLessons ??= {})[String(doc.id)] = structuredClone(doc);
		},
		async searchCommunity(kind, query, language) {
			const key = language.split('-')[0].toLowerCase();
			const list = kind === 'lessons' ? (seed.communityLessons?.[key] ?? []) : (forum[key] ?? []);
			const field = kind === 'lessons' ? 'title' : 'content';
			return structuredClone(list.filter((d) => String(d.data[field] ?? '') >= query && String(d.data[field] ?? '') <= `${query}\uf8ff`).slice(0, 20));
		},
		async getIdToken() {
			return current ? `fake-id-token-${current}` : null;
		},
		async deleteAccount() {
			state.deleteAttempts += 1;
			const r = seed.deleteResult ?? 'ok';
			if (r === 'ok' && current) {
				state.deletedAccounts.push(current);
				delete users[current];
				current = null;
				emitSession();
			}
			return r;
		},
		async getUserDoc(uid) {
			return seed.userDocs?.[uid] ?? (users[uid]?.profile ? ((users[uid].profile as Profile).doc ?? null) : null);
		},
		async setAuthDisplayName(name) {
			state.authNames.push(name);
		},
		async setAuthPhotoUrl(url) {
			state.authPhotos.push(url);
		},
		async updateProfile(uid, fields) {
			state.profileUpdates.push({ uid, fields: structuredClone(fields) });
			const sp = splitProfileFields(fields);
			state.profileWrites.push({ uid, public: structuredClone(sp.public), private: structuredClone(sp.private) });
			const p = users[uid];
			if (p) p.profile = { ...DEFAULT_PROFILE, ...(p.profile ?? {}), ...(fields as Partial<Profile>), doc: { ...((p.profile?.doc as Record<string, unknown>) ?? {}), ...fields } };
		},
		watchVocabulary(uid, cb) {
			state.listeners += 1;
			let set = vocabCbs.get(uid);
			if (!set) vocabCbs.set(uid, (set = new Set()));
			set.add(cb);
			setTimeout(() => emitVocab(uid), 0);
			let active = true;
			return () => {
				if (!active) return;
				active = false;
				state.listeners -= 1;
				set.delete(cb);
			};
		},
		async saveWord(uid, id, write) {
			state.vocabWrites.push({ uid, id, write: structuredClone(write) });
			const prev = vocab[uid]?.[id] ?? {};
			const next: Record<string, unknown> = { ...prev };
			for (const [k, v] of Object.entries(write)) {
				if (typeof v === 'object' && v !== null && '$increment' in v) {
					next[k] = Number(prev[k] ?? 0) + (v as { $increment: number }).$increment;
				} else if (typeof v === 'object' && v !== null && '$serverTimestamp' in v) next[k] = new Date().toISOString();
				else if (typeof v === 'object' && v !== null && '$timestamp' in v) next[k] = (v as { $timestamp: string }).$timestamp;
				else next[k] = v;
			}
			(vocab[uid] ??= {})[id] = next;
			emitVocab(uid);
		},
		async getReaderStatusHintSeen(uid) {
			return seed.readerStatusHintSeen?.[uid] === true || state.readerHintWrites.includes(uid);
		},
		async setReaderStatusHintSeen(uid) {
			state.readerHintWrites.push(uid);
		},
		async getReaderAutoMark(uid) {
			const written = state.readerAutoMarkWrites.filter((w) => w.uid === uid).at(-1);
			return written?.mode ?? seed.readerAutoMark?.[uid] ?? null;
		},
		async setReaderAutoMark(uid, mode) {
			state.readerAutoMarkWrites.push({ uid, mode });
		},
		async consumeDictionaryLookup(uid, today) {
			const d = nextDictionaryUsage(state.usage[uid] ?? null, today);
			if (!d.allowed) return false;
			state.usage[uid] = d.op === 'set' ? { ...d.data } : { ...(state.usage[uid] ?? {}), ...d.data };
			return true;
		},
		async getOwnLesson(uid, id) {
			return seed.ownLessons?.[`${uid}/${id}`] ?? null;
		},
		async queryLessons(language, cursor) {
			const all = (seed.lessons ?? []).filter((l) => l.language === language);
			const from = typeof cursor === 'number' ? cursor : 0;
			state.lessonQueries.push({ language, cursor: from });
			const items = all.slice(from, from + 50).map((l) => ({ id: l.id, data: l.data }));
			return { items, next: from + 50 < all.length ? from + 50 : null };
		},
		watchPlaylists(uid, language, cb) {
			const entry = { uid, language, cb };
			playlistWatchers.add(entry);
			setTimeout(() => cb(playlistsFor(uid, language)), 0);
			return () => void playlistWatchers.delete(entry);
		},
		async renamePlaylist(uid, playlistId, name) {
			const p = materialisePlaylist(uid, playlistId);
			if (seed.playlistWritesFail) throw Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' });
			if (!p) throw Object.assign(new Error('No document to update.'), { code: 'not-found' });
			p.name = name;
			state.playlistWrites.push({ op: 'rename', uid, playlistId, name });
			notifyPlaylists(uid);
		},
		async deletePlaylist(uid, playlistId) {
			materialisePlaylist(uid, playlistId);
			if (seed.playlistWritesFail) throw Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' });
			delete seed.playlistDocs?.[`${uid}/${playlistId}`];
			goneKeys.add(`${uid}/${playlistId}`);
			state.playlistWrites.push({ op: 'delete', uid, playlistId });
			notifyPlaylists(uid);
		},
		async listOwnLessons(uid, language) {
			if (seed.ownLessonsFail) throw new Error('offline');
			const when = (d: Record<string, unknown>) => {
				const v = d.createdAt as { seconds?: number } | string | undefined;
				return typeof v === 'string' ? Date.parse(v) || 0 : (v?.seconds ?? 0) * 1000;
			};
			const mine = Object.entries(seed.userLessons ?? {})
				.filter(([, d]) => d.userId === uid && d.language === language)
				.sort((a, b) => when(b[1]) - when(a[1]));
			// Read in pages of OWN_LESSON_PAGE, as the real backend does (a single page would hide the rest).
			return readAllPages(async (cursor: number | null) => {
				const from = cursor ?? 0;
				state.pageReads.push({ list: 'ownLessons', from, size: OWN_LESSON_PAGE });
				return { items: mine.slice(from, from + OWN_LESSON_PAGE).map(([id, d]) => ({ id, data: structuredClone(d) })), next: from + OWN_LESSON_PAGE < mine.length ? from + OWN_LESSON_PAGE : null };
			});
		},
		async searchSystemLessons(keyword) {
			state.systemSearches.push(keyword);
			const hit = seed.systemSearch?.[keyword];
			if (hit?.delayMs) await new Promise((r) => setTimeout(r, hit.delayMs));
			if (hit?.fail) throw new Error('offline');
			return (hit?.docs ?? []).map((d) => ({ id: d.id, data: structuredClone(d.data) }));
		},
		async listPlaylists(uid, language) {
			const all = playlistsFor(uid, language);
			return readAllPages(async (cursor: number | null) => {
				const from = cursor ?? 0;
				state.pageReads.push({ list: 'playlists', from, size: PLAYLIST_PAGE });
				return { items: all.slice(from, from + PLAYLIST_PAGE).map((p) => ({ id: p.id, name: p.name, kind: p.kind })), next: from + PLAYLIST_PAGE < all.length ? from + PLAYLIST_PAGE : null };
			});
		},
		async sendAnalyticsBatch(id, payload) {
			if (state.analyticsFail) return 'retry';
			const ruleOk = validAnalyticsBatch(id, payload, current);
			state.analytics.push({ id, payload: structuredClone(payload), authUid: current, ruleOk });
			return ruleOk ? 'ok' : 'denied';
		},
		async getAnalyticsEnabled(uid) {
			return seed.analyticsEnabled?.[uid] ?? null;
		},
		async setAnalyticsEnabled(uid, enabled) {
			const data = { enabled };
			state.analyticsPreferenceWrites.push({ uid, data, ruleOk: validAnalyticsPreference(uid, current, data) });
		},
		async getVocabularyPage(uid, cursor, pageSize) {
			const size = pageSize ?? seed.vocabPageSize ?? 1000;
			const ids = Object.keys(vocab[uid] ?? {}).sort(); // documentId order
			const from = typeof cursor === 'number' ? cursor : 0;
			state.vocabPages.push({ uid, cursor: cursor ?? null, size });
			const slice = ids.slice(from, from + size);
			return {
				items: slice.map((id) => ({ id, data: structuredClone(vocab[uid][id]) })),
				next: slice.length < size ? null : from + size
			};
		},
		async writeVocabulary(uid, entries) {
			for (const e of entries) {
				state.vocabSets.push({ uid, id: e.id, data: structuredClone(e.data) });
				(vocab[uid] ??= {})[e.id] = { ...(vocab[uid]?.[e.id] ?? {}), ...structuredClone(e.data) };
			}
			emitVocab(uid);
		},
		async deleteVocabulary(uid, id) {
			state.vocabDeletes.push({ uid, id });
			delete vocab[uid]?.[id];
			emitVocab(uid);
		},
		async addXp(uid, xp) {
			state.xp[uid] = (state.xp[uid] ?? 0) + xp;
		},
		addXpOnUnload(uid, xp, idToken) {
			state.xp[uid] = (state.xp[uid] ?? 0) + xp;
			state.xpUnloads.push({ uid, xp, idToken });
			return Promise.resolve(true);
		},
		async recordActivity(uid, write) {
			state.activityBeats.push({ uid, write: structuredClone(write) });
		},
		async logStreakReminderEvent(uid, id, data) {
			state.reminderEvents.push({ uid, id, data: structuredClone(data) });
		},
		async getInterestTopics(uid, languageKey) {
			return structuredClone(seed.interestTopics?.[`${uid}:${languageKey}`] ?? []);
		},
		async writeInterestTopics(uid, languageKey, writes) {
			if (seed.interestWritesFail) return false;
			state.interestWrites.push({ uid, languageKey, writes: structuredClone(writes) });
			return true;
		},
		async getRecentLessonIds(uid, limit) {
			return (seed.recentLessons?.[uid] ?? []).slice(0, limit);
		},
		async migrateGuest(uid, journal, guestId) {
			const key = `${uid}:${guestId}`;
			if (!state.migrated.has(key)) {
				state.migrated.add(key);
				state.migrations.push({ uid, guestId, journal: structuredClone(journal) });
			}
			clearMigrated(browserPrefs());
			return true;
		}
	};
}
