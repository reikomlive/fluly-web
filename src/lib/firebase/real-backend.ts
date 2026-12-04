// Real Firebase implementation. Only ever imported dynamically (see backend.ts), so the SDK stays out of
// the initial bundle: Auth loads on idle / on demand, Firestore only once a signed-in user exists.
import type { FirebaseApp } from 'firebase/app';
import type { Auth } from 'firebase/auth';
import type { Firestore } from 'firebase/firestore';
import {
	type Backend,
	type EmailSignInResult,
	type Profile,
	type RegisterResult,
	type SessionUser,
	type VocabularyDocRaw
} from './backend';
import { firebaseConfig } from './config';
import { completedLessonCount, clearMigrated, migratableWords } from '../domain/guest';
import type { Journal } from '../domain/guest';
import type { VocabularyWrite } from '../domain/vocabulary';
import { nextDictionaryUsage } from '../domain/usage';
import { browserPrefs } from '../storage/prefs';
import { sendGuestBatch } from '../analytics/rest';
import { chatId as makeChatId, hasBlocked, messageNotification, startChatDoc } from '../domain/chat';
import { toPersonCard } from '../domain/people';
import { NEARBY_BOX_LIMIT, NEARBY_COUNTRY_LIMIT, nearbyPeople } from '../domain/nearby';
import { toPublicCard } from '../domain/social';
import { overlayPrivate, splitProfileFields } from '../domain/profile-privacy';
import { newUserDoc, registrationDoc } from '../domain/user-profile';
import { appleFullName, appleUserDoc } from '../domain/apple-sign-in';
import { resetOnboarding } from '../domain/onboarding';
import { checkAdminWrites } from '../domain/admin-writes';
import type { AdminQuery } from './backend';
import { createPopupSignIn } from './popup-signin';
import { LIST_CAP, OWN_LESSON_PAGE, PLAYLIST_PAGE, readAllPages } from './paging';

/** `_cleanLang`: the language part of a code such as pt-BR or pt_BR, lower case. */
const cleanLang = (language: string) => language.split('-')[0].split('_')[0].toLowerCase();

/** onSnapshot of a query built lazily (the Firestore SDK is only fetched when a listener is needed). Returns the unsubscribe function. */
function watchQuery(
	build: (f: typeof import('firebase/firestore'), db: Firestore) => import('firebase/firestore').Query,
	cb: (docs: VocabularyDocRaw[]) => void,
	onError?: (e: unknown) => void
): () => void {
	let stop = () => {};
	let off = false;
	void (async () => {
		const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
		if (off) return;
		stop = f.onSnapshot(build(f, db), (snap) => cb(snap.docs.map((d) => ({ id: d.id, data: plainDoc(d.data()) }))), (e) => onError?.(e));
	})();
	return () => {
		off = true;
		stop();
	};
}

let appPromise: Promise<FirebaseApp> | null = null;
let authPromise: Promise<Auth> | null = null;
let dbPromise: Promise<Firestore> | null = null;

/**
 * Integration suite only (`vitest --mode integration`, tests/integration): the Firebase emulators and a demo project. `import.meta.env.MODE` is
 * replaced by a literal at build time, so none of this exists in a production build.
 */
const emulator = () => {
	const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env;
	const [fsHost, fsPort] = (env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8080').split(':');
	return { auth: `http://${env.FIREBASE_AUTH_EMULATOR_HOST ?? '127.0.0.1:9099'}`, fsHost, fsPort: Number(fsPort) };
};

function getApp(): Promise<FirebaseApp> {
	const cfg = import.meta.env.MODE === 'integration' ? { apiKey: 'demo-key', appId: 'demo-app', projectId: 'demo-fluly' } : firebaseConfig;
	appPromise ??= import('firebase/app').then(({ initializeApp, getApps }) => getApps()[0] ?? initializeApp(cfg));
	return appPromise;
}

function getAuthInstance(): Promise<Auth> {
	authPromise ??= (async () => {
		const [app, a] = await Promise.all([getApp(), import('firebase/auth')]);
		if (import.meta.env.MODE === 'integration') {
			const auth = a.getAuth(app);
			a.connectAuthEmulator(auth, emulator().auth, { disableWarnings: true });
			return auth;
		}
		return a.initializeAuth(app, {
			persistence: [a.indexedDBLocalPersistence, a.browserLocalPersistence],
			popupRedirectResolver: a.browserPopupRedirectResolver
		});
	})();
	return authPromise;
}

type AuthModule = typeof import('firebase/auth');
/** Sign-in popups (see popup-signin.ts): the Auth SDK is loaded ahead by warmUp so a tap can open the popup in its own task. */
const popups = createPopupSignIn<Auth, AuthModule>(() =>
	Promise.all([getAuthInstance(), import('firebase/auth')]).then(([auth, a]) => ({ auth, a }))
);

function getDb(): Promise<Firestore> {
	dbPromise ??= Promise.all([getApp(), import('firebase/firestore')]).then(([app, f]) => {
		const db = f.getFirestore(app);
		if (import.meta.env.MODE === 'integration') f.connectFirestoreEmulator(db, emulator().fsHost, emulator().fsPort);
		return db;
	});
	return dbPromise;
}

/** An admin port query (backend.ts AdminQuery) as a Firestore query. */
function adminQueryRef(f: typeof import('firebase/firestore'), db: Firestore, q: AdminQuery) {
	const base = q.group ? f.collectionGroup(db, q.path) : f.collection(db, q.path);
	const parts = [
		...(q.where ?? []).map(([k, op, v]) => f.where(k, op, materialize(f, v))),
		...(q.orderBy ?? []).map(([k, dir]) => f.orderBy(k, dir)),
		...(q.startAt ? [f.startAt(...q.startAt.map((v) => materialize(f, v)))] : []),
		...(q.endAt ? [f.endAt(...q.endAt.map((v) => materialize(f, v)))] : []),
		...(q.limit ? [f.limit(q.limit)] : [])
	];
	return f.query(base, ...parts);
}

/** Turns {$timestamp} placeholders into Firestore Timestamps, recursively. */
function materialize(f: typeof import('firebase/firestore'), v: unknown): any {
	if (Array.isArray(v)) return v.map((x) => materialize(f, x));
	if (typeof v === 'object' && v !== null) {
		if ('$geo' in v) return new f.GeoPoint((v as { $geo: { lat: number; lng: number } }).$geo.lat, (v as { $geo: { lat: number; lng: number } }).$geo.lng);
		if ('$timestamp' in v) return f.Timestamp.fromDate(new Date((v as { $timestamp: string }).$timestamp));
		if ('$serverTimestamp' in v) return f.serverTimestamp();
		if ('$delete' in v) return f.deleteField();
		return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, materialize(f, x)]));
	}
	return v;
}

/** A plain JSON value as a Firestore REST Value (the leave-on-unload commit): whole numbers are integers, as the SDK writes them. */
function restValue(v: unknown): Record<string, unknown> {
	if (v === null || v === undefined) return { nullValue: null };
	if (typeof v === 'string') return { stringValue: v };
	if (typeof v === 'boolean') return { booleanValue: v };
	if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
	if (Array.isArray(v)) return { arrayValue: { values: v.map(restValue) } };
	if (typeof v === 'object') {
		const o = v as Record<string, unknown>;
		const keys = Object.keys(o).sort().join(',');
		if (keys === 'nanoseconds,seconds' && typeof o.seconds === 'number') return { timestampValue: new Date(o.seconds * 1000 + Math.floor(Number(o.nanoseconds) / 1e6)).toISOString() };
		return { mapValue: { fields: Object.fromEntries(Object.entries(o).map(([k, x]) => [k, restValue(x)])) } };
	}
	return { nullValue: null };
}

/** Firestore Timestamps become {seconds, nanoseconds}; the rest is copied as is. */
function plainDoc(v: unknown): Record<string, unknown> {
	const walk = (x: unknown): unknown => {
		if (x && typeof x === 'object' && typeof (x as { toDate?: unknown }).toDate === 'function' && 'seconds' in (x as object)) {
			const t = x as { seconds: number; nanoseconds: number };
			return { seconds: t.seconds, nanoseconds: t.nanoseconds };
		}
		if (x && typeof x === 'object' && typeof (x as { latitude?: unknown }).latitude === 'number' && typeof (x as { longitude?: unknown }).longitude === 'number') {
			const g = x as { latitude: number; longitude: number };
			return { latitude: g.latitude, longitude: g.longitude };
		}
		if (Array.isArray(x)) return x.map(walk);
		if (x && typeof x === 'object') return Object.fromEntries(Object.entries(x).map(([k, y]) => [k, walk(y)]));
		return x;
	};
	return walk(v) as Record<string, unknown>;
}

function toSessionUser(u: import('firebase/auth').User): SessionUser {
	return { uid: u.uid, email: u.email, displayName: u.displayName, photoUrl: u.photoURL, provider: u.providerData[0]?.providerId, emailVerified: u.emailVerified };
}

/** Only documents under `games/` are reachable through the game methods. */
function gamePath(path: string): [string, ...string[]] {
	const parts = path.split('/').filter(Boolean);
	if (parts[0] !== 'games') throw new Error(`not a games path: ${path}`);
	return parts as [string, ...string[]];
}

/** A new person: the public document without the private fields, and users/{uid}/private/profile with the email, in ONE batch. */
async function createUserDocs(db: Firestore, f: typeof import('firebase/firestore'), uid: string, doc: Record<string, unknown>): Promise<void> {
	const s = splitProfileFields(doc, true);
	const batch = f.writeBatch(db);
	batch.set(f.doc(db, 'users', uid), materialize(f, s.public));
	batch.set(f.doc(db, 'users', uid, 'private', 'profile'), materialize(f, s.private), { merge: true });
	await batch.commit();
}

export function createRealBackend(): Backend {
	return {
		onSession(cb) {
			let off = () => {};
			let cancelled = false;
			void (async () => {
				const [auth, a] = await Promise.all([getAuthInstance(), import('firebase/auth')]);
				if (cancelled) return;
				off = a.onAuthStateChanged(auth, (u) => {
					// Like AuthBloc: a session without a verified email is not a signed-in learner.
					cb(u && u.emailVerified ? toSessionUser(u) : null);
				});
			})();
			return () => {
				cancelled = true;
				off();
			};
		},

		warmUp() {
			popups.warm();
		},

		async signInWithGoogle() {
			return (await popups.run((a) => new a.GoogleAuthProvider())).result;
		},

		async signInWithApple() {
			const r = await popups.run((a) => {
				const provider = new a.OAuthProvider('apple.com');
				provider.addScope('email');
				provider.addScope('name');
				return provider;
			});
			if (r.result !== 'ok') return r.result;
			try {
				// Apple sends the name once, on the first consent: keep it on the Auth user like Flutter does.
				const name = appleFullName(r.a.getAdditionalUserInfo(r.cred)?.profile as Record<string, unknown> | null | undefined);
				if (name !== '') await r.a.updateProfile(r.cred.user, { displayName: name }).catch(() => undefined);
			} catch {
				// the sign-in itself worked
			}
			return 'ok';
		},

		async signInWithEmail(email, password): Promise<EmailSignInResult> {
			try {
				const [auth, a] = await Promise.all([getAuthInstance(), import('firebase/auth')]);
				const cred = await a.signInWithEmailAndPassword(auth, email, password);
				await cred.user.reload().catch(() => undefined);
				if (!auth.currentUser?.emailVerified) {
					await a.signOut(auth);
					return 'unverified';
				}
				return 'ok';
			} catch (e) {
				const code = (e as { code?: string }).code ?? '';
				if (code === 'auth/user-not-found') return 'no-account';
				if (code === 'auth/invalid-credential' || code === 'auth/wrong-password') return 'invalid';
				if (code === 'auth/invalid-email') return 'invalid-email';
				if (code === 'auth/user-disabled') return 'disabled';
				if (code === 'auth/too-many-requests') return 'too-many-requests';
				return 'error';
			}
		},

		async signOut() {
			const [auth, a] = await Promise.all([getAuthInstance(), import('firebase/auth')]);
			await a.signOut(auth);
		},

		async registerWithEmail(email, password, displayName): Promise<RegisterResult> {
			try {
				const [auth, a, db, f] = await Promise.all([
					getAuthInstance(), import('firebase/auth'), getDb(), import('firebase/firestore')
				]);
				const cred = await a.createUserWithEmailAndPassword(auth, email, password);
				await a.updateProfile(cred.user, { displayName });
				await createUserDocs(db, f, cred.user.uid, registrationDoc({ email, displayName, createdAt: new Date() }));
				try {
					await a.sendEmailVerification(cred.user);
				} catch {
					// Flutter ignores a failed verification mail here; the person can resend it.
				}
				await a.signOut(auth);
				return 'ok';
			} catch (e) {
				const code = (e as { code?: string }).code ?? '';
				if (code === 'auth/email-already-in-use') return 'email-in-use';
				if (code === 'auth/weak-password') return 'weak-password';
				if (code === 'auth/invalid-email') return 'invalid-email';
				return 'error';
			}
		},

		async resendVerification(email, password) {
			try {
				const [auth, a] = await Promise.all([getAuthInstance(), import('firebase/auth')]);
				const cred = await a.signInWithEmailAndPassword(auth, email, password);
				await cred.user.reload().catch(() => undefined);
				if (!auth.currentUser?.emailVerified) {
					await a.sendEmailVerification(auth.currentUser as import('firebase/auth').User);
					await a.signOut(auth);
					return 'sent';
				}
				return 'verified';
			} catch {
				return 'error';
			}
		},

		async resetPassword(email) {
			try {
				const [auth, a] = await Promise.all([getAuthInstance(), import('firebase/auth')]);
				await a.sendPasswordResetEmail(auth, email);
				return true;
			} catch {
				return false;
			}
		},

		async createProfile(user, kind) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			const base = { email: user.email ?? '', displayName: user.displayName?.trim() || 'New User', photoUrl: user.photoUrl ?? null, createdAt: new Date() };
			// Google first sign-in: AuthService.signInWithGoogle. Recovered account: AuthService.signIn (model defaults).
			// Apple first sign-in: AuthBloc._onAppleLoginRequested (empty name, no target language).
			const doc = kind === 'apple' ? appleUserDoc(base) : kind === 'google' ? registrationDoc(base) : newUserDoc(base);
			await createUserDocs(db, f, user.uid, doc);
			resetOnboarding(browserPrefs()); // a new profile starts onboarding afresh, as Flutter does
		},

		async getIdToken() {
			try {
				const auth = await getAuthInstance();
				return (await auth.currentUser?.getIdToken()) ?? null;
			} catch {
				return null;
			}
		},

		async deleteAccount() {
			try {
				const auth = await getAuthInstance();
				if (!auth.currentUser) return 'error';
				await auth.currentUser.delete();
				return 'ok';
			} catch (e) {
				return (e as { code?: string }).code === 'auth/requires-recent-login' ? 'requires-recent-login' : 'error';
			}
		},

		async getUserDoc(uid) {
			try {
				const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
				const snap = await f.getDoc(f.doc(db, 'users', uid));
				return snap.exists() ? plainDoc(snap.data()) : null;
			} catch {
				return null;
			}
		},

		async setAuthDisplayName(name) {
			const [auth, a] = await Promise.all([getAuthInstance(), import('firebase/auth')]);
			if (auth.currentUser) await a.updateProfile(auth.currentUser, { displayName: name });
		},

		async setAuthPhotoUrl(url) {
			const [auth, a] = await Promise.all([getAuthInstance(), import('firebase/auth')]);
			if (auth.currentUser) await a.updateProfile(auth.currentUser, { photoURL: url });
		},

		async updateProfile(uid, fields) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			// email, birth date, city, location and payout settings go to users/{uid}/private/profile; a location also sets the public coarseLocation
			const s = splitProfileFields(fields);
			const batch = f.writeBatch(db);
			if (Object.keys(s.public).length > 0) batch.update(f.doc(db, 'users', uid), materialize(f, s.public) as Record<string, unknown>);
			if (Object.keys(s.private).length > 0) batch.set(f.doc(db, 'users', uid, 'private', 'profile'), materialize(f, s.private), { merge: true });
			await batch.commit();
		},

		async getProfile(uid): Promise<Profile | null> {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			const snap = await f.getDoc(f.doc(db, 'users', uid));
			if (!snap.exists()) return null;
			// the own private profile first (email, birth date, city...), the public fields as the fallback until the backfill ran
			const priv = await f.getDoc(f.doc(db, 'users', uid, 'private', 'profile')).then((x) => (x.exists() ? x.data() : null)).catch(() => null);
			const d = overlayPrivate(snap.data() as Record<string, unknown>, priv as Record<string, unknown> | null);
			const levels: Record<string, string> = {};
			if (typeof d.languageLevels === 'object' && d.languageLevels !== null) {
				for (const [k, v] of Object.entries(d.languageLevels)) levels[k] = String(v);
			}
			const str = (v: unknown, fallback = '') => (typeof v === 'string' ? v : fallback);
			return {
				isPremium: d.isPremium === true,
				nativeLanguage: str(d.nativeLanguage, 'en'),
				currentLanguage: str(d.currentLanguage),
				targetLanguages: Array.isArray(d.targetLanguages) ? d.targetLanguages.map(String) : [],
				languageLevels: levels,
				displayName: str(d.displayName),
				email: str(d.email),
				topics: Array.isArray(d.topics) ? d.topics.map(String) : [],
				learningGoal: typeof d.learningGoal === 'string' ? d.learningGoal : null,
				doc: plainDoc(d),
				birthDate: d.birthDate && typeof (d.birthDate as { toDate?: unknown }).toDate === 'function' ? (d.birthDate as { toDate(): Date }).toDate().toISOString() : null
			};
		},

		watchVocabulary(uid, cb, onError) {
			let off = () => {};
			let cancelled = false;
			void (async () => {
				const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
				if (cancelled) return;
				off = f.onSnapshot(
					f.collection(db, 'users', uid, 'vocabulary'),
					{ includeMetadataChanges: true },
					(snap) => {
						const docs: VocabularyDocRaw[] = snap.docs.map((d) => ({ id: d.id, data: d.data() as Record<string, unknown> }));
						cb(docs);
					},
					(err) => onError?.(err)
				);
			})();
			return () => {
				cancelled = true;
				off();
			};
		},

		async saveWord(uid, cleanId, w: VocabularyWrite) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			const place = (v: unknown): unknown => {
				if (typeof v === 'object' && v !== null) {
					if ('$increment' in v) return f.increment((v as { $increment: number }).$increment);
					if ('$serverTimestamp' in v) return f.serverTimestamp();
					if ('$timestamp' in v) return f.Timestamp.fromDate(new Date((v as { $timestamp: string }).$timestamp));
				}
				return v;
			};
			const data = Object.fromEntries(Object.entries(w).map(([k, v]) => [k, place(v)]));
			await f.setDoc(f.doc(db, 'users', uid, 'vocabulary', cleanId), data, { merge: true });
		},

		async getReaderStatusHintSeen(uid) {
			try {
				const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
				const snap = await f.getDoc(f.doc(db, 'users', uid, 'preferences', 'reader'));
				return snap.exists() && (snap.data() as { hasSeenStatusHint?: unknown }).hasSeenStatusHint === true;
			} catch {
				return false;
			}
		},

		async setReaderStatusHintSeen(uid) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			await f.setDoc(f.doc(db, 'users', uid, 'preferences', 'reader'), { hasSeenStatusHint: true }, { merge: true });
		},

		async getReaderAutoMark(uid) {
			try {
				const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
				const snap = await f.getDoc(f.doc(db, 'users', uid, 'preferences', 'reader'));
				const mode = snap.exists() ? (snap.data() as { autoMarkMode?: unknown }).autoMarkMode : null;
				return typeof mode === 'string' ? mode : null;
			} catch {
				return null;
			}
		},

		async setReaderAutoMark(uid, mode) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			await f.setDoc(f.doc(db, 'users', uid, 'preferences', 'reader'), { autoMarkMode: mode, autoMarkOnSwipe: mode !== 'off' }, { merge: true });
		},

		async consumeDictionaryLookup(uid, today) {
			try {
				const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
				const ref = f.doc(db, 'users', uid, 'usage', 'dictionary_limit');
				return await f.runTransaction(db, async (tx) => {
					const snap = await tx.get(ref);
					const decision = nextDictionaryUsage(snap.exists() ? (snap.data() as Record<string, unknown>) : null, today);
					if (!decision.allowed) return false;
					if (decision.op === 'set') tx.set(ref, decision.data);
					else tx.update(ref, decision.data);
					return true;
				});
			} catch {
				return false; // Flutter: any error returns false
			}
		},

		async getOwnLesson(uid, lessonId) {
			try {
				const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
				const snap = await f.getDoc(f.doc(db, 'users', uid, 'lessons', lessonId));
				if (!snap.exists()) return null;
				// Timestamps are passed through as {seconds, nanoseconds} for the pure parser.
				const raw = snap.data() as Record<string, unknown>;
				const plain = (v: unknown): unknown => {
					if (v instanceof f.Timestamp) return { seconds: v.seconds, nanoseconds: v.nanoseconds };
					if (Array.isArray(v)) return v.map(plain);
					if (typeof v === 'object' && v !== null) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plain(x)]));
					return v;
				};
				return plain(raw) as Record<string, unknown>;
			} catch {
				return null;
			}
		},

		async queryLessons(language, cursor) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			// startAfter(snapshot) keeps the cursor of the same createdAt kind as the last document, so a collection
			// that mixes Timestamp and string values paginates without skipping or repeating.
			const q = f.query(
				f.collection(db, 'lessons'),
				f.where('isPublic', '==', true),
				f.where('language', '==', language),
				f.orderBy('createdAt', 'desc'),
				f.limit(50),
				...(cursor ? [f.startAfter(cursor as import('firebase/firestore').QueryDocumentSnapshot)] : [])
			);
			const snap = await f.getDocs(q);
			const plain = (v: unknown): unknown => {
				if (v instanceof f.Timestamp) return { seconds: v.seconds, nanoseconds: v.nanoseconds };
				if (Array.isArray(v)) return v.map(plain);
				if (typeof v === 'object' && v !== null) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plain(x)]));
				return v;
			};
			const items = snap.docs.map((d) => ({ id: d.id, data: plain(d.data()) as Record<string, unknown> }));
			return { items, next: snap.docs.length === 50 ? snap.docs[snap.docs.length - 1] : null };
		},

		watchPlaylists(uid, language, cb, onError) {
			return watchQuery(
				(f, db) => f.query(f.collection(db, 'users', uid, 'playlists'), f.where('language', '==', language), f.orderBy('updatedAt', 'desc'), f.limit(LIST_CAP)),
				(docs) =>
					cb(
						docs.map((d) => ({
							id: d.id,
							name: typeof d.data.name === 'string' && d.data.name.trim() !== '' ? d.data.name : 'Untitled',
							kind: typeof d.data.kind === 'string' ? d.data.kind : null,
							lessonIds: Array.isArray(d.data.lessonIds) ? d.data.lessonIds.map(String) : [],
							thumbnailUrl: typeof d.data.thumbnailUrl === 'string' ? d.data.thumbnailUrl : ''
						}))
					),
				onError
			);
		},

		async renamePlaylist(uid, playlistId, name) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			await f.updateDoc(f.doc(db, 'users', uid, 'playlists', playlistId), { name });
		},

		async deletePlaylist(uid, playlistId) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			await f.deleteDoc(f.doc(db, 'users', uid, 'playlists', playlistId));
		},

		async listOwnLessons(uid, language) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			return readAllPages(async (cursor: import('firebase/firestore').QueryDocumentSnapshot | null) => {
				const snap = await f.getDocs(
					f.query(
						f.collection(db, 'lessons'), f.where('userId', '==', uid), f.where('language', '==', language), f.orderBy('createdAt', 'desc'),
						...(cursor ? [f.startAfter(cursor)] : []), f.limit(OWN_LESSON_PAGE)
					)
				);
				return { items: snap.docs.map((d) => ({ id: d.id, data: plainDoc(d.data()) })), next: snap.docs.length === OWN_LESSON_PAGE ? snap.docs[snap.docs.length - 1] : null };
			});
		},

		async searchSystemLessons(keyword) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			const snap = await f.getDocs(
				f.query(
					f.collection(db, 'lessons'),
					f.where('title_lower', '>=', keyword),
					f.where('title_lower', '<=', `${keyword}\uf8ff`),
					f.where('userId', 'in', ['admin', 'system_native', 'system', 'system_course']),
					f.limit(15)
				)
			);
			return snap.docs.map((d) => ({ id: d.id, data: plainDoc(d.data()) }));
		},

		async listPlaylists(uid, language) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			const docs = await readAllPages(async (cursor: import('firebase/firestore').QueryDocumentSnapshot | null) => {
				const snap = await f.getDocs(
					f.query(
						f.collection(db, 'users', uid, 'playlists'), f.where('language', '==', language), f.orderBy('updatedAt', 'desc'),
						...(cursor ? [f.startAfter(cursor)] : []), f.limit(PLAYLIST_PAGE)
					)
				);
				return { items: snap.docs, next: snap.docs.length === PLAYLIST_PAGE ? snap.docs[snap.docs.length - 1] : null };
			});
			return docs.map((d) => {
				const x = d.data() as Record<string, unknown>;
				return { id: d.id, name: typeof x.name === 'string' ? x.name : 'Untitled', kind: typeof x.kind === 'string' ? x.kind : null };
			});
		},

		async sendAnalyticsBatch(id, payload) {
			try {
				if (payload.uid === '') return await sendGuestBatch(id, payload); // unauthenticated REST: no SDK for guests
				const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
				await f.setDoc(f.doc(db, 'analyticsJournal', id), payload);
				return 'ok';
			} catch (e) {
				return (e as { code?: string }).code === 'permission-denied' ? 'denied' : 'retry';
			}
		},

		async getAnalyticsEnabled(uid) {
			try {
				const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
				const snap = await f.getDoc(f.doc(db, 'analyticsPreferences', uid));
				const v = snap.exists() ? (snap.data() as { enabled?: unknown }).enabled : null;
				return typeof v === 'boolean' ? v : null;
			} catch {
				return null;
			}
		},

		async setAnalyticsEnabled(uid, enabled) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			await f.setDoc(f.doc(db, 'analyticsPreferences', uid), { enabled });
		},

		async getVocabularyPage(uid, cursor, pageSize = 1000) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			const snap = await f.getDocs(
				f.query(
					f.collection(db, 'users', uid, 'vocabulary'),
					f.orderBy(f.documentId()), // stable cursor, as Flutter's orderBy(FieldPath.documentId)
					f.limit(pageSize),
					...(cursor ? [f.startAfter(cursor as import('firebase/firestore').QueryDocumentSnapshot)] : [])
				)
			);
			const plain = (v: unknown): unknown => {
				if (v instanceof f.Timestamp) return { seconds: v.seconds, nanoseconds: v.nanoseconds };
				if (Array.isArray(v)) return v.map(plain);
				if (typeof v === 'object' && v !== null) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plain(x)]));
				return v;
			};
			return {
				items: snap.docs.map((d) => ({ id: d.id, data: plain(d.data()) as Record<string, unknown> })),
				next: snap.docs.length < pageSize ? null : snap.docs[snap.docs.length - 1]
			};
		},

		async writeVocabulary(uid, entries) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			for (let i = 0; i < entries.length; i += 450) {
				const batch = f.writeBatch(db);
				for (const e of entries.slice(i, i + 450)) batch.set(f.doc(db, 'users', uid, 'vocabulary', e.id), materialize(f, e.data), { merge: true });
				await batch.commit();
			}
		},

		async deleteVocabulary(uid, id) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			await f.deleteDoc(f.doc(db, 'users', uid, 'vocabulary', id));
		},

		async runStreakTransaction(uid, plan) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			const userRef = f.doc(db, 'users', uid);
			const stateRef = f.doc(db, 'users', uid, 'streakState', 'current');
			return f.runTransaction(db, async (tx) => {
				const stateSnap = await tx.get(stateRef);
				const userSnap = await tx.get(userRef);
				const p = plan(stateSnap.exists() ? plainDoc(stateSnap.data()) : null, userSnap.exists() ? plainDoc(userSnap.data()) : null);
				const w = p.writes;
				if (!w) return p.state;
				for (const d of w.days) tx.set(f.doc(db, 'users', uid, 'streakDays', d.id), materialize(f, d.data));
				for (const e of w.events) tx.set(f.doc(db, 'users', uid, 'streakEvents', e.id), materialize(f, e.data));
				tx.set(stateRef, materialize(f, w.state));
				tx.set(userRef, materialize(f, w.user), { merge: true });
				return p.state;
			});
		},

		async runStreakAction(uid, plan) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			const userRef = f.doc(db, 'users', uid);
			const stateRef = f.doc(db, 'users', uid, 'streakState', 'current');
			return f.runTransaction(db, async (tx) => {
				const stateSnap = await tx.get(stateRef);
				const userSnap = await tx.get(userRef);
				const p = plan(stateSnap.exists() ? plainDoc(stateSnap.data()) : null, userSnap.exists() ? plainDoc(userSnap.data()) : null);
				if (!p) return null;
				const w = p.writes;
				for (const d of w.days) tx.set(f.doc(db, 'users', uid, 'streakDays', d.id), materialize(f, d.data));
				tx.set(stateRef, materialize(f, w.state));
				for (const r of w.repairs) tx.set(f.doc(db, 'users', uid, 'streakRepairs', r.id), materialize(f, r.data));
				for (const e of w.events) tx.set(f.doc(db, 'users', uid, 'streakEvents', e.id), materialize(f, e.data));
				if (w.user) tx.set(userRef, materialize(f, w.user), { merge: true });
				return p.result;
			});
		},

		async setLessonCounters(uid, c) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			await f.setDoc(
				f.doc(db, 'users', uid),
				{ lessonsCompleted: c.lessonsCompleted, todayLessonsCompleted: c.todayLessonsCompleted, lastLessonDate: f.Timestamp.fromDate(c.lastLessonDate) },
				{ merge: true }
			);
		},

		async setSpeakingCounters(uid, c) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			await f.setDoc(
				f.doc(db, 'users', uid),
				{ todaySpeakingPracticesCompleted: c.todaySpeakingPracticesCompleted, lastSpeakingPracticeDate: f.Timestamp.fromDate(c.lastSpeakingPracticeDate) },
				{ merge: true }
			);
		},

		async setPronunciationCounters(uid, c) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			await f.setDoc(
				f.doc(db, 'users', uid),
				{ pronunciationsCompleted: c.pronunciationsCompleted, todayPronunciationsCompleted: c.todayPronunciationsCompleted, lastPronunciationDate: f.Timestamp.fromDate(c.lastPronunciationDate) },
				{ merge: true }
			);
		},

		async addContentSpeakingAttempt(uid, data) {
			try {
				const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
				await f.addDoc(f.collection(db, 'users', uid, 'contentSpeakingAttempts'), materialize(f, data));
			} catch {
				// "Content speaking attempt persistence failed" is only logged in Flutter
			}
		},

		async logActivitySession(uid, dateId, a) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			await f.setDoc(
				f.doc(db, 'users', uid, 'activity_log', dateId),
				{
					date: f.Timestamp.now(),
					totalMinutes: f.increment(a.minutes),
					totalXP: f.increment(a.xp),
					lastActive: f.serverTimestamp(),
					lessonsInteracted: f.arrayUnion(a.lessonId)
				},
				{ merge: true }
			);
		},

		async loadPlacementBank(code) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			const snap = await f.getDocs(f.query(f.collection(db, 'placementItemBanks', code, 'items'), f.where('reviewStatus', '==', 'approvedHuman')));
			return snap.docs.map((d) => ({ id: d.id, data: plainDoc(d.data()) }));
		},

		async savePlacementAssessment(uid, code, docs) {
			try {
				const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
				const profile = f.doc(db, 'users', uid, 'placementProfiles', code);
				const attempt = f.doc(f.collection(db, 'users', uid, 'placementProfiles', code, 'attempts'));
				const batch = f.writeBatch(db);
				batch.set(profile, materialize(f, docs.profile), { merge: true });
				batch.set(attempt, materialize(f, docs.attempt));
				await batch.commit();
			} catch {
				// Flutter: "Placement assessment persistence failed" is only logged
			}
		},

		async savePlacementPrior(uid, code, doc) {
			try {
				const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
				await f.setDoc(f.doc(db, 'users', uid, 'placementProfiles', code), materialize(f, doc), { merge: true });
			} catch {
				// logged only in Flutter
			}
		},

		async getPlaylist(uid, id) {
			try {
				const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
				const snap = await f.getDoc(f.doc(db, 'users', uid, 'playlists', id));
				if (!snap.exists()) return null;
				const x = snap.data() as Record<string, unknown>;
				const ids = Array.isArray(x.lessonIds) ? x.lessonIds.map((v) => String(v).trim()).filter((v) => v !== '') : [];
				return { id: snap.id, name: typeof x.name === 'string' ? x.name : 'Untitled', kind: typeof x.kind === 'string' ? x.kind : null, lessonIds: [...new Set(ids)], language: typeof x.language === 'string' ? x.language : null };
			} catch {
				return null;
			}
		},

		async replacePlaylistLessonOrder(uid, playlistId, lessonIds) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			await f.updateDoc(f.doc(db, 'users', uid, 'playlists', playlistId), { lessonIds, updatedAt: f.serverTimestamp() });
		},

		async removeLessonFromPlaylist(uid, playlistId, lessonId) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			await f.updateDoc(f.doc(db, 'users', uid, 'playlists', playlistId), { lessonIds: f.arrayRemove(lessonId), updatedAt: f.serverTimestamp() });
		},

		async getQuizLevel(id) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			const snap = await f.getDoc(f.doc(db, 'quiz_levels', id));
			if (!snap.exists()) return null;
			const d = snap.data() as Record<string, unknown>;
			return { id: snap.id, topic: typeof d.topic === 'string' ? d.topic : '', questions: Array.isArray(d.questions) ? d.questions : [] };
		},

		async getPublicUsers(ids) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			const out = new Map<string, ReturnType<typeof toPublicCard>>();
			for (let i = 0; i < ids.length; i += 10) {
				const chunk = ids.slice(i, i + 10);
				const snap = await f.getDocs(f.query(f.collection(db, 'users'), f.where(f.documentId(), 'in', chunk)));
				for (const d of snap.docs) out.set(d.id, toPublicCard(d.id, d.data()));
			}
			return ids.map((id) => out.get(id)).filter((c): c is ReturnType<typeof toPublicCard> => c !== undefined);
		},

		async suggestUsers(excludeUid, limit) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			const snap = await f.getDocs(f.query(f.collection(db, 'users'), f.where(f.documentId(), '!=', excludeUid), f.limit(limit)));
			return snap.docs.map((d) => toPublicCard(d.id, d.data()));
		},

		async queryLeaderboard(q, cursor) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			const size = q.kind === 'league' ? 30 : 50;
			const base =
				q.kind === 'league'
					? [f.where('xp', '>=', q.minXp), f.where('xp', '<=', q.maxXp), f.orderBy('xp', 'desc')]
					: [f.where('currentLanguage', '==', q.language), f.orderBy('xp', 'desc')];
			const snap = await f.getDocs(
				f.query(f.collection(db, 'users'), ...base, ...(cursor ? [f.startAfter(cursor as import('firebase/firestore').QueryDocumentSnapshot)] : []), f.limit(size))
			);
			return { items: snap.docs.map((d) => toPublicCard(d.id, d.data())), next: snap.docs.length < size ? null : snap.docs[snap.docs.length - 1] };
		},

		async setFollow(me, target, follow) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			const batch = f.writeBatch(db);
			batch.update(f.doc(db, 'users', me), { following: follow ? f.arrayUnion(target) : f.arrayRemove(target) });
			batch.update(f.doc(db, 'users', target), { followers: follow ? f.arrayUnion(me) : f.arrayRemove(me) });
			await batch.commit();
		},

		watchNotifications(uid, types, limit, cb, onError) {
			return watchQuery(
				(f, db) => f.query(f.collection(db, 'users', uid, 'notifications'), f.where('type', 'in', types), f.orderBy('timestamp', 'desc'), f.limit(limit)),
				cb,
				onError
			);
		},

		watchUnreadNotificationCount(uid, types, cb, onError) {
			return watchQuery(
				(f, db) => f.query(f.collection(db, 'users', uid, 'notifications'), f.where('type', 'in', types), f.where('isRead', '==', false), f.limit(101)),
				(docs) => cb(docs.length),
				onError
			);
		},

		async markNotificationsRead(uid, ids) {
			if (ids.length === 0) return;
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			const batch = f.writeBatch(db);
			for (const id of ids) batch.update(f.doc(db, 'users', uid, 'notifications', id), { isRead: true });
			await batch.commit();
		},

		async blockUser(me, target) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			const batch = f.writeBatch(db);
			const mine = f.doc(db, 'users', me);
			batch.update(mine, { blockedUsers: f.arrayUnion(target) });
			batch.update(mine, { following: f.arrayRemove(target), friends: f.arrayRemove(target) });
			await batch.commit();
		},

		async unblockUser(me, target) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			await f.updateDoc(f.doc(db, 'users', me), { blockedUsers: f.arrayRemove(target) });
		},

		async reportUser(me, target, reason) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			await f.addDoc(f.collection(db, 'reports'), { targetId: target, type: 'user', reporterId: me, reason, timestamp: f.serverTimestamp(), status: 'pending' });
		},

		async submitBugReport(r) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			await f.addDoc(f.collection(db, 'bug_reports'), { ...r, status: 'open', createdAt: f.serverTimestamp() });
		},

		async pushSupported() {
			if (!import.meta.env.PROD || typeof navigator === 'undefined' || !('serviceWorker' in navigator) || typeof Notification === 'undefined') return false;
			try {
				return await (await import('firebase/messaging')).isSupported();
			} catch {
				return false;
			}
		},

		async pushPermission() {
			return typeof Notification === 'undefined' ? 'default' : Notification.permission;
		},

		async pushRequestPermission() {
			return typeof Notification === 'undefined' ? 'denied' : await Notification.requestPermission();
		},

		async pushToken() {
			const [app, m] = await Promise.all([getApp(), import('firebase/messaging')]);
			// The app's own worker (/service-worker.js) receives the push: no second worker is registered.
			if (!(await navigator.serviceWorker.getRegistration('/'))) await navigator.serviceWorker.register('/service-worker.js', { scope: '/' });
			const serviceWorkerRegistration = await navigator.serviceWorker.ready;
			return (await m.getToken(m.getMessaging(app), { serviceWorkerRegistration })) || null;
		},

		async pushRegisterToken(token) {
			await (await import('../features/web-tools/web-tools')).webTools('register-push', { token });
		},

		async pushRemoveToken(token) {
			await (await import('../features/web-tools/web-tools')).webTools('remove-push', { token });
		},

		async pushDeleteToken() {
			const [app, m] = await Promise.all([getApp(), import('firebase/messaging')]);
			await m.deleteToken(m.getMessaging(app));
		},

		async exportUserData(uid) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			const iso = (v: unknown): unknown => {
				if (v instanceof f.Timestamp) return v.toDate().toISOString();
				if (v instanceof f.GeoPoint) return { lat: v.latitude, lng: v.longitude };
				if (v instanceof f.DocumentReference) return v.path;
				if (Array.isArray(v)) return v.map(iso);
				if (typeof v === 'object' && v !== null) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, iso(x)]));
				return v;
			};
			const [user, vocab, mastery] = await Promise.all([
				f.getDoc(f.doc(db, 'users', uid)),
				f.getDocs(f.collection(db, 'users', uid, 'vocabulary')),
				f.getDocs(f.collection(db, 'users', uid, 'masteryEvidence'))
			]);
			return {
				profile: (iso(user.data() ?? {}) as Record<string, unknown>),
				vocabulary: vocab.docs.map((d) => iso(d.data()) as Record<string, unknown>),
				masteryEvidence: mastery.docs.map((d) => ({ id: d.id, ...(iso(d.data()) as Record<string, unknown>) }))
			};
		},

		async recordMasteryEvidence(uid, ev, firstAttemptOnly) {
			try {
				const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
				const ref = f.doc(db, 'users', uid, 'masteryEvidence', ev.id);
				if (firstAttemptOnly) {
					return await f.runTransaction(db, async (tx) => {
						if ((await tx.get(ref)).exists()) return false;
						tx.set(ref, materialize(f, ev.data));
						return true;
					});
				}
				await f.setDoc(ref, materialize(f, ev.data), { merge: true });
				return true;
			} catch {
				return false; // "[MasteryService] evidence write failed" is only logged in Flutter
			}
		},

		async getPlacementProfile(uid, code) {
			try {
				const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
				const snap = await f.getDoc(f.doc(db, 'users', uid, 'placementProfiles', code.toLowerCase()));
				return snap.exists() ? plainDoc(snap.data()) : null;
			} catch {
				return null;
			}
		},

		async updatePlacementProfile(uid, code, update) {
			try {
				const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
				const ref = f.doc(db, 'users', uid, 'placementProfiles', code);
				await f.runTransaction(db, async (tx) => {
					const snap = await tx.get(ref);
					const next = update(snap.exists() ? plainDoc(snap.data()) : null);
					if (next) tx.set(ref, materialize(f, next), { merge: true });
				});
			} catch {
				// "Quiet placement recalibration failed" is only logged in Flutter
			}
		},

		async getQuizContext(uid, language) {
			try {
				const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
				const [v, h] = await Promise.all([
					f.getDocs(f.query(f.collection(db, 'users', uid, 'vocabulary'), f.where('language', '==', language), f.where('status', 'in', [1, 2, 3, 4]), f.orderBy('lastReviewed', 'desc'), f.limit(30))).catch(() => null),
					f.getDocs(f.query(f.collection(db, 'users', uid, 'quiz_history'), f.where('language', '==', language), f.orderBy('createdAt', 'desc'), f.limit(50))).catch(() => null)
				]);
				return {
					vocabulary: (v?.docs ?? []).map((d) => String(d.get('word') ?? '')).filter(Boolean),
					history: (h?.docs ?? []).map((d) => String(d.get('targetSentence') ?? '')).filter(Boolean)
				};
			} catch {
				return { vocabulary: [], history: [] };
			}
		},

		async saveQuizHistory(uid, language, sentences) {
			try {
				const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
				const batch = f.writeBatch(db);
				for (const s of sentences) batch.set(f.doc(f.collection(db, 'users', uid, 'quiz_history')), { targetSentence: s, language, createdAt: f.serverTimestamp() });
				await batch.commit();
			} catch {
				// ignored, as in Flutter
			}
		},

		async adminListReports(type) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			const snap = await f.getDocs(f.query(f.collection(db, 'reports'), f.where('type', '==', type), f.where('status', '==', 'pending'), f.orderBy('timestamp', 'desc')));
			return snap.docs.map((d) => ({ id: d.id, data: plainDoc(d.data()) }));
		},
		async adminResolveReport(reportId, target) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			const batch = f.writeBatch(db);
			if (target) batch.update(f.doc(db, target.collection, target.id), { isBanned: true });
			batch.update(f.doc(db, 'reports', reportId), { status: 'resolved', resolvedAt: f.serverTimestamp(), actionTaken: target ? 'banned' : 'dismissed' });
			await batch.commit();
		},
		async adminListBugs(open) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			const snap = await f.getDocs(f.query(f.collection(db, 'bug_reports'), f.where('status', 'in', open ? ['open', 'in_progress'] : ['resolved']), f.orderBy('createdAt', 'desc')));
			return snap.docs.map((d) => ({ id: d.id, data: plainDoc(d.data()) }));
		},
		async adminSetBugStatus(id, status) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			await f.updateDoc(f.doc(db, 'bug_reports', id), { status });
		},
		async adminSearchUsers(q) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			const users = f.collection(db, 'users');
			const prefix = (field: string) => f.getDocs(f.query(users, f.where(field, '>=', q), f.where(field, '<', `${q}\uf8ff`), f.limit(10)));
			// public documents: by name, by the legacy public email (until the backfill), by id
			const [a, b] = await Promise.all([prefix('email'), prefix('displayName')]);
			const merged = new Map<string, Record<string, unknown>>();
			for (const d of [...a.docs, ...b.docs]) merged.set(d.id, plainDoc(d.data()));
			if (merged.size === 0 && q.length > 20) {
				const one = await f.getDoc(f.doc(db, 'users', q));
				if (one.exists()) merged.set(one.id, plainDoc(one.data()));
			}
			// the private profiles hold the email now: a collection group query (needs backend-patches/firestore-admin-email-search.patch; refused without it)
			try {
				const cg = await f.getDocs(f.query(f.collectionGroup(db, 'private'), f.where('email', '>=', q), f.where('email', '<', `${q}\uf8ff`), f.limit(10)));
				for (const d of cg.docs) {
					const m = /^users\/([^/]+)\/private\/profile$/.exec(d.ref.path);
					if (!m || merged.has(m[1])) continue;
					const pub = await f.getDoc(f.doc(db, 'users', m[1]));
					if (pub.exists()) merged.set(m[1], plainDoc(pub.data()));
				}
			} catch {
				// without the rule only name, id and legacy email searches work
			}
			// show the email from the private profile (the admin may read it), whatever the search found
			await Promise.all([...merged.keys()].map(async (id) => {
				const p = await f.getDoc(f.doc(db, 'users', id, 'private', 'profile')).then((x) => (x.exists() ? x.data() : null)).catch(() => null);
				if (p && typeof p.email === 'string') merged.set(id, { ...merged.get(id)!, email: p.email });
			}));
			return [...merged.entries()].map(([id, data]) => ({ id, data }));
		},
		async adminTopUsers(limit) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			const snap = await f.getDocs(f.query(f.collection(db, 'users'), f.orderBy('xp', 'desc'), f.limit(limit)));
			return snap.docs.map((d) => ({ id: d.id, data: plainDoc(d.data()) }));
		},
		async adminSetXp(uid, xp) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			await f.updateDoc(f.doc(db, 'users', uid), { xp });
		},
		async adminPrivateEmail(uid) {
			try {
				const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
				const p = await f.getDoc(f.doc(db, 'users', uid, 'private', 'profile'));
				return p.exists() && typeof p.data().email === 'string' ? (p.data().email as string) : null;
			} catch {
				return null;
			}
		},
		async adminListPromoCodes() {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			const snap = await f.getDocs(f.query(f.collection(db, 'promo_codes'), f.orderBy('createdAt', 'desc'), f.limit(50)));
			return snap.docs.map((d) => ({ id: d.id, data: plainDoc(d.data()) }));
		},
		async adminCreatePromoCodes(codes) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			const batch = f.writeBatch(db);
			for (const c of codes) batch.set(f.doc(db, 'promo_codes', c.id), materialize(f, c.data));
			await batch.commit();
		},
		async adminDeletePromoCode(id) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			await f.deleteDoc(f.doc(db, 'promo_codes', id));
		},
		async adminClaimedCodes(uid) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			const snap = await f.getDocs(f.query(f.collection(db, 'promo_codes'), f.where('claimedBy', '==', uid)));
			return snap.docs.map((d) => d.id);
		},
		// ---- admin data ports (features/admin/data/*) ----
		async adminGetDoc(path) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			const s = await f.getDocFromServer(f.doc(db, path));
			return s.exists() ? plainDoc(s.data()) : null;
		},
		async adminQuery(q) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			const snap = await f.getDocsFromServer(adminQueryRef(f, db, q));
			return snap.docs.map((d) => ({ id: d.id, path: d.ref.path, data: plainDoc(d.data()) }));
		},
		async adminCount(q) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			return (await f.getCountFromServer(adminQueryRef(f, db, q))).data().count;
		},
		async adminWrite(ops) {
			checkAdminWrites(ops);
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			const batch = f.writeBatch(db);
			const ids: string[] = [];
			for (const w of ops) {
				if (w.op === 'add') {
					const ref = f.doc(f.collection(db, w.path));
					batch.set(ref, materialize(f, w.data));
					ids.push(ref.id);
					continue;
				}
				const ref = f.doc(db, w.path);
				if (w.op === 'set') batch.set(ref, materialize(f, w.data));
				else if (w.op === 'update') batch.update(ref, materialize(f, w.data));
				else batch.delete(ref);
				ids.push(ref.id);
			}
			await batch.commit();
			return ids;
		},
		async gameGet(path) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			const s = await f.getDoc(f.doc(db, ...gamePath(path)));
			return s.exists() ? plainDoc(s.data()) : null;
		},
		gameWatch(path, cb, onError) {
			let stop = () => {};
			let off = false;
			void (async () => {
				const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
				if (off) return;
				stop = f.onSnapshot(f.doc(db, ...gamePath(path)), (s) => cb(s.exists() ? plainDoc(s.data()) : null), (e) => onError?.(e));
			})();
			return () => {
				off = true;
				stop();
			};
		},
		gameWatchQuery(collection, where, cb, onError) {
			return watchQuery((f, db) => f.query(f.collection(db, ...gamePath(collection)), ...where.map(([k, op, v]) => f.where(k, op, materialize(f, v)))), cb, onError);
		},
		async gameQuery(collection, where, limit) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			const snap = await f.getDocs(f.query(f.collection(db, ...gamePath(collection)), ...where.map(([k, op, v]) => f.where(k, op, materialize(f, v))), f.limit(limit)));
			return snap.docs.map((d) => ({ id: d.id, data: plainDoc(d.data()) }));
		},
		async getGameLeaderboard(gameKey, limit) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			const snap = await f.getDocs(f.query(f.collection(db, ...gamePath(`games/${gameKey}/leaderboards`)), f.orderBy('xpFromGames', 'desc'), f.limit(limit)));
			return snap.docs.map((d) => ({ id: d.id, data: plainDoc(d.data()) }));
		},
		async gameNewId(collection) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			return f.doc(f.collection(db, ...gamePath(collection))).id;
		},
		async gameSet(path, data, merge) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			await f.setDoc(f.doc(db, ...gamePath(path)), materialize(f, data), merge ? { merge: true } : {});
		},
		async gameDelete(path) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			await f.deleteDoc(f.doc(db, ...gamePath(path)));
		},
		async gameUpdate(path, data) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			await f.updateDoc(f.doc(db, ...gamePath(path)), materialize(f, data));
		},
		async gameTransact(path, fn, how = 'update') {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			const ref = f.doc(db, ...gamePath(path));
			await f.runTransaction(db, async (tx) => {
				const s = await tx.get(ref);
				if (!s.exists() && how === 'update') return;
				const upd = fn(s.exists() ? plainDoc(s.data()) : null);
				if (!upd) return;
				if (how === 'merge') tx.set(ref, materialize(f, upd), { merge: true });
				else tx.update(ref, materialize(f, upd));
			});
		},

		watchMasteryEvidence(uid, language, cb, onError) {
			return watchQuery((f, db) => f.query(f.collection(db, 'users', uid, 'masteryEvidence'), f.where('language', '==', language.toLowerCase()), f.limit(400)), cb, onError);
		},
		async getPlacementAttempts(uid, code) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			const snap = await f.getDocs(f.collection(db, 'users', uid, 'placementProfiles', code.toLowerCase(), 'attempts'));
			return snap.docs.map((d) => plainDoc(d.data()));
		},
		async getActivityLogs(uid, ids) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			const snaps = await Promise.all(ids.map((id) => f.getDoc(f.doc(db, 'users', uid, 'activity_log', id))));
			return Object.fromEntries(snaps.map((s, i) => [ids[i], s.exists() ? plainDoc(s.data()) : null]));
		},
		watchRooms(cb, onError) {
			return watchQuery((f, db) => f.query(f.collection(db, 'rooms'), f.orderBy('createdAt', 'desc')), cb, onError);
		},

		watchRoom(roomId, cb, onError) {
			let stop = () => {};
			let off = false;
			void (async () => {
				const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
				if (off) return;
				stop = f.onSnapshot(f.doc(db, 'rooms', roomId), (s) => cb(s.exists() ? { id: s.id, data: plainDoc(s.data()) } : null), (e) => onError?.(e));
			})();
			return () => {
				off = true;
				stop();
			};
		},

		async roomExists(roomId) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			return (await f.getDoc(f.doc(db, 'rooms', roomId))).exists();
		},

		async createRoom(roomId, data, secret) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			const batch = f.writeBatch(db);
			batch.set(f.doc(db, 'rooms', roomId), data);
			if (secret) batch.set(f.doc(db, 'rooms', roomId, 'private', 'secret'), secret);
			await batch.commit();
		},

		async joinRoom(roomId, member) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			const { joinUpdate } = await import('../domain/rooms');
			const ref = f.doc(db, 'rooms', roomId);
			await f.runTransaction(db, async (tx) => {
				const snap = await tx.get(ref);
				if (!snap.exists()) throw new Error('ROOM_MISSING');
				const upd = joinUpdate(snap.data(), member as unknown as import('../domain/rooms').RoomMember);
				if (upd) tx.update(ref, { ...upd, lastUpdatedAt: f.serverTimestamp() });
			});
		},

		async leaveRoom(roomId, uid) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			const { leaveUpdate } = await import('../domain/rooms');
			const ref = f.doc(db, 'rooms', roomId);
			await f.runTransaction(db, async (tx) => {
				const snap = await tx.get(ref);
				if (!snap.exists()) return;
				const upd = leaveUpdate(snap.data(), uid);
				if (upd) tx.update(ref, { ...upd, lastUpdatedAt: f.serverTimestamp() });
			});
		},

		async kickFromRoom(roomId, uid) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			const { kickUpdate } = await import('../domain/rooms');
			const ref = f.doc(db, 'rooms', roomId);
			await f.runTransaction(db, async (tx) => {
				const snap = await tx.get(ref);
				if (!snap.exists()) return;
				tx.update(ref, { ...kickUpdate(snap.data(), uid), lastUpdatedAt: f.serverTimestamp() });
			});
		},

		async requestRejoin(roomId, request) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			await f.updateDoc(f.doc(db, 'rooms', roomId), { joinRequests: f.arrayUnion(request) });
		},

		async resolveRejoin(roomId, uid, approve) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			const { resolveRejoinUpdate } = await import('../domain/rooms');
			const ref = f.doc(db, 'rooms', roomId);
			await f.runTransaction(db, async (tx) => {
				const snap = await tx.get(ref);
				if (!snap.exists()) return;
				tx.update(ref, resolveRejoinUpdate(snap.data(), uid, approve));
			});
		},

		async deleteRoom(roomId) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			const batch = f.writeBatch(db);
			batch.delete(f.doc(db, 'rooms', roomId, 'private', 'secret'));
			batch.delete(f.doc(db, 'rooms', roomId));
			await batch.commit();
		},

		async updateRoom(roomId, fields, arrays) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			const data: Record<string, unknown> = { ...fields };
			for (const [k, v] of Object.entries(arrays?.union ?? {})) data[k] = f.arrayUnion(...v);
			for (const [k, v] of Object.entries(arrays?.remove ?? {})) data[k] = f.arrayRemove(...v);
			await f.updateDoc(f.doc(db, 'rooms', roomId), data);
		},

		leaveRoomOnUnload(roomId, member, idToken) {
			const project = import.meta.env.MODE === 'integration' ? 'demo-fluly' : firebaseConfig.projectId;
			const origin = import.meta.env.MODE === 'integration' ? `http://${emulator().fsHost}:${emulator().fsPort}` : 'https://firestore.googleapis.com';
			const root = `projects/${project}/databases/(default)/documents`;
			const body = {
				writes: [
					{
						transform: {
							document: `${root}/rooms/${roomId}`,
							fieldTransforms: [
								{ fieldPath: 'members', removeAllFromArray: { values: [restValue(member)] } },
								{ fieldPath: 'memberCount', increment: { integerValue: '-1' } },
								{ fieldPath: 'lastUpdatedAt', setToServerValue: 'REQUEST_TIME' }
							]
						},
						currentDocument: { exists: true }
					}
				]
			};
			try {
				void fetch(`${origin}/v1/${root}:commit`, { method: 'POST', keepalive: true, headers: { Authorization: `Bearer ${idToken}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => {});
			} catch {
				// the page is going away; nothing else can be done
			}
		},

		watchBoard(roomId, owner, cb, onError) {
			return watchQuery((f, db) => f.query(f.collection(db, 'rooms', roomId, 'whiteboards', owner, 'objects'), f.orderBy('createdAt', 'asc')), cb, onError);
		},

		async setBoardObject(roomId, owner, id, data) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			const createdAt = typeof data.createdAt === 'number' ? f.Timestamp.fromMillis(data.createdAt) : f.Timestamp.now();
			await f.setDoc(f.doc(db, 'rooms', roomId, 'whiteboards', owner, 'objects', id), { ...data, createdAt });
		},

		async moveBoardObject(roomId, owner, id, x, y) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			await f.updateDoc(f.doc(db, 'rooms', roomId, 'whiteboards', owner, 'objects', id), { posX: x, posY: y });
		},

		async deleteBoardObject(roomId, owner, id) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			await f.deleteDoc(f.doc(db, 'rooms', roomId, 'whiteboards', owner, 'objects', id));
		},

		async clearBoard(roomId, owner) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			const snap = await f.getDocs(f.collection(db, 'rooms', roomId, 'whiteboards', owner, 'objects'));
			// a batch holds at most 500 writes
			for (let i = 0; i < snap.docs.length; i += 450) {
				const batch = f.writeBatch(db);
				for (const d of snap.docs.slice(i, i + 450)) batch.delete(d.ref);
				await batch.commit();
			}
		},

		async getBlockedUsers(uid) {
			try {
				const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
				const s = await f.getDoc(f.doc(db, 'users', uid));
				const b = s.exists() ? s.data().blockedUsers : [];
				return Array.isArray(b) ? b.map(String) : [];
			} catch {
				return [];
			}
		},

		async getPracticePosts(q, cursor) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			const base = f.collection(db, 'practice_posts');
			const parts =
				q.kind === 'help'
					? [f.where('language', '==', q.language), f.orderBy('createdAt', 'desc')]
					: q.kind === 'mine'
						? [f.where('userId', '==', q.uid), f.orderBy('createdAt', 'desc')]
						: q.words.length > 0
							? [f.where('language', '==', q.language), f.where('relatedWords', 'array-contains-any', q.words.slice(0, 10))]
							: [f.where('language', '==', q.language), f.orderBy('createdAt', 'desc')];
			const snap = await f.getDocs(f.query(base, ...parts, f.limit(10), ...(cursor ? [f.startAfter(cursor as import('firebase/firestore').QueryDocumentSnapshot)] : [])));
			return { items: snap.docs.map((d) => ({ id: d.id, data: plainDoc(d.data()) })), next: snap.docs.length === 10 ? snap.docs[snap.docs.length - 1] : null };
		},

		async createPracticePost(data) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			return (await f.addDoc(f.collection(db, 'practice_posts'), materialize(f, data))).id;
		},

		async deletePracticePost(postId) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			const postRef = f.doc(db, 'practice_posts', postId);
			const corrections = await f.getDocs(f.collection(db, 'practice_posts', postId, 'corrections'));
			const batch = f.writeBatch(db);
			for (const d of corrections.docs) batch.delete(d.ref);
			batch.delete(postRef);
			await batch.commit();
		},

		watchCorrections(postId, cb, onError) {
			return watchQuery((f, db) => f.query(f.collection(db, 'practice_posts', postId, 'corrections'), f.orderBy('createdAt', 'desc')), cb, onError);
		},

		async createCorrection(postId, data) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			const batch = f.writeBatch(db);
			batch.set(f.doc(f.collection(db, 'practice_posts', postId, 'corrections')), materialize(f, data));
			batch.update(f.doc(db, 'practice_posts', postId), { correctionCount: f.increment(1) });
			await batch.commit();
		},

		watchInbox(uid, cb, onError) {
			return watchQuery(
				(f, db) => f.query(f.collection(db, 'private_chats'), f.where('participants', 'array-contains', uid), f.orderBy('lastMessageTime', 'desc')),
				cb,
				onError
			);
		},

		watchUnreadChats(uid, cb, onError) {
			return watchQuery(
				(f, db) => f.query(f.collection(db, 'private_chats'), f.where('participants', 'array-contains', uid), f.where('isRead', '==', false), f.where('lastSenderId', '!=', uid)),
				cb,
				onError
			);
		},

		watchMessages(chatId, limit, cb, onError) {
			return watchQuery((f, db) => f.query(f.collection(db, 'private_chats', chatId, 'messages'), f.orderBy('createdAt', 'desc'), f.limit(limit)), cb, onError);
		},

		async startChat(a) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			const id = makeChatId(a.me, a.other);
			const ref = f.doc(db, 'private_chats', id);
			if ((await f.getDoc(ref)).exists()) return id;
			await f.setDoc(ref, materialize(f, startChatDoc(a)));
			return id;
		},

		async sendChatMessage(a) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			const text = a.text.trim();
			const participants = a.chatId.split('_');
			const otherId = participants.find((p) => p !== a.senderId) ?? '';
			if (otherId) {
				const other = await f.getDoc(f.doc(db, 'users', otherId));
				if (hasBlocked(other.exists() ? other.data() : null, a.senderId)) return 'blocked';
			}
			const at = new Date();
			await f.addDoc(f.collection(db, 'private_chats', a.chatId, 'messages'), { senderId: a.senderId, text, createdAt: f.Timestamp.fromDate(at), isRead: false });
			const participantData: Record<string, unknown> = { [a.senderId]: { name: a.senderName || 'User', photo: a.senderPhoto } };
			if (otherId) participantData[otherId] = { name: a.otherName || 'User', photo: a.otherPhoto };
			await f.setDoc(
				f.doc(db, 'private_chats', a.chatId),
				{ participants, lastMessage: text, lastMessageTime: f.Timestamp.fromDate(at), lastSenderId: a.senderId, isRead: false, unreadCount: f.increment(1), participantData },
				{ merge: true }
			);
			if (otherId && otherId !== a.senderId) {
				try {
					await f.addDoc(f.collection(db, 'users', otherId, 'notifications'), materialize(f, messageNotification({ senderId: a.senderId, senderName: a.senderName || 'User', senderPhoto: a.senderPhoto, chatId: a.chatId, text, at })));
				} catch {
					// the notification is best effort, as in Flutter
				}
			}
			return 'sent';
		},

		async markChatAsRead(chatId, me) {
			try {
				const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
				await f.updateDoc(f.doc(db, 'private_chats', chatId), { isRead: true, unreadCount: 0 });
				const unread = await f.getDocs(f.query(f.collection(db, 'private_chats', chatId, 'messages'), f.where('senderId', '!=', me), f.where('isRead', '==', false)));
				if (unread.empty) return;
				const batch = f.writeBatch(db);
				for (const d of unread.docs) batch.update(d.ref, { isRead: true });
				await batch.commit();
			} catch {
				// ignored, as in Flutter
			}
		},

		async getCommunityUsers(me, blocked, limit) {
			try {
				const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
				const snap = await f.getDocs(f.query(f.collection(db, 'users'), f.orderBy('lastLoginDate', 'desc'), f.limit(limit)));
				return snap.docs.filter((d) => d.id !== me && !blocked.includes(d.id)).map((d) => toPersonCard(d.id, d.data()));
			} catch {
				return [];
			}
		},

		async getNearbyPeople(q) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			return nearbyPeople(q, {
				async box(field, b) {
					const snap = await f.getDocs(f.query(f.collection(db, 'users'), f.where(field, '>=', new f.GeoPoint(b.minLat, -180)), f.where(field, '<=', new f.GeoPoint(b.maxLat, 180)), f.limit(NEARBY_BOX_LIMIT)));
					return snap.docs.map((d) => ({ id: d.id, data: plainDoc(d.data()) }));
				},
				async country(code) {
					const snap = await f.getDocs(f.query(f.collection(db, 'users'), f.where('countryCode', '==', code), f.limit(NEARBY_COUNTRY_LIMIT)));
					return snap.docs.map((d) => ({ id: d.id, data: plainDoc(d.data()) }));
				}
			});
		},

		watchCommunityLessons(language, cb, onError) {
			let stop = () => {};
			let off = false;
			void (async () => {
				const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
				if (off) return;
				stop = f.onSnapshot(
					f.query(f.collection(db, 'lessons'), f.where('isPublic', '==', true), f.where('language', '==', cleanLang(language)), f.orderBy('createdAt', 'desc'), f.limit(50)),
					(snap) => cb(snap.docs.map((d) => ({ id: d.id, data: plainDoc(d.data()) }))),
					(e) => onError?.(e)
				);
			})();
			return () => {
				off = true;
				stop();
			};
		},

		watchForumPosts(language, cb, onError) {
			let stop = () => {};
			let off = false;
			void (async () => {
				const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
				if (off) return;
				stop = f.onSnapshot(
					f.query(f.collection(db, 'forum_posts'), f.where('language', '==', cleanLang(language)), f.orderBy('createdAt', 'desc'), f.limit(50)),
					(snap) => cb(snap.docs.map((d) => ({ id: d.id, data: plainDoc(d.data()) }))),
					(e) => onError?.(e)
				);
			})();
			return () => {
				off = true;
				stop();
			};
		},

		watchForumComments(postId, cb, onError) {
			let stop = () => {};
			let off = false;
			void (async () => {
				const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
				if (off) return;
				stop = f.onSnapshot(
					f.query(f.collection(db, 'forum_posts', postId, 'comments'), f.orderBy('createdAt', 'asc'), f.limit(100)),
					(snap) => cb(snap.docs.map((d) => ({ id: d.id, data: plainDoc(d.data()) }))),
					(e) => onError?.(e)
				);
			})();
			return () => {
				off = true;
				stop();
			};
		},

		async getSharedLesson(id) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			const snap = await Promise.race([f.getDoc(f.doc(db, 'lessons', id)), new Promise<never>((_, rej) => setTimeout(() => rej(new Error('timeout')), 5000))]);
			return snap.exists() ? { id: snap.id, data: plainDoc(snap.data()) } : null;
		},

		watchLessonComments(lessonId, cb, onError) {
			let stop = () => {};
			let off = false;
			void (async () => {
				const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
				if (off) return;
				stop = f.onSnapshot(
					f.query(f.collection(db, 'lessons', lessonId, 'comments'), f.orderBy('createdAt', 'desc'), f.limit(100)),
					(snap) => cb(snap.docs.map((d) => ({ id: d.id, data: plainDoc(d.data()) }))),
					(e) => onError?.(e)
				);
			})();
			return () => {
				off = true;
				stop();
			};
		},

		async addLessonComment(lessonId, c) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			const batch = f.writeBatch(db);
			// Flutter stores the device clock (Timestamp.fromDate(now)); the server time cannot be wrong or backdated
			batch.set(f.doc(f.collection(db, 'lessons', lessonId, 'comments')), { authorId: c.authorId, authorName: c.authorName, authorPhoto: c.authorPhoto, text: c.text, createdAt: f.serverTimestamp() });
			batch.update(f.doc(db, 'lessons', lessonId), { commentCount: f.increment(1) });
			await batch.commit();
		},

		async incrementLessonViews(lessonId) {
			try {
				const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
				await Promise.race([f.updateDoc(f.doc(db, 'lessons', lessonId), { views: f.increment(1) }), new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 10_000))]);
			} catch {
				// _safeWrite: logged only
			}
		},

		async getForumPost(postId) {
			try {
				const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
				const snap = await f.getDoc(f.doc(db, 'forum_posts', postId));
				return snap.exists() ? { id: snap.id, data: plainDoc(snap.data()) } : null;
			} catch {
				return null;
			}
		},

		async createForumPost(id, data) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			await f.setDoc(f.doc(db, 'forum_posts', id), materialize(f, data));
		},

		async deleteForumPost(id) {
			try {
				const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
				await f.deleteDoc(f.doc(db, 'forum_posts', id));
			} catch {
				// _safeWrite swallows the error in Flutter
			}
		},

		async addForumComment(postId, c) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			const batch = f.writeBatch(db);
			batch.set(f.doc(f.collection(db, 'forum_posts', postId, 'comments')), { authorId: c.authorId, authorName: c.authorName, authorPhoto: c.authorPhoto, content: c.content, createdAt: f.serverTimestamp() });
			batch.update(f.doc(db, 'forum_posts', postId), { commentCount: f.increment(1) });
			await batch.commit();
		},

		async toggleLike(collection, docId, uid) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			const docRef = f.doc(db, collection, docId);
			const likeRef = f.doc(db, collection, docId, 'likes', uid);
			const userLikeRef = f.doc(db, 'users', uid, `liked_${collection}`, docId);
			const liked = (await f.getDoc(likeRef)).exists();
			const batch = f.writeBatch(db);
			if (liked) {
				batch.delete(likeRef);
				batch.delete(userLikeRef);
				batch.update(docRef, { likes: f.increment(-1) });
			} else {
				batch.set(likeRef, { likedAt: f.serverTimestamp() });
				batch.set(userLikeRef, { likedAt: f.serverTimestamp() });
				batch.update(docRef, { likes: f.increment(1) });
			}
			await batch.commit();
			return !liked;
		},

		async getLikedIds(collection, uid) {
			try {
				const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
				return (await f.getDocs(f.collection(db, 'users', uid, `liked_${collection}`))).docs.map((d) => d.id);
			} catch {
				return [];
			}
		},

		async reportRoom(r) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			await f.addDoc(f.collection(db, 'reports'), { roomId: r.roomId, reporterId: r.reporterId, reason: r.reason, description: r.description, timestamp: f.serverTimestamp(), status: 'pending' });
		},
		async getTutors() {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			const snap = await f.getDocs(f.query(f.collection(db, 'tutors'), f.limit(100)));
			return snap.docs.map((d) => ({ id: d.id, data: plainDoc(d.data()) }));
		},
		async saveTutor(id, data) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			await f.setDoc(f.doc(db, 'tutors', id), data, { merge: true });
		},
		async deleteTutor(id) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			await f.deleteDoc(f.doc(db, 'tutors', id));
		},
		async reportTutor(r) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			await f.addDoc(f.collection(db, 'reports'), { targetId: r.targetId, type: 'tutor_profile', reporterId: r.reporterId, reason: r.reason, timestamp: f.serverTimestamp(), status: 'pending' });
		},
		async setFavoriteTutor(me, tutorId, on) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			await f.updateDoc(f.doc(db, 'users', me), { favoriteTutors: on ? f.arrayUnion(tutorId) : f.arrayRemove(tutorId) });
		},
		async reportContent(r) {
			try {
				const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
				await f.addDoc(f.collection(db, 'reports'), { ...r, status: 'pending', createdAt: f.serverTimestamp(), timestamp: f.serverTimestamp() });
			} catch {
				// _safeWrite
			}
		},

		async saveLessonToLibrary(lesson, uid, opts) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			const original = (lesson.originalAuthorId as string | undefined) ?? (lesson.userId as string);
			const existing = await f.getDocs(f.query(f.collection(db, 'lessons'), f.where('userId', '==', uid), f.where('originalAuthorId', '==', original), f.where('title', '==', lesson.title), f.limit(1)));
			if (!existing.empty) return false;
			const id = crypto.randomUUID();
			await f.setDoc(f.doc(db, 'lessons', id), { ...lesson, id, userId: uid, originalAuthorId: original, isPublic: false, isFavorite: opts?.favorite === true, createdAt: f.Timestamp.now(), progress: 0, isLocal: false });
			return true;
		},

		async updateLessonFlags(lessonId, fields) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			await f.updateDoc(f.doc(db, 'lessons', lessonId), fields);
		},

		async deleteLesson(lessonId) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			await f.deleteDoc(f.doc(db, 'lessons', lessonId));
		},

		async addLessonToPlaylist(uid, playlistId, lesson) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			await f.setDoc(
				f.doc(db, 'users', uid, 'playlists', playlistId),
				{ updatedAt: f.serverTimestamp(), lessonIds: f.arrayUnion(lesson.id), thumbnailUrl: lesson.imageUrl ?? '' },
				{ merge: true }
			);
		},

		async createPlaylistWithLesson(uid, name, lesson) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			const ref = f.doc(f.collection(db, 'users', uid, 'playlists'));
			await f.setDoc(ref, {
				id: ref.id,
				name: name.trim(),
				language: lesson.language,
				createdAt: f.serverTimestamp(),
				updatedAt: f.serverTimestamp(),
				lessonIds: [lesson.id],
				thumbnailUrl: lesson.imageUrl ?? ''
			});
			return ref.id;
		},

		async addLessonsToDownloadsPlaylist(uid, language, lessons) {
			const [db, f, { downloadsPlaylistDoc }] = await Promise.all([getDb(), import('firebase/firestore'), import('../domain/downloads')]);
			const d = downloadsPlaylistDoc(language, lessons);
			if (d.lessonIds.length === 0) return;
			await f.setDoc(
				f.doc(db, 'users', uid, 'playlists', d.id),
				{ id: d.id, name: d.name, language: d.language, kind: d.kind, updatedAt: f.serverTimestamp(), lessonIds: f.arrayUnion(...d.lessonIds), thumbnailUrl: d.thumbnailUrl },
				{ merge: true }
			);
		},

		async addLessonsToPlaylist(uid, playlistId, lessons) {
			const ids = [...new Set(lessons.map((l) => l.id).filter((id) => id !== ''))];
			if (ids.length === 0) return;
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			await f.setDoc(f.doc(db, 'users', uid, 'playlists', playlistId), { updatedAt: f.serverTimestamp(), lessonIds: f.arrayUnion(...ids), thumbnailUrl: lessons[0]?.imageUrl ?? '' }, { merge: true });
		},

		async createPlaylistWithLessons(uid, name, language, lessons) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			const ref = f.doc(f.collection(db, 'users', uid, 'playlists'));
			await f.setDoc(ref, {
				id: ref.id,
				name: name.trim(),
				language,
				createdAt: f.serverTimestamp(),
				updatedAt: f.serverTimestamp(),
				lessonIds: [...new Set(lessons.map((l) => l.id).filter((id) => id !== ''))],
				thumbnailUrl: lessons[0]?.imageUrl ?? ''
			});
			return ref.id;
		},

		async saveImportedLesson(doc) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			await f.setDoc(f.doc(db, 'lessons', String(doc.id)), doc, { merge: true });
		},

		async saveGeneratedLesson(doc) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			await f.setDoc(f.doc(db, 'lessons', String(doc.id)), doc, { merge: true });
		},

		async searchCommunity(kind, query, language) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			const field = kind === 'lessons' ? 'title' : 'content';
			const base = kind === 'lessons' ? [f.where('isPublic', '==', true), f.where('language', '==', cleanLang(language))] : [f.where('language', '==', cleanLang(language))];
			const snap = await f.getDocs(f.query(f.collection(db, kind), ...base, f.where(field, '>=', query), f.where(field, '<=', `${query}\uf8ff`), f.limit(20)));
			return snap.docs.map((d) => ({ id: d.id, data: plainDoc(d.data()) }));
		},

		async addXp(uid, xp) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			await f.updateDoc(f.doc(db, 'users', uid), { xp: f.increment(xp) });
		},

		addXpOnUnload(uid, xp, idToken) {
			const project = import.meta.env.MODE === 'integration' ? 'demo-fluly' : firebaseConfig.projectId;
			const origin = import.meta.env.MODE === 'integration' ? `http://${emulator().fsHost}:${emulator().fsPort}` : 'https://firestore.googleapis.com';
			const root = `projects/${project}/databases/(default)/documents`;
			// What updateDoc(users/{uid}, { xp: increment(xp) }) writes: an update that must find the document, with a numeric increment.
			const body = { writes: [{ transform: { document: `${root}/users/${uid}`, fieldTransforms: [{ fieldPath: 'xp', increment: { integerValue: String(Math.trunc(xp)) } }] }, currentDocument: { exists: true } }] };
			try {
				return fetch(`${origin}/v1/${root}:commit`, { method: 'POST', keepalive: true, headers: { Authorization: `Bearer ${idToken}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.ok, () => false);
			} catch {
				return Promise.resolve(false);
			}
		},

		async recordActivity(uid, write) {
			const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
			const batch = f.writeBatch(db);
			const userRef = f.doc(db, 'users', uid);
			batch.set(userRef, { lastActiveAt: f.serverTimestamp(), ...write.user }, { merge: true });
			batch.set(
				f.doc(userRef, 'activeDays', write.dayId),
				{ ...write.day, lastSeenAt: f.serverTimestamp(), opens: f.increment(1) },
				{ merge: true }
			);
			await batch.commit();
		},

		async logStreakReminderEvent(uid, id, data) {
			try {
				const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
				await f.setDoc(f.doc(db, 'users', uid, 'streakEvents', id), { ...data, createdAt: f.serverTimestamp() });
			} catch {
				// Reminders are optional and must not affect learning sessions.
			}
		},

		async getInterestTopics(uid, languageKey) {
			try {
				const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
				const snap = await f.getDocs(f.query(f.collection(db, 'users', uid, 'recommendationProfiles', languageKey, 'topics'), f.orderBy('lastInteractionAt', 'desc'), f.limit(150)));
				return snap.docs.map((d) => ({ id: d.id, data: plainDoc(d.data()) }));
			} catch {
				return []; // recommendations stay usable when the read is denied or offline
			}
		},

		async writeInterestTopics(uid, languageKey, writes) {
			try {
				const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
				const batch = f.writeBatch(db);
				for (const w of writes) {
					const fields: Record<string, unknown> = { topic: w.topic, lastInteractionAt: f.serverTimestamp() };
					for (const [k, v] of Object.entries(w.increments)) fields[k] = f.increment(v);
					batch.set(f.doc(db, 'users', uid, 'recommendationProfiles', languageKey, 'topics', w.docId), fields, { merge: true });
				}
				await batch.commit();
				return true;
			} catch {
				return false; // "Recommendations must remain usable when telemetry is offline/denied"
			}
		},

		async getRecentLessonIds(uid, limit) {
			try {
				const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
				const snap = await f.getDocs(f.query(f.collection(db, 'users', uid, 'lesson_history'), f.orderBy('timestamp', 'desc'), f.limit(limit)));
				return snap.docs.map((d) => String(d.get('lessonId') ?? '')).filter((id) => id !== '');
			} catch {
				return [];
			}
		},

		async migrateGuest(uid, journal: Journal, guestId) {
			try {
				const [db, f] = await Promise.all([getDb(), import('firebase/firestore')]);
				const userRef = f.doc(db, 'users', uid);
				const migrationRef = f.doc(db, 'users', uid, 'guest_migrations', guestId);
				// 1. Claim the aggregate counters exactly once.
				await f.runTransaction(db, async (tx) => {
					const marker = await tx.get(migrationRef);
					if (marker.exists()) return;
					tx.set(
						userRef,
						{
							xp: f.increment(Math.trunc(Number(journal.xp ?? 0))),
							lessonsCompleted: f.increment(completedLessonCount(journal)),
							totalListeningMinutes: f.increment(Math.ceil(Math.trunc(Number(journal.listeningSeconds ?? 0)) / 60)),
							lastActive: f.serverTimestamp()
						},
						{ merge: true }
					);
					tx.set(migrationRef, {
						guestId,
						schemaVersion: 2,
						status: 'claimed',
						claimedAt: f.serverTimestamp()
					});
				});
				// 2. Idempotent upserts, chunked (a Firestore batch holds at most 500 operations).
				const ts = (v: unknown) => {
					const t = typeof v === 'string' ? Date.parse(v) : NaN;
					return Number.isNaN(t) ? null : f.Timestamp.fromMillis(t);
				};
				const writes: Array<{ ref: ReturnType<typeof f.doc>; data: Record<string, unknown> }> = [];
				for (const [lessonId, l] of Object.entries(journal.lessons)) {
					writes.push({
						ref: f.doc(db, 'users', uid, 'lesson_progress', lessonId),
						data: { ...l, migratedFromGuest: guestId, updatedAt: f.serverTimestamp() }
					});
				}
				for (const w of migratableWords(journal)) {
					writes.push({
						ref: f.doc(db, 'users', uid, 'vocabulary', w.id),
						data: {
							...w.data,
							userId: uid,
							migratedFromGuest: guestId,
							lastReviewed: ts(w.data.lastReviewed),
							createdAt: ts(w.data.createdAt)
						}
					});
				}
				for (let i = 0; i < writes.length; i += 400) {
					const batch = f.writeBatch(db);
					for (const w of writes.slice(i, i + 400)) batch.set(w.ref, w.data, { merge: true });
					await batch.commit();
				}
				const batch = f.writeBatch(db);
				const events = journal.events;
				batch.set(
					f.doc(db, 'users', uid, 'guest_activity', guestId),
					{
						guestId,
						schemaVersion: 2,
						createdAt: journal.createdAt,
						lastActive: journal.lastActive,
						lastLanguage: journal.lastLanguage,
						xp: journal.xp,
						listeningSeconds: journal.listeningSeconds,
						lessonCount: Object.keys(journal.lessons).length,
						wordCount: Object.keys(journal.words).length,
						recentEvents: events.length <= 250 ? events : events.slice(events.length - 250),
						migratedAt: f.serverTimestamp()
					},
					{ merge: true }
				);
				batch.set(migrationRef, { status: 'complete', completedAt: f.serverTimestamp() }, { merge: true });
				await batch.commit();
				clearMigrated(browserPrefs());
				return true;
			} catch {
				return false; // keep the journal; the next sign-in retries safely
			}
		}
	};
}
