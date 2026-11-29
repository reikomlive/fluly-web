// Who is learning what: the language, level and recommendation inputs for home and library, for guests
// (shared Flutter preference keys) and signed-in people (profile).
import type { Backend } from '../../firebase/backend';
import { readJournal } from '../../domain/guest';
import { GUEST_LANGUAGE_CODE_KEY, guestLevelKey } from '../../domain/onboarding';
import { getLangCode } from '../../domain/language';
import type { RecUser } from '../../domain/recommendation';
import { parseVocabularyItem, type VocabularyItem } from '../../domain/vocabulary';
import { session } from '../../state/session.svelte';
import { browserPrefs } from '../../storage/prefs';

export interface Learner {
	language: string;
	level: string | null;
	rec: RecUser;
	signedIn: boolean;
	uid: string | null;
}

export function currentLearner(): Learner {
	const prefs = browserPrefs();
	if (session.status === 'signed-in' && session.profile && session.user) {
		const p = session.profile;
		const language = getLangCode(p.currentLanguage || p.targetLanguages[0] || 'en');
		const level = Object.entries(p.languageLevels).find(([k]) => k.toLowerCase() === language)?.[1] ?? null;
		return {
			language, level, signedIn: true, uid: session.user.uid,
			rec: { currentLanguage: language, languageLevels: p.languageLevels, topics: p.topics, learningGoal: p.learningGoal }
		};
	}
	const language = getLangCode(prefs.getString(GUEST_LANGUAGE_CODE_KEY) ?? 'fr');
	const level = prefs.getString(guestLevelKey(language));
	return {
		language, level, signedIn: false, uid: null,
		rec: { currentLanguage: language, languageLevels: level ? { [language]: level } : {}, topics: [], learningGoal: null }
	};
}

/** One snapshot of the signed-in user's vocabulary (Flutter loads it once for ranking). Guests have none. */
export async function loadVocabularyOnce(backend: Backend, uid: string): Promise<Map<string, VocabularyItem>> {
	return new Promise((resolve) => {
		let done = false;
		let off: (() => void) | null = null;
		const finish = (m: Map<string, VocabularyItem>) => {
			if (done) return;
			done = true;
			queueMicrotask(() => off?.());
			resolve(m);
		};
		off = backend.watchVocabulary(
			uid,
			(docs) => finish(new Map(docs.map((d) => [d.id, parseVocabularyItem(d.data, d.id, { userIdFromPath: uid })]))),
			() => finish(new Map())
		);
		setTimeout(() => finish(new Map()), 6000);
	});
}

/** Lessons the guest already opened (the engine's seen penalty). */
export function seenLessonIds(): Set<string> {
	return new Set(Object.keys(readJournal(browserPrefs()).lessons));
}
