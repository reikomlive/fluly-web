// Port of GuestProgressStore (packages/shared_ui/lib/services/guest/guest_progress_store.dart)
// plus the guest gates in reader_screen_web.dart (:392-415 viewed lessons, :1810-1845 taps).
// Keys and JSON shapes are identical so Flutter Web on the same origin reads them (A2).
import type { PrefsStore } from '../storage/prefs';
import { hasUsableTranslation, normalizeTranslation } from './vocabulary';
import { localDateKey } from './usage';

export const SCHEMA_VERSION = 2;
export const JOURNAL_KEY = 'guest_learning_journal_v2';
export const GUEST_ID_KEY = 'guest_learning_id_v2';
export const MAX_EVENTS = 1000;
export const VIEWED_LESSONS_KEY = 'guest_viewed_ids';
export const COMPLETED_LESSONS_KEY = 'completed_lesson_ids';
export const SAVED_WORD_IDS_KEY = 'guest_progress_saved_word_ids';
export const XP_KEY = 'guest_progress_xp';
export const LAST_ACTIVE_KEY = 'guest_progress_last_active';
export const LANGUAGE_KEY = 'guest_progress_language';
export const WORD_TAP_DATE_KEY = 'guest_tap_date';
export const WORD_TAP_COUNT_KEY = 'guest_tap_count';
export const STREAK_DAYS_KEY = 'streak_days';
/** The uid whose streak `streak_days` holds. Written with it by the web streak tracker; Flutter has no such key. */
export const STREAK_OWNER_KEY = 'streak_days_owner';

/**
 * The streak a guest sees. `streak_days` is a cache of the signed-in account's streak (the tracker writes it, and it stays after sign-out;
 * Flutter's guest summary reads the same key and has the same leak). The web marks it with its owner, so a guest never sees an account's
 * streak. A value with no owner (written by Flutter Web in this browser) is shown, as Flutter does.
 */
export function guestStreakDays(prefs: PrefsStore): number {
	if (prefs.getString(STREAK_OWNER_KEY)) return 0;
	return prefs.getInt(STREAK_DAYS_KEY) ?? 0;
}

export const GUEST_LESSON_LIMIT = 50;
export const GUEST_WORD_LIMIT = 50;

type Obj = Record<string, unknown>;

export interface Journal extends Obj {
	schemaVersion: number;
	createdAt: string;
	lastActive: string | null;
	lastLanguage: string | null;
	xp: number;
	listeningSeconds: number;
	lessons: Record<string, Obj>;
	words: Record<string, Obj>;
	events: Obj[];
}

const num = (v: unknown): number => (typeof v === 'number' ? Math.trunc(v) : 0);
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

export function guestLanguage(value: string): string {
	const n = value.trim().replaceAll('_', '-').toLowerCase();
	return n === '' ? 'en' : n;
}

/** `_readJournal`, including the upgrade from legacy per-key counters. */
export function readJournal(prefs: PrefsStore, nowIso: string = new Date().toISOString()): Journal {
	try {
		const raw = prefs.getString(JOURNAL_KEY);
		if (raw !== null) {
			const decoded = JSON.parse(raw);
			if (isObj(decoded)) {
				const j = decoded as Journal;
				j.lessons = isObj(j.lessons) ? (j.lessons as Record<string, Obj>) : {};
				j.words = isObj(j.words) ? (j.words as Record<string, Obj>) : {};
				j.events = Array.isArray(j.events) ? (j.events as Obj[]) : [];
				return j;
			}
		}
	} catch {
		// fall through to the legacy upgrade, as Flutter does
	}
	const language = prefs.getString(LANGUAGE_KEY) ?? 'en';
	const lessons: Record<string, Obj> = {};
	for (const id of prefs.getStringList(VIEWED_LESSONS_KEY) ?? []) {
		lessons[id] = { lessonId: id, language, firstOpenedAt: nowIso, lastOpenedAt: nowIso, openCount: 1, completed: false };
	}
	for (const legacyId of prefs.getStringList(COMPLETED_LESSONS_KEY) ?? []) {
		const id = legacyId.startsWith('guest_') ? legacyId.slice('guest_'.length) : legacyId;
		lessons[id] = { ...(lessons[id] ?? {}), lessonId: id, language, progress: 1.0, completed: true, completedAt: nowIso };
	}
	const words: Record<string, Obj> = {};
	for (const id of prefs.getStringList(SAVED_WORD_IDS_KEY) ?? []) {
		words[`${language}:${id}`] = {
			id,
			word: id,
			baseForm: id,
			translation: '',
			language,
			status: 1,
			createdAt: nowIso,
			lastReviewed: nowIso
		};
	}
	return {
		schemaVersion: SCHEMA_VERSION,
		createdAt: nowIso,
		lastActive: null,
		lastLanguage: prefs.getString(LANGUAGE_KEY),
		xp: prefs.getInt(XP_KEY) ?? 0,
		listeningSeconds: 0,
		lessons,
		words,
		events: []
	};
}

function pushEvent(
	journal: Journal,
	type: string,
	at: string,
	extra: { lessonId?: string | null; wordId?: string | null; value?: number | null } = {}
): void {
	const e: Obj = { type, at };
	if (extra.lessonId != null) e.lessonId = extra.lessonId;
	if (extra.wordId != null) e.wordId = extra.wordId;
	if (extra.value != null) e.value = extra.value;
	journal.events.push(e);
	if (journal.events.length > MAX_EVENTS) journal.events.splice(0, journal.events.length - MAX_EVENTS);
}

/** `_mutate`: apply a change, stamp language/lastActive, persist journal and legacy summary keys. */
function mutate(prefs: PrefsStore, languageCode: string, change: (j: Journal, now: string) => void, now = new Date()): void {
	const iso = now.toISOString();
	const journal = readJournal(prefs, iso);
	change(journal, iso);
	journal.lastLanguage = guestLanguage(languageCode);
	journal.lastActive = iso;
	prefs.setString(JOURNAL_KEY, JSON.stringify(journal));
	prefs.setInt(XP_KEY, num(journal.xp));
	prefs.setString(LANGUAGE_KEY, guestLanguage(languageCode));
	prefs.setString(LAST_ACTIVE_KEY, iso);
}

export function recordLessonOpened(
	prefs: PrefsStore,
	a: { lessonId: string; languageCode: string; lessonType?: string | null },
	now?: Date
): void {
	mutate(
		prefs,
		a.languageCode,
		(journal, at) => {
			if (a.lessonId.trim() === '') return;
			const current: Obj = { ...(journal.lessons[a.lessonId] ?? {}) };
			current.lessonId = a.lessonId;
			current.language = guestLanguage(a.languageCode);
			current.type = a.lessonType ?? current.type ?? 'text';
			current.firstOpenedAt ??= at;
			current.lastOpenedAt = at;
			current.openCount = num(current.openCount) + 1;
			current.completed ??= false;
			journal.lessons[a.lessonId] = current;
			pushEvent(journal, 'lesson_opened', at, { lessonId: a.lessonId });
		},
		now
	);
}

export function recordWordTapped(
	prefs: PrefsStore,
	a: { cleanId: string; word: string; languageCode: string; lessonId: string; sentenceIndex?: number | null },
	now?: Date
): void {
	mutate(
		prefs,
		a.languageCode,
		(journal, at) => {
			if (a.cleanId.trim() === '') return;
			const key = `${guestLanguage(a.languageCode)}:${a.cleanId}`;
			const current: Obj = { ...(journal.words[key] ?? {}) };
			current.id = a.cleanId;
			current.word = a.word;
			current.language = guestLanguage(a.languageCode);
			current.lessonId = a.lessonId;
			current.lastSentenceIndex = a.sentenceIndex ?? null;
			current.firstTappedAt ??= at;
			current.lastTappedAt = at;
			current.tapCount = num(current.tapCount) + 1;
			current.status ??= 0;
			journal.words[key] = current;
			pushEvent(journal, 'word_tapped', at, { lessonId: a.lessonId, wordId: key });
		},
		now
	);
}

export function recordWordSaved(
	prefs: PrefsStore,
	a: {
		cleanId: string;
		languageCode: string;
		word?: string | null;
		translation?: string | null;
		baseForm?: string | null;
		lessonId?: string | null;
		status?: number;
		timestamp?: number | null;
	},
	now?: Date
): void {
	const cleanTranslation = normalizeTranslation(a.translation);
	if (!hasUsableTranslation(cleanTranslation)) return;
	mutate(
		prefs,
		a.languageCode,
		(journal, at) => {
			if (a.cleanId.trim() === '') return;
			const key = `${guestLanguage(a.languageCode)}:${a.cleanId}`;
			const current: Obj = { ...(journal.words[key] ?? {}) };
			current.id = a.cleanId;
			current.word = a.word ?? current.word ?? a.cleanId;
			current.baseForm = a.baseForm ?? current.baseForm ?? a.cleanId;
			current.translation = cleanTranslation;
			current.language = guestLanguage(a.languageCode);
			current.lessonId = a.lessonId ?? current.lessonId ?? null;
			current.status = Math.min(5, Math.max(0, a.status ?? 1));
			current.timestamp = a.timestamp ?? current.timestamp ?? null;
			current.savedAt = at;
			current.lastReviewed = at;
			current.createdAt ??= at;
			journal.words[key] = current;
			pushEvent(journal, 'word_saved', at, { lessonId: a.lessonId, wordId: key });
		},
		now
	);
}

/** GuestProgressStore.recordLessonCompleted */
export function recordLessonCompleted(prefs: PrefsStore, a: { lessonId: string; languageCode: string }, now?: Date): void {
	mutate(
		prefs,
		a.languageCode,
		(journal, at) => {
			if (a.lessonId.trim() === '') return;
			const current: Obj = { ...(journal.lessons[a.lessonId] ?? {}) };
			current.lessonId = a.lessonId;
			current.language = guestLanguage(a.languageCode);
			current.progress = 1.0;
			current.completed = true;
			current.completedAt ??= at;
			journal.lessons[a.lessonId] = current;
			pushEvent(journal, 'lesson_completed', at, { lessonId: a.lessonId });
		},
		now
	);
}

/** GuestProgressStore.recordXp */
export function recordXp(prefs: PrefsStore, a: { xp: number; languageCode: string }, now?: Date): void {
	mutate(
		prefs,
		a.languageCode,
		(journal, at) => {
			if (a.xp <= 0) return;
			journal.xp = num(journal.xp) + a.xp;
			pushEvent(journal, 'xp_earned', at, { value: a.xp });
		},
		now
	);
}

export function recordListening(
	prefs: PrefsStore,
	a: { seconds: number; languageCode: string; lessonId?: string | null },
	now?: Date
): void {
	mutate(
		prefs,
		a.languageCode,
		(journal, at) => {
			if (a.seconds <= 0) return;
			journal.listeningSeconds = num(journal.listeningSeconds) + a.seconds;
			pushEvent(journal, 'listening', at, { lessonId: a.lessonId, value: a.seconds });
		},
		now
	);
}

export function hasJournalProgress(j: Journal): boolean {
	return (
		Object.keys(j.lessons).length > 0 ||
		Object.keys(j.words).length > 0 ||
		num(j.xp) > 0 ||
		num(j.listeningSeconds) > 0
	);
}

/** Journal words with a usable translation, in migration order (reader store `migrateToFirebase`). */
export function migratableWords(j: Journal): Array<{ id: string; data: Obj }> {
	const out: Array<{ id: string; data: Obj }> = [];
	for (const [key, value] of Object.entries(j.words)) {
		if (!hasUsableTranslation(typeof value.translation === 'string' ? value.translation : null)) continue;
		out.push({ id: typeof value.id === 'string' || typeof value.id === 'number' ? String(value.id) : key, data: value });
	}
	return out;
}

export function completedLessonCount(j: Journal): number {
	return Object.values(j.lessons).filter((l) => l.completed === true).length;
}

export function guestId(prefs: PrefsStore, makeId: () => string = () => crypto.randomUUID()): string {
	let id = prefs.getString(GUEST_ID_KEY);
	if (id === null || id === '') {
		id = makeId();
		prefs.setString(GUEST_ID_KEY, id);
	}
	return id;
}

/** `_clearMigrated`: removes the journal and every legacy guest key after a successful migration. */
export function clearMigrated(prefs: PrefsStore): void {
	for (const key of [
		JOURNAL_KEY,
		GUEST_ID_KEY,
		VIEWED_LESSONS_KEY,
		COMPLETED_LESSONS_KEY,
		SAVED_WORD_IDS_KEY,
		XP_KEY,
		LAST_ACTIVE_KEY,
		LANGUAGE_KEY,
		WORD_TAP_DATE_KEY,
		WORD_TAP_COUNT_KEY
	]) {
		prefs.remove(key);
	}
}

// ---- gates ------------------------------------------------------------------

/** `_checkGuestAccess`: 50 distinct lessons, then blocked. A newly viewed lesson is recorded. */
export function checkGuestLessonAccess(prefs: PrefsStore, lessonId: string): 'allowed' | 'blocked' {
	const viewed = prefs.getStringList(VIEWED_LESSONS_KEY) ?? [];
	if (viewed.includes(lessonId)) return 'allowed';
	if (viewed.length >= GUEST_LESSON_LIMIT) return 'blocked';
	prefs.setStringList(VIEWED_LESSONS_KEY, [...viewed, lessonId]);
	return 'allowed';
}

/** `_checkGuestTapLimit`: 50 lookups per local day; the date key resets the counter. */
export function consumeGuestTap(prefs: PrefsStore, now: Date = new Date()): boolean {
	const today = localDateKey(now);
	const lastDate = prefs.getString(WORD_TAP_DATE_KEY) ?? '';
	let count = prefs.getInt(WORD_TAP_COUNT_KEY) ?? 0;
	if (lastDate !== today) {
		count = 0;
		prefs.setString(WORD_TAP_DATE_KEY, today);
	}
	if (count < GUEST_WORD_LIMIT) {
		prefs.setInt(WORD_TAP_COUNT_KEY, count + 1);
		return true;
	}
	return false;
}

/** Resume key (TodayPlanStore): `lesson_resume_v1:<uid|guest>:<lang>`, value [lessonId, page, positionMs]. */
export function resumeKey(userId: string, langCodeResolved: string): string {
	return `lesson_resume_v1:${userId}:${langCodeResolved}`;
}

export interface Resume {
	lessonId: string;
	page: number;
	positionMs: number;
}

export function loadResume(prefs: PrefsStore, key: string): Resume | null {
	const v = prefs.getStringList(key);
	if (v === null || v.length !== 3) return null;
	return { lessonId: v[0], page: parseInt(v[1], 10) || 0, positionMs: parseInt(v[2], 10) || 0 };
}

export function saveResume(
	prefs: PrefsStore,
	key: string,
	a: { lessonId: string; page: number; positionMs: number; completed: boolean }
): void {
	if (!a.completed && a.page <= 0 && a.positionMs < 1000) return;
	if (a.completed) {
		if (prefs.getStringList(key)?.[0] !== a.lessonId) return;
		prefs.remove(key);
	} else {
		prefs.setStringList(key, [a.lessonId, `${a.page}`, `${a.positionMs}`]);
	}
}
