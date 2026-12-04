// The ranked recommendation pool of a learner, for screens other than the Home (which ranks the same way inline): the catalog's
// lessons of the language (all.json) scored with the learner's vocabulary, interest profile, placement level and recent history.
import { toRec, type CardManifest, type LessonCard } from '../../domain/card';
import { getLangCode } from '../../domain/language';
import { parseWordFrequencies, rankLessons } from '../../domain/recommendation';
import { getBackend } from '../../firebase/backend';
import { loadAll, loadManifest, loadPool, loadPoolWords } from '../home/catalog-client';
import { loadVocabularyOnce, seenLessonIds, type Learner } from '../home/learner.svelte';

export interface Ranking {
	manifest: CardManifest;
	/** The pool, best first. */
	ranked: LessonCard[];
	/** Ranks further candidates with the same signals (RecommendationBloc's next page). */
	rank(cards: LessonCard[]): LessonCard[];
}

export async function loadRanking(l: Learner): Promise<Ranking | null> {
	const manifest = await loadManifest(l.language);
	if (!manifest) return null;
	// Candidates: every lesson of the language (RecommendationBloc scores all loaded lessons); the pool only when all.json is missing.
	const everything = await loadAll(l.language);
	const poolCards = everything.length > 0 ? everything : await loadPool(l.language);
	const code = getLangCode(l.language);
	const backend = l.uid ? await getBackend() : null;
	const signals = l.uid ? await import('./signals') : null;
	const [vocab, interest, seen, inferredLevel] =
		backend && signals && l.uid
			? await Promise.all([loadVocabularyOnce(backend, l.uid), signals.loadInterestProfile(backend, l.uid, code), signals.loadRecentLessonIds(backend, l.uid, 30), signals.loadTrustedAdaptiveLevel(backend, l.uid, code)])
			: [new Map(), undefined, seenLessonIds(), null];
	let learnedHere = 0;
	for (const v of vocab.values()) if (v.status > 0 && getLangCode(v.language) === code) learnedHere++;
	const freq = l.uid && learnedHere >= 15 ? await loadPoolWords(l.language) : {};
	const score = (cards: LessonCard[], withFreq: boolean) => {
		const byId = new Map(cards.map((c) => [c.id, c]));
		return rankLessons({
			lessons: cards.map((c) => ({ ...toRec(c), freq: withFreq ? parseWordFrequencies(freq[c.id]) : undefined })),
			vocab, user: l.rec, interest, inferredLevel, seen
		}).map((r) => byId.get(r.id) as LessonCard);
	};
	return { manifest, ranked: score(poolCards, true), rank: (cards) => score(cards, false) };
}
