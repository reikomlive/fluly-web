// PlacementTestView._suggestLesson: the "perfect first lesson" after a calibrated placement. Flutter calls SmartRecommender.recommend with the
// user's level for the language replaced by the placement's level and the mood "Recommend a balanced <overall level> lesson after a calibrated
// placement.". The candidates are all the lessons of the current language (all.json). This reuses the web's recommender (domain/smart-recommender.ts) and the same
// signals and AI step as the Lesson Finder; every failure leaves the local pick, and no lessons means no suggestion.
import type { Backend } from '../../firebase/backend';
import type { LessonCard } from '../../domain/card';
import { adaptiveLevel, aiRecommendation, parseChoice, recommendPlan, toCandidates } from '../../domain/smart-recommender';
import { loadAll, loadPool } from '../home/catalog-client';
import { loadRecentLessonIds, loadTrustedAdaptiveLevel } from '../recommendation/signals';
import { webTools } from '../web-tools/web-tools';

export const placementMood = (overallLevel: string) => `Recommend a balanced ${overallLevel} lesson after a calibrated placement.`;

export interface FirstLessonArgs {
	backend: Backend;
	uid: string;
	/** Language code of the test. */
	language: string;
	/** The assessment's normalized level (the profile level Flutter overrides). */
	level: string;
	/** The assessment's overall level, for the mood text. */
	overall: string;
	topics: readonly string[];
	signal?: { readonly aborted: boolean };
}

export async function suggestFirstLesson(a: FirstLessonArgs): Promise<LessonCard | null> {
	// Flutter recommends from every lesson of the language; the pool only stands in when all.json is missing.
	const everything = await loadAll(a.language);
	const pool = everything.length > 0 ? everything : await loadPool(a.language);
	if (pool.length === 0) return null;
	// `_adaptiveLevel`: a trusted earlier placement wins over the level passed in; this runs before the new result is saved, as in the app.
	const [seen, inferred] = await Promise.all([loadRecentLessonIds(a.backend, a.uid, 30), loadTrustedAdaptiveLevel(a.backend, a.uid, a.language)]);
	const input = { level: adaptiveLevel({ inferredLevel: inferred, level: a.level }), topics: a.topics, mood: placementMood(a.overall), seen };
	const plan = recommendPlan(pool, a.language, input);
	let r = plan.local;
	if (r && plan.candidates?.length) {
		const sent = plan.candidates;
		const candidates = toCandidates(sent);
		try {
			const answer = parseChoice(await webTools('lesson-analysis', { mood: input.mood, level: input.level, topics: input.topics.slice(0, 10).map((x) => x.slice(0, 40)), candidates }), candidates);
			const ai = answer.kind === 'choice' ? aiRecommendation(sent, answer) : null;
			if (ai) r = ai;
		} catch {
			// no AI this time: the local pick stands
		}
	}
	return r?.card ?? null;
}
