// The seam between the UI and Firebase. Components and controllers only see this interface.
// The real implementation (real-backend.ts) lazy-loads the Firebase SDK; end-to-end tests swap in an
// in-memory fake (fake-backend.ts) at build mode "e2e" only, so no test hook ships in production.
import type { PersonCard } from '../domain/people';
import type { LeaderboardQuery, PublicUserCard } from '../domain/social';
import type { StreakState } from '../domain/streak';
import type { SyncPlan } from '../domain/streak-sync';
import type { ActionPlan } from '../domain/streak-repair';
import type { VocabularyWrite } from '../domain/vocabulary';
import type { Journal } from '../domain/guest';
import type { AdminWrite } from '../domain/admin-writes';

export interface SessionUser {
	uid: string;
	email: string | null;
	displayName: string | null;
	photoUrl?: string | null;
	/** 'google.com' | 'password' | ... (first provider). */
	provider?: string;
	emailVerified: boolean;
}

/** The slice of `users/{uid}` the reader needs (read once, as Flutter does). */
export interface Profile {
	isPremium: boolean;
	nativeLanguage: string;
	currentLanguage: string;
	targetLanguages: string[];
	languageLevels: Record<string, string>;
	displayName: string;
	email: string;
	topics: string[];
	learningGoal: string | null;
	birthDate: string | null;
	/** The whole users/{uid} document (own profile screens only; Timestamps as {seconds, nanoseconds}). */
	doc: Record<string, unknown>;
}

export interface VocabularyDocRaw {
	id: string;
	data: Record<string, unknown>;
}

/** One `users/{uid}/playlists/{id}` document, as the Library lists it. */
export interface PlaylistSummary {
	id: string;
	name: string;
	kind: string | null;
	lessonIds: string[];
	thumbnailUrl: string;
}

/** Flutter's AuthBloc mapping: no-account = auth/user-not-found, invalid = invalid-credential or wrong-password. */
export type EmailSignInResult = 'ok' | 'unverified' | 'invalid' | 'no-account' | 'invalid-email' | 'disabled' | 'too-many-requests' | 'error';
export type RegisterResult = 'ok' | 'email-in-use' | 'weak-password' | 'invalid-email' | 'error';

export type GameWhere = [field: string, op: '==' | '>', value: unknown];

/** An admin port query: a collection path (or a collection group id when `group`), filters, order, cursors and a limit. Values use the
 * {$timestamp: iso} placeholder for Timestamps, as the game seam does. */
export interface AdminQuery {
	path: string;
	group?: boolean;
	where?: Array<[field: string, op: '==' | '<' | '<=' | '>' | '>=' | 'in', value: unknown]>;
	orderBy?: Array<[field: string, dir: 'asc' | 'desc']>;
	startAt?: unknown[];
	endAt?: unknown[];
	limit?: number;
}
/** A document from an admin query: its id, full path (`users/u1/activeDays/2026-11-01`) and plain data (Timestamps as {seconds, nanoseconds}). */
export interface AdminDoc {
	id: string;
	path: string;
	data: Record<string, unknown>;
}

/** 'blocked': the browser refused the popup (auth/popup-blocked); the person can allow pop-ups and tap again. */
export type PopupSignInResult = 'ok' | 'cancelled' | 'blocked' | 'error';

export interface Backend {
	/** Fires once with the restored session (or null), then on every change. */
	onSession(cb: (user: SessionUser | null) => void): () => void;
	/**
	 * Loads what the sign-in popups need ahead of the tap (the Auth SDK), so signInWith* can open its popup in the same task as the click.
	 * Call it when a sign-in dialog or page opens. A popup that opens after a slow download is blocked by the browser.
	 */
	warmUp?(): void;
	signInWithGoogle(): Promise<PopupSignInResult>;
	/** Firebase OAuthProvider('apple.com') in a popup. Only called when the Apple flag is on (it needs an Apple Services ID). */
	signInWithApple(): Promise<PopupSignInResult>;
	signInWithEmail(email: string, password: string): Promise<EmailSignInResult>;
	signOut(): Promise<void>;
	/** AuthService.signUp: create the account and users/{uid} (Flutter's registration doc), send the verification email, sign out. */
	registerWithEmail(email: string, password: string, displayName: string): Promise<RegisterResult>;
	resendVerification(email: string, password: string): Promise<'sent' | 'verified' | 'error'>;
	resetPassword(email: string): Promise<boolean>;
	/** Creates users/{uid} with Flutter's defaults when it is missing (Google first sign-in, recovered account). */
	createProfile(user: SessionUser, kind: 'google' | 'recovery' | 'apple'): Promise<void>;
	/**
	 * Deletes the Firebase Auth account the way Flutter does when analytics are available: `user.delete()` only. The `users/{uid}` document is
	 * NOT removed today: no Cloud Functions are deployed (see ARCHITECTURE.md, known backend gap); the rules forbid a client deleting it. 'requires-recent-login'
	 * means Firebase wants a fresh sign-in first.
	 */
	deleteAccount(): Promise<'ok' | 'requires-recent-login' | 'error'>;
	/** The Firebase ID token for server calls (Supabase functions), or null when nobody is signed in. */
	getIdToken(): Promise<string | null>;
	/** Any user's public document (the rules allow it). Callers must not render fields that are private in practice (email, location). */
	getUserDoc(uid: string): Promise<Record<string, unknown> | null>;
	/** Mirrors a name change onto the Firebase Auth user, as AuthUpdateUser does. */
	setAuthDisplayName(name: string): Promise<void>;
	/** Mirrors a new profile photo URL onto the Firebase Auth user, as AuthUpdateUser does. */
	setAuthPhotoUrl(url: string): Promise<void>;
	/** `users/{uid}` update with plain fields (onboarding: currentLanguage, targetLanguages, languageLevels, nativeLanguage). */
	updateProfile(uid: string, fields: Record<string, unknown>): Promise<void>;
	/** null when the profile document does not exist. */
	getProfile(uid: string): Promise<Profile | null>;
	/** Whole-collection listener, filtered on the client like Flutter (reader_screen_web.dart:805-850). */
	watchVocabulary(uid: string, cb: (docs: VocabularyDocRaw[]) => void, onError?: (e: unknown) => void): () => void;
	saveWord(uid: string, cleanId: string, write: VocabularyWrite): Promise<void>;
	/** `users/{uid}/preferences/reader.hasSeenStatusHint` (false when the document or field is missing or unreadable). */
	getReaderStatusHintSeen(uid: string): Promise<boolean>;
	/** Merge-sets `hasSeenStatusHint: true` into `users/{uid}/preferences/reader`. */
	setReaderStatusHintSeen(uid: string): Promise<void>;
	/** `users/{uid}/preferences/reader.autoMarkMode` (the enum name; null when the document or field is missing or unreadable). */
	getReaderAutoMark(uid: string): Promise<string | null>;
	/** Merge-sets `autoMarkMode` and `autoMarkOnSwipe` (true for any mode but off) into `users/{uid}/preferences/reader`. */
	setReaderAutoMark(uid: string, mode: string): Promise<void>;
	/** The `usage/dictionary_limit` transaction. false = limit reached (or any error, as in Flutter). */
	consumeDictionaryLookup(uid: string, today: string): Promise<boolean>;
	/** `users/{uid}/lessons/{id}`: the signed-in user's own lesson (raw document), or null. */
	getOwnLesson(uid: string, lessonId: string): Promise<Record<string, unknown> | null>;
	/**
	 * Public lessons for a language, newest first, 50 per page. `cursor` is the opaque value returned by the previous
	 * page (a Firestore DocumentSnapshot, so mixed Timestamp and string createdAt values paginate correctly).
	 */
	queryLessons(language: string, cursor: unknown | null): Promise<{ items: VocabularyDocRaw[]; next: unknown | null }>;
	/** `LessonService.getLessons`: `lessons` where userId == uid and language == language, newest first (100). Timestamps as {seconds, nanoseconds}. Rejects on a read error. */
	listOwnLessons(uid: string, language: string): Promise<VocabularyDocRaw[]>;
	/**
	 * LibrarySearchDelegate._searchFirestore: `lessons` whose `title_lower` starts with `keyword` (lower case), written by a system author
	 * (userId in admin, system_native, system, system_course), at most 15. Public read, so guests may call it. Rejects on a read error.
	 */
	searchSystemLessons(keyword: string): Promise<VocabularyDocRaw[]>;
	/** users/{uid}/playlists where language == language, newest update first. */
	listPlaylists(uid: string, language: string): Promise<Array<{ id: string; name: string; kind: string | null }>>;
	/**
	 * Writes one analyticsJournal batch. Guest batches (uid '') use the unauthenticated REST API, so the Firestore SDK is
	 * not loaded for guests; signed-in batches use the SDK. 'denied' = permission-denied (a permanently invalid batch).
	 */
	sendAnalyticsBatch(id: string, payload: Record<string, unknown>): Promise<'ok' | 'denied' | 'retry'>;
	/** analyticsPreferences/{uid}.enabled, or null when unset. */
	getAnalyticsEnabled(uid: string): Promise<boolean | null>;
	setAnalyticsEnabled(uid: string, enabled: boolean): Promise<void>;
	/**
	 * One page of users/{uid}/vocabulary ordered by documentId (Flutter: 1,000 per page, startAfterDocument).
	 * `cursor` is the opaque value from the previous page; `next` is null on the last page.
	 */
	getVocabularyPage(uid: string, cursor: unknown | null, pageSize?: number): Promise<{ items: VocabularyDocRaw[]; next: unknown | null }>;
	/** Merge-sets vocabulary documents (`set(..., merge: true)`), in batches of at most 450. `$timestamp` placeholders become Timestamps. */
	writeVocabulary(uid: string, entries: Array<{ id: string; data: Record<string, unknown> }>): Promise<void>;
	deleteVocabulary(uid: string, id: string): Promise<void>;
	/**
	 * One Firestore transaction over `users/{uid}/streakState/current` and `users/{uid}` (StreakTracker._syncPending).
	 * `plan` gets the two documents as read inside the transaction (Timestamps as {seconds, nanoseconds}) and returns what to write;
	 * it may run more than once, so it must be pure. Rejects when offline or on a rules error.
	 */
	runStreakTransaction(uid: string, plan: (stateDoc: Record<string, unknown> | null, userDoc: Record<string, unknown> | null) => SyncPlan): Promise<StreakState>;
	/**
	 * The same transaction for repairWithCoins and planRestDay: `plan` returns what to write (and what to hand back), or null to write nothing.
	 * Writes streakState/current, streakDays, streakRepairs, streakEvents and (when `user` is set) a merge into users/{uid}. Resolves null when `plan` did; rejects on a rules error or offline.
	 */
	runStreakAction<T>(uid: string, plan: (stateDoc: Record<string, unknown> | null, userDoc: Record<string, unknown> | null) => ActionPlan<T> | null): Promise<T | null>;
	/** AuthIncrementLessonsCompleted: `users/{uid}` merge {lessonsCompleted, todayLessonsCompleted, lastLessonDate: Timestamp}. */
	setLessonCounters(uid: string, c: { lessonsCompleted: number; todayLessonsCompleted: number; lastLessonDate: Date }): Promise<void>;
	/** AuthBloc._onAuthIncrementSpeakingPracticesCompleted: `users/{uid}` merge of todaySpeakingPracticesCompleted and lastSpeakingPracticeDate. */
	setSpeakingCounters(uid: string, c: { todaySpeakingPracticesCompleted: number; lastSpeakingPracticeDate: Date }): Promise<void>;
	/** AuthBloc._onAuthIncrementPronunciationsCompleted: `users/{uid}` merge of pronunciationsCompleted, todayPronunciationsCompleted and lastPronunciationDate. */
	setPronunciationCounters(uid: string, c: { pronunciationsCompleted: number; todayPronunciationsCompleted: number; lastPronunciationDate: Date }): Promise<void>;
	/** ContentSpeakingPracticeService.saveAttempt: add to `users/{uid}/contentSpeakingAttempts` (placeholders resolved). Never rejects, like Flutter. */
	addContentSpeakingAttempt(uid: string, data: Record<string, unknown>): Promise<void>;
	/** `_logActivitySession`: users/{uid}/activity_log/{dateId} merge {date: now, totalMinutes += minutes, totalXP += xp, lastActive: server time, lessonsInteracted: arrayUnion([lessonId])}. */
	logActivitySession(uid: string, dateId: string, a: { minutes: number; xp: number; lessonId: string }): Promise<void>;
	/** PlacementItemBankService.loadApprovedBank: `placementItemBanks/{code}/items` where reviewStatus == approvedHuman (Timestamps as {seconds, nanoseconds}). */
	loadPlacementBank(code: string): Promise<Array<{ id: string; data: Record<string, unknown> }>>;
	/** PlacementProfileService.saveInitialAssessment: one batch, `users/{uid}/placementProfiles/{code}` (merge) and a new `attempts` document. Never rejects (Flutter logs and moves on). */
	savePlacementAssessment(uid: string, code: string, docs: { profile: Record<string, unknown>; attempt: Record<string, unknown> }): Promise<void>;
	/** PlacementProfileService.saveLearnerSelectedPrior: `users/{uid}/placementProfiles/{code}` merge. Never rejects. */
	savePlacementPrior(uid: string, code: string, doc: Record<string, unknown>): Promise<void>;
	/** A user playlist: `users/{uid}/playlists/{id}` (name, kind, lessonIds), or null. */
	getPlaylist(uid: string, id: string): Promise<{ id: string; name: string; kind: string | null; lessonIds: string[]; language?: string | null } | null>;
	/** Live `users/{uid}/playlists` of a language, newest update first (50), as the Library's playlists section streams them. Returns the unsubscribe function. */
	watchPlaylists(uid: string, language: string, cb: (playlists: PlaylistSummary[]) => void, onError?: (e: unknown) => void): () => void;
	/** Library rename: `users/{uid}/playlists/{id}` update {name}. Rejects when the write is refused. */
	renamePlaylist(uid: string, playlistId: string, name: string): Promise<void>;
	/** Library delete: removes `users/{uid}/playlists/{id}`; the lessons inside are not touched. Rejects when the write is refused. */
	deletePlaylist(uid: string, playlistId: string): Promise<void>;
	/** `replacePlaylistLessonOrder`: `users/{uid}/playlists/{id}` update {lessonIds: <trimmed, de-duplicated ids>, updatedAt: server time}. Rejects when the playlist does not exist or the write is refused (Firestore `update`). */
	replacePlaylistLessonOrder(uid: string, playlistId: string, lessonIds: string[]): Promise<void>;
	/** `removeLessonFromPlaylist`: same document, update {lessonIds: arrayRemove([lessonId]), updatedAt: server time}. Rejects like the above. */
	removeLessonFromPlaylist(uid: string, playlistId: string, lessonId: string): Promise<void>;
	/** `quiz_levels/{id}`: the authored questions of one level (raw), or null. */
	getQuizLevel(id: string): Promise<{ id: string; topic: string; questions: unknown[] } | null>;
	/** Public cards (whitelisted fields only, never email or location) of up to 10 users per query, in the given order; missing users are skipped. */
	getPublicUsers(ids: string[]): Promise<PublicUserCard[]>;
	/** The first `limit` users other than `excludeUid` (JourneyScreen's recommended friends), as public cards. */
	suggestUsers(excludeUid: string, limit: number): Promise<PublicUserCard[]>;
	/** One page of the leaderboard, best xp first, as public cards. `cursor` is opaque (null for the first page); `next` is null on the last page. */
	queryLeaderboard(q: LeaderboardQuery, cursor: unknown | null): Promise<{ items: PublicUserCard[]; next: unknown | null }>;
	/** UserService.followUser / unfollowUser: one batch, `following` on my document and `followers` on the target's. */
	setFollow(me: string, target: string, follow: boolean): Promise<void>;
	/**
	 * NotificationService / the Activity and System screens: `users/{uid}/notifications` where type in `types`, newest first, at most `limit`
	 * (Timestamps as {seconds, nanoseconds}). Needs the (type, timestamp) index the Flutter app already uses.
	 */
	watchNotifications(uid: string, types: string[], limit: number, cb: (docs: VocabularyDocRaw[]) => void, onError?: (e: unknown) => void): () => void;
	/** getUnreadCountByTypeStream: the number of unread notifications of those types, counted up to 101 (the UI shows 99+). */
	watchUnreadNotificationCount(uid: string, types: string[], cb: (count: number) => void, onError?: (e: unknown) => void): () => void;
	/** `markAsRead` for each id: one batch of updates `{isRead: true}`. Rejects on a rules error. */
	markNotificationsRead(uid: string, ids: string[]): Promise<void>;
	/** UserService.blockUser: one batch on `users/{me}`: blockedUsers arrayUnion([target]), following and friends arrayRemove([target]). */
	blockUser(me: string, target: string): Promise<void>;
	/** UserService.unblockUser: `users/{me}` update {blockedUsers: arrayRemove([target])}. */
	unblockUser(me: string, target: string): Promise<void>;
	/** UserService.reportUser: `reports` add {targetId, type: 'user', reporterId, reason, timestamp: server time, status: 'pending'}. */
	reportUser(me: string, target: string, reason: string): Promise<void>;
	/** SettingsDialogs.showReportBugDialog: `bug_reports` add {title, description, severity, status: 'open', userId, userEmail, createdAt: server time}. */
	submitBugReport(r: { title: string; description: string; severity: 'low' | 'medium' | 'high' | 'critical'; userId: string; userEmail: string | null }): Promise<void>;
	/** ProfileDataExporter: users/{uid} with its vocabulary and masteryEvidence subcollections, timestamps as ISO strings. */
	exportUserData(uid: string): Promise<{ profile: Record<string, unknown>; vocabulary: Record<string, unknown>[]; masteryEvidence: Record<string, unknown>[] }>;
	/**
	 * Web push (PushTokenService, web branch). `pushSupported`: firebase/messaging isSupported() and the app's own service worker can be used
	 * (false in dev, where no worker is registered). `pushToken` gets this browser's FCM token with the app's /service-worker.js registration;
	 * `pushRegisterToken` / `pushRemoveToken` are the web-tools 'register-push' / 'remove-push' actions; `pushDeleteToken` is the SDK's deleteToken.
	 */
	pushSupported(): Promise<boolean>;
	pushPermission(): Promise<'granted' | 'denied' | 'default'>;
	pushRequestPermission(): Promise<'granted' | 'denied' | 'default'>;
	pushToken(): Promise<string | null>;
	pushRegisterToken(token: string): Promise<void>;
	pushRemoveToken(token: string): Promise<void>;
	pushDeleteToken(): Promise<void>;
	/** MasteryService.record: `users/{uid}/masteryEvidence/{id}` (merge; with `firstAttemptOnly` only when it does not exist yet, in a transaction). Never rejects, like Flutter. */
	recordMasteryEvidence(uid: string, ev: { id: string; data: Record<string, unknown> }, firstAttemptOnly: boolean): Promise<boolean>;
	/** MasteryService.watchEvidence: `users/{uid}/masteryEvidence` where language == code, at most 400 (Timestamps as {seconds}). */
	watchMasteryEvidence(uid: string, language: string, cb: (docs: VocabularyDocRaw[]) => void, onError?: (e: unknown) => void): () => void;
	/** `users/{uid}/placementProfiles/{code}` (PlacementProfileService.loadTrustedAdaptiveLevel reads it). Null when missing or unreadable. */
	getPlacementProfile(uid: string, code: string): Promise<Record<string, unknown> | null>;
	/** PlacementProfileService.loadProof: every document of `users/{uid}/placementProfiles/{code}/attempts`. Rejects when unreadable. */
	getPlacementAttempts(uid: string, code: string): Promise<Array<Record<string, unknown>>>;
	/** `users/{uid}/activity_log/{id}` for each date id (null when absent). */
	getActivityLogs(uid: string, ids: string[]): Promise<Record<string, Record<string, unknown> | null>>;
	/** The quiet recalibration: in one transaction read `users/{uid}/placementProfiles/{code}`, let `update` decide the merge (null: nothing), write it. Never rejects. */
	updatePlacementProfile(uid: string, code: string, update: (existing: Record<string, unknown> | null) => Record<string, unknown> | null): Promise<void>;
	/** QuizService context: up to 30 words the person is learning (status 1 to 4, newest review first) and up to 50 recent quiz sentences, for one language. Never rejects. */
	getQuizContext(uid: string, language: string): Promise<{ vocabulary: string[]; history: string[] }>;
	/** QuizService._saveQuizHistory: one `users/{uid}/quiz_history` document per sentence, in a batch. Never rejects. */
	saveQuizHistory(uid: string, language: string, sentences: string[]): Promise<void>;
	/** PeopleService.getCommunityUsers: the most recently active users (`lastLoginDate` desc, up to `limit`), without me and the blocked, as people cards (no email, birth date or location). Never rejects. */
	getCommunityUsers(me: string, blocked: string[], limit: number): Promise<PersonCard[]>;
	/**
	 * LocationService.getNearbyUsers with the coarse position: latitude box queries on `coarseLocation` and the legacy `location` (60 each), the longitude
	 * tested here, then `countryCode ==` (40) when the boxes are empty. Returns people cards only: no position of anybody leaves the backend. Never rejects.
	 */
	getNearbyPeople(q: { me: string; blocked: string[]; center: { lat: number; lng: number } | null; countryCode: string | null }): Promise<PersonCard[]>;
	// ---- admin (AdminService, bug and user tabs); the rules allow all of this to the admin email only ----
	adminListReports(type: string): Promise<VocabularyDocRaw[]>;
	/** dismissReport (target undefined) or banTarget (target set: `isBanned: true` on it, with the report resolved, in one batch). */
	adminResolveReport(reportId: string, target?: { collection: string; id: string }): Promise<void>;
	adminListBugs(open: boolean): Promise<VocabularyDocRaw[]>;
	adminSetBugStatus(id: string, status: 'open' | 'in_progress' | 'resolved'): Promise<void>;
	/** Users by email prefix, display name prefix, or exact id (at most 10 each). */
	adminSearchUsers(q: string): Promise<VocabularyDocRaw[]>;
	/** LeaderboardTab: the 50 users with the most XP (`xp` descending). Rejects on a read error. */
	adminTopUsers(limit: number): Promise<VocabularyDocRaw[]>;
	/** LeaderboardTab._adjustScore: `users/{uid}.xp = xp` (an update, admin only by the rules). Rejects when refused. */
	adminSetXp(uid: string, xp: number): Promise<void>;
	/** The email in `users/{uid}/private/profile` (admin read), or null. */
	adminPrivateEmail(uid: string): Promise<string | null>;
	/** The newest 50 promo codes. */
	adminListPromoCodes(): Promise<VocabularyDocRaw[]>;
	/** Creates promo codes in one batch (document id = the code). */
	adminCreatePromoCodes(codes: Array<{ id: string; data: Record<string, unknown> }>): Promise<void>;
	adminDeletePromoCode(id: string): Promise<void>;
	/** Promo codes claimed by a user (code ids). */
	adminClaimedCodes(uid: string): Promise<string[]>;
	// ---- admin data ports (features/admin/data/*: analytics, retention, learning, content, import). Reads go to the server (no cache), as the Flutter tabs do;
	// the rules decide what they return. Writes are limited to the paths in domain/admin-writes.ts (checked here before anything is sent). ----
	adminGetDoc(path: string): Promise<Record<string, unknown> | null>;
	adminQuery(q: AdminQuery): Promise<AdminDoc[]>;
	/** A count aggregation over the same query shape. */
	adminCount(q: AdminQuery): Promise<number>;
	/** One batch; rejects without sending anything when a path is not allowed. Returns each written document id (the new one for 'add'). */
	adminWrite(ops: AdminWrite[]): Promise<string[]>;
	// ---- games (WordDuelService, MatchmakingService): thin document access under `games/`; the rules of the games are in domain/games.ts ----
	// Paths are '/'-separated and must start with "games/". Written timestamps are {$timestamp: iso} or {$serverTimestamp: true}; read ones are {seconds}.
	gameGet(path: string): Promise<Record<string, unknown> | null>;
	gameWatch(path: string, cb: (data: Record<string, unknown> | null) => void, onError?: (e: unknown) => void): () => void;
	gameWatchQuery(collection: string, where: GameWhere[], cb: (docs: VocabularyDocRaw[]) => void, onError?: (e: unknown) => void): () => void;
	gameQuery(collection: string, where: GameWhere[], limit: number): Promise<VocabularyDocRaw[]>;
	/** MatchmakingService.getLeaderboard: `games/{gameKey}/leaderboards` ordered by `xpFromGames` descending, at most `limit` (Flutter: 20). Rejects on a read error. */
	getGameLeaderboard(gameKey: string, limit: number): Promise<VocabularyDocRaw[]>;
	/** A fresh document id in the collection (Firestore `doc()` without writing). */
	gameNewId(collection: string): Promise<string>;
	gameSet(path: string, data: Record<string, unknown>, merge?: boolean): Promise<void>;
	/** Deletes one document (the person's own matchmaking entry). */
	gameDelete(path: string): Promise<void>;
	gameUpdate(path: string, data: Record<string, unknown>): Promise<void>;
	/** Reads the document in a transaction, calls `fn(data)` and writes what it returns (null: write nothing) with update, or a merge `set` when `how` is 'merge'. */
	gameTransact(path: string, fn: (data: Record<string, unknown> | null) => Record<string, unknown> | null, how?: 'update' | 'merge'): Promise<void>;
	// ---- live rooms (SpeakService, RoomBloc): Firestore side only; the audio runs through LiveKit (features/rooms/transport.ts) ----
	/** Live `rooms`, newest first (the list screen). */
	watchRooms(cb: (docs: VocabularyDocRaw[]) => void, onError?: (e: unknown) => void): () => void;
	/** One live room document; null when it does not exist. */
	watchRoom(roomId: string, cb: (doc: VocabularyDocRaw | null) => void, onError?: (e: unknown) => void): () => void;
	/** Whether a room document with this id exists (id collisions when creating). */
	roomExists(roomId: string): Promise<boolean>;
	/** `createRoom`: sets `rooms/{id}`, and with a `secret` also `rooms/{id}/private/secret`, in ONE batch. Rejects when the rules refuse (hostId must be me). */
	createRoom(roomId: string, data: Record<string, unknown>, secret?: Record<string, unknown>): Promise<void>;
	/** The `_onJoinRoom` transaction. Rejects with Error('BANNED_USER') or Error('ROOM_MISSING'), or a Firestore error. */
	joinRoom(roomId: string, member: Record<string, unknown>): Promise<void>;
	/** The leave transaction (no-op when I am not a member). */
	leaveRoom(roomId: string, uid: string): Promise<void>;
	/** The host's kick transaction: removes the member and adds them to `bannedUserIds`. */
	kickFromRoom(roomId: string, uid: string): Promise<void>;
	/** A banned person's "Request Entry": arrayUnion on `joinRequests`. */
	requestRejoin(roomId: string, request: Record<string, unknown>): Promise<void>;
	/** The host's approve (unban and drop the request) or deny (drop the request). */
	resolveRejoin(roomId: string, uid: string, approve: boolean): Promise<void>;
	/** The host closes the room: the room document and its `private/secret`, in one batch. */
	deleteRoom(roomId: string): Promise<void>;
	/**
	 * `rooms/{id}` update (the RoomBloc feature, lock, rename and spotlight events): plain fields, then arrayUnion / arrayRemove per field. The rules
	 * decide who may change what (most of it is host only). Rejects when they refuse.
	 */
	updateRoom(roomId: string, fields: Record<string, unknown>, arrays?: { union?: Record<string, unknown[]>; remove?: Record<string, unknown[]> }): Promise<void>;
	/**
	 * The page is closing (pagehide): removes exactly `member` (my entry as stored) from `members` with `memberCount - 1`, in one Firestore REST commit
	 * sent with `keepalive`, so it can finish after the page is gone. Synchronous and fire and forget: it needs an ID token fetched earlier.
	 */
	leaveRoomOnUnload(roomId: string, member: Record<string, unknown>, idToken: string): void;
	/** WhiteboardService.streamObjects: `rooms/{id}/whiteboards/{owner}/objects`, oldest first (Timestamps as {seconds, nanoseconds}). */
	watchBoard(roomId: string, owner: string, cb: (docs: VocabularyDocRaw[]) => void, onError?: (e: unknown) => void): () => void;
	/** addObject: `set` of the object (`createdAt` in ms is written as a Firestore Timestamp). Only the owner may write a board. */
	setBoardObject(roomId: string, owner: string, id: string, data: Record<string, unknown>): Promise<void>;
	/** updateObjectPosition: `posX`, `posY`. */
	moveBoardObject(roomId: string, owner: string, id: string, x: number, y: number): Promise<void>;
	/** deleteObject (eraser, undo). */
	deleteBoardObject(roomId: string, owner: string, id: string): Promise<void>;
	/** clearBoard: every object of the board, in one batch. */
	clearBoard(roomId: string, owner: string): Promise<void>;
	/** `users/{uid}.blockedUsers` (empty when absent or unreadable). */
	getBlockedUsers(uid: string): Promise<string[]>;
	// ---- practice (PracticeService) ----
	/**
	 * One page (10) of `practice_posts`, newest first. `help`: posts in my NATIVE language (to correct); `community`: posts in the language I learn,
	 * newest first, or only those whose `relatedWords` contain one of my learning words (at most 10 are asked, as Flutter does); `mine`: my own.
	 * `cursor` is opaque (null for the first page); `next` is null on the last page.
	 */
	getPracticePosts(q: { kind: 'help'; language: string } | { kind: 'community'; language: string; words: string[] } | { kind: 'mine'; uid: string }, cursor: unknown | null): Promise<{ items: VocabularyDocRaw[]; next: unknown | null }>;
	/** `practice_posts` add. Rejects when the rules refuse. */
	createPracticePost(data: Record<string, unknown>): Promise<string>;
	/** deletePost: the post and its corrections, in one batch (the rules only let a correction's author delete it). Rejects when refused. */
	deletePracticePost(postId: string): Promise<void>;
	/** Live corrections of a post, newest first. */
	watchCorrections(postId: string, cb: (docs: VocabularyDocRaw[]) => void, onError?: (e: unknown) => void): () => void;
	/** createCorrection: the correction document and `correctionCount += 1` on the post, in one batch. Rejects when refused. */
	createCorrection(postId: string, data: Record<string, unknown>): Promise<void>;
	// ---- private chats (PrivateChatService) ----
	/** Live conversations of a person (`participants` array-contains uid, newest first). */
	watchInbox(uid: string, cb: (docs: VocabularyDocRaw[]) => void, onError?: (e: unknown) => void): () => void;
	/** Live conversations with an unread last message from somebody else (`isRead == false`, `lastSenderId != uid`). */
	watchUnreadChats(uid: string, cb: (docs: VocabularyDocRaw[]) => void, onError?: (e: unknown) => void): () => void;
	/** Live messages of ONE conversation, newest first, at most `limit` (the page grows by re-subscribing with a larger limit). */
	watchMessages(chatId: string, limit: number, cb: (docs: VocabularyDocRaw[]) => void, onError?: (e: unknown) => void): () => void;
	/** `startChat`: the existing conversation id, or a new one created with the deterministic id `a_b`. */
	startChat(a: { me: string; other: string; myName: string; otherName: string; myPhoto: string | null; otherPhoto: string | null }): Promise<string>;
	/**
	 * `sendMessage`: refuses ('blocked') when the other person's document lists me in `blockedUsers`; then writes the message, merges the
	 * parent document (last message, `unreadCount += 1`, participant data) and the receiver's message notification. Rejects when the rules refuse a write.
	 */
	sendChatMessage(a: { chatId: string; senderId: string; text: string; senderName: string; senderPhoto: string | null; otherName: string; otherPhoto: string | null }): Promise<'sent' | 'blocked'>;
	/** `markChatAsRead`: parent `isRead: true, unreadCount: 0`, and the incoming unread messages marked read in one batch. Never rejects. */
	markChatAsRead(chatId: string, me: string): Promise<void>;
	// ---- community (CommunityLessonsService) ----
	/** Live public lessons of a language, newest first, 50 (the shared lessons feed). Documents have Timestamps as {seconds, nanoseconds}. */
	watchCommunityLessons(language: string, cb: (docs: VocabularyDocRaw[]) => void, onError?: (e: unknown) => void): () => void;
	/** Live forum posts of a language, newest first, 50. */
	watchForumPosts(language: string, cb: (docs: VocabularyDocRaw[]) => void, onError?: (e: unknown) => void): () => void;
	/** Live comments of a forum post, oldest first, 100. */
	watchForumComments(postId: string, cb: (docs: VocabularyDocRaw[]) => void, onError?: (e: unknown) => void): () => void;
	/** `lessons/{id}` for a lesson preview (`LessonPreviewCard._loadLesson`): null when it does not exist; rejects after 5 seconds or on a read error. */
	getSharedLesson(id: string): Promise<VocabularyDocRaw | null>;
	/** Live comments of a shared lesson (`lessons/{id}/comments`), newest first, 100 (`getLessonComments`). */
	watchLessonComments(lessonId: string, cb: (docs: VocabularyDocRaw[]) => void, onError?: (e: unknown) => void): () => void;
	/** `addLessonComment`: one batch with the comment document and `commentCount += 1` on the lesson. Rejects when the rules refuse it. */
	addLessonComment(lessonId: string, c: { authorId: string; authorName: string; authorPhoto: string | null; text: string }): Promise<void>;
	/** `incrementLessonViews`: `lessons/{id}.views += 1` (exactly +1, the only change the rules allow other people). Waits 10 seconds at most and never rejects. */
	incrementLessonViews(lessonId: string): Promise<void>;
	/** One forum post, or null. */
	getForumPost(postId: string): Promise<VocabularyDocRaw | null>;
	/** `forum_posts/{id}` set with ForumPost.toMap (`createdAt` is the server time). */
	createForumPost(id: string, data: Record<string, unknown>): Promise<void>;
	/** `forum_posts/{id}` delete (author or admin only by the rules). Never rejects. */
	deleteForumPost(id: string): Promise<void>;
	/** The comment batch: a comment document and `commentCount += 1` on the post. Rejects when the rules refuse it. */
	addForumComment(postId: string, c: { authorId: string; authorName: string; authorPhoto: string; content: string }): Promise<void>;
	/** toggleLike: one batch over `{collection}/{id}/likes/{uid}`, `users/{uid}/liked_{collection}/{id}` and the `likes` counter. Returns the new state; rejects when the rules refuse it. */
	toggleLike(collection: 'lessons' | 'forum_posts', docId: string, uid: string): Promise<boolean>;
	/** The ids the person liked in a collection (`users/{uid}/liked_{collection}`); empty on any error. */
	getLikedIds(collection: 'lessons' | 'forum_posts', uid: string): Promise<string[]>;
	/** `reports` add: {reporterId, contentId, contentType, reason, description, status: 'pending', createdAt}. Never rejects. */
	reportContent(r: { reporterId: string; contentId: string; contentType: string; reason: string; description: string }): Promise<void>;
	/** ReportRoomEvent: `reports` add {roomId, reporterId, reason, description, timestamp (server), status: 'pending'}, as RoomBloc writes it. Rejects on a refusal. */
	reportRoom(r: { roomId: string; reporterId: string; reason: string; description: string }): Promise<void>;
	/** SpeakService.getTutors: `tutors` (at most 100), each {id, data}. */
	getTutors(): Promise<VocabularyDocRaw[]>;
	/** SpeakService.createTutorProfile: `tutors/{id}` set with merge (the rules allow only the owner, id == uid). Rejects on a refusal. */
	saveTutor(id: string, data: Record<string, unknown>): Promise<void>;
	/** SpeakService.deleteTutorProfile: `tutors/{id}` delete (owner only). Rejects on a refusal. */
	deleteTutor(id: string): Promise<void>;
	/** SpeakService.reportTutor: `reports` add {targetId, type: 'tutor_profile', reporterId, reason, timestamp (server), status: 'pending'}. Rejects on a refusal. */
	reportTutor(r: { targetId: string; reporterId: string; reason: string }): Promise<void>;
	/** SpeakService.toggleFavorite: `users/{me}` favoriteTutors arrayUnion or arrayRemove of the tutor id. Rejects on a refusal. */
	setFavoriteTutor(me: string, tutorId: string, on: boolean): Promise<void>;
	/** saveLessonToLibrary: false (nothing written) when the person already has a copy by the same original author and title. */
	saveLessonToLibrary(lesson: Record<string, unknown>, uid: string, opts?: { favorite?: boolean }): Promise<boolean>;
	/** Options menu: `lessons/{id}` update of one or more of {isFavorite, isPublic} (LessonUpdateRequested). Rejects when the rules refuse it (only the owner may). */
	updateLessonFlags(lessonId: string, fields: { isFavorite?: boolean; isPublic?: boolean }): Promise<void>;
	/** Options menu: LessonService.deleteLesson, `lessons/{id}` delete. Rejects when the rules refuse it. */
	deleteLesson(lessonId: string): Promise<void>;
	/** addLessonsToExistingPlaylist: `users/{uid}/playlists/{id}` set (merge) {updatedAt: server time, lessonIds: arrayUnion([id]), thumbnailUrl}. */
	addLessonToPlaylist(uid: string, playlistId: string, lesson: { id: string; imageUrl: string | null }): Promise<void>;
	/** createPlaylistWithLessons: a new `users/{uid}/playlists/{newId}` {id, name, language, createdAt, updatedAt, lessonIds: [id], thumbnailUrl}; resolves to its id. */
	createPlaylistWithLesson(uid: string, name: string, lesson: { id: string; language: string; imageUrl: string | null }): Promise<string>;
	/** addLessonsToDownloadsPlaylist: `users/{uid}/playlists/downloads_<language>` set (merge) {id, name: 'Downloads', language, kind: 'downloads', updatedAt: server time, lessonIds: arrayUnion(ids), thumbnailUrl: first image or ''}. Failures are swallowed by the caller (the audio stays available offline). */
	addLessonsToDownloadsPlaylist(uid: string, language: string, lessons: Array<{ id: string; imageUrl: string | null }>): Promise<void>;
	/** addLessonsToExistingPlaylist for several lessons: one set (merge) {updatedAt, lessonIds: arrayUnion(ids), thumbnailUrl: first image or ''}. */
	addLessonsToPlaylist(uid: string, playlistId: string, lessons: Array<{ id: string; imageUrl: string | null }>): Promise<void>;
	/** createPlaylistWithLessons: a new `users/{uid}/playlists/{newId}` {id, name, language, createdAt, updatedAt, lessonIds, thumbnailUrl: first image or ''}; resolves to its id. */
	createPlaylistWithLessons(uid: string, name: string, language: string, lessons: Array<{ id: string; imageUrl: string | null }>): Promise<string>;
	/** The import dialog's save (LessonRepository.saveOrUpdateLesson, `lessons/{doc.id}` set with merge); the rules need `userId` to be the caller. Same document as saveGeneratedLesson. */
	saveImportedLesson(doc: Record<string, unknown>): Promise<void>;
	/** The AI story creator's save (`saveOrUpdateLesson`): `lessons/{doc.id}` set with the whole document; the rules need `userId` to be the caller. */
	saveGeneratedLesson(doc: Record<string, unknown>): Promise<void>;
	/** Prefix search on titles (lessons) or content (forum posts) for a language, 20 results, as the search delegates do. */
	searchCommunity(kind: 'lessons' | 'forum_posts', query: string, language: string): Promise<VocabularyDocRaw[]>;
	/** `users/{uid}.xp += n` */
	addXp(uid: string, xp: number): Promise<void>;
	/**
	 * The page is being hidden or closed: the same `xp` increment as addXp, as one Firestore REST commit sent with `keepalive` (so it can finish after
	 * the page is gone). The request is made before this returns; needs an ID token fetched earlier. Resolves true when the server accepted it.
	 */
	addXpOnUnload(uid: string, xp: number, idToken: string): Promise<boolean>;
	/** `StreakTracker._logReminderEvent`: `users/{uid}/streakEvents/{id}` set {...data, createdAt: server time}. Never rejects (reminders must not affect learning). */
	logStreakReminderEvent(uid: string, id: string, data: Record<string, unknown>): Promise<void>;
	/**
	 * ActivityHeartbeat.beat: one batch, merge-set `users/{uid}` {lastActiveAt: server time, ...write.user} and
	 * `users/{uid}/activeDays/{write.dayId}` {...write.day, lastSeenAt: server time, opens: increment(1)}. Rejects on a rules error or offline.
	 */
	recordActivity(uid: string, write: import('../domain/activity-heartbeat').HeartbeatWrite): Promise<void>;
	/** GuestProgressStore.migrateToFirebase; true when finished (or nothing to do). */
	migrateGuest(uid: string, journal: Journal, guestId: string): Promise<boolean>;
	// ---- behavioural interest signals (RecommendationSignalService), shared with the mobile apps ----
	/** `users/{uid}/recommendationProfiles/{languageKey}/topics`, newest interaction first, 150 at most. Timestamps as {seconds, nanoseconds}. Empty on any error. */
	getInterestTopics(uid: string, languageKey: string): Promise<VocabularyDocRaw[]>;
	/**
	 * One batch of merge-sets, one per topic document: `topic`, `lastInteractionAt` (server time) and `FieldValue.increment` on affinity, opens, readerSeconds,
	 * listeningSeconds, vocabularyLookups, unknownVocabularyLookups, wordsLearned, completions and bounces. Resolves true when committed; never rejects.
	 */
	writeInterestTopics(uid: string, languageKey: string, writes: Array<{ docId: string; topic: string; increments: Record<string, number> }>): Promise<boolean>;
	/** `users/{uid}/lesson_history` lesson ids, newest first (`loadRecentLessonIds`). Empty on any error. */
	getRecentLessonIds(uid: string, limit: number): Promise<string[]>;
}

let backend: Promise<Backend> | null = null;

export function getBackend(): Promise<Backend> {
	backend ??= (async () => {
		if (import.meta.env.MODE === 'e2e') {
			const { createFakeBackend } = await import('./fake-backend');
			return createFakeBackend();
		}
		const { createRealBackend } = await import('./real-backend');
		return createRealBackend();
	})();
	return backend;
}
