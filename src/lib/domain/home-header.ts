// The home header's pure rules: the vocabulary milestone (HomeDialogs.getLevelDetails), the level sheet's list
// (AppConstants.proficiencyLevels) and the user-document writes of AuthTargetLanguageChanged / AuthLanguageLevelChanged.
import { resolveLevelCode } from './onboarding';
import { resolveDisplayLevel } from './xp';

/** The word counts the header counts towards: 500, 1000, 2000, 4000, 8000, 16000. */
export const VOCAB_GOALS = [500, 1000, 2000, 4000, 8000, 16000] as const;

export interface LevelDetails {
	fullLabel: string;
	shortLabel: string;
	nextLevel: string;
	nextGoal: number;
	/** 0..1 inside the current band. */
	progress: number;
}

/** HomeDialogs.getLevelDetails */
export function levelDetails(knownWords: number): LevelDetails {
	const n = Math.max(0, Math.trunc(knownWords));
	const bands: Array<[number, string, string, string, number]> = [
		[500, 'A1 - Newcomer', 'Newcomer', 'A1', 0],
		[1000, 'A1 - Beginner', 'A1', 'A2', 500],
		[2000, 'A2 - Elementary', 'A2', 'B1', 1000],
		[4000, 'B1 - Intermediate', 'B1', 'B2', 2000],
		[8000, 'B2 - Upper Intermediate', 'B2', 'C1', 4000]
	];
	for (const [goal, fullLabel, shortLabel, nextLevel, from] of bands) {
		if (n < goal) return { fullLabel, shortLabel, nextLevel, nextGoal: goal, progress: (n - from) / (goal - from) };
	}
	return { fullLabel: 'C1 - Advanced', shortLabel: 'C1', nextLevel: 'C2', nextGoal: 16000, progress: Math.min(1, (n - 8000) / 8000) };
}

/** Vocabulary items the learner knows in a language: status above zero. */
export function knownWordCount(items: Iterable<{ status: number; language: string }>, language: string): number {
	const code = language.toLowerCase();
	let n = 0;
	for (const i of items) if (i.status > 0 && i.language.toLowerCase() === code) n++;
	return n;
}

/** AppConstants.proficiencyLevels, in the order the sheet lists them. */
export const PROFICIENCY_LEVELS = ['A1 - Newcomer', 'A1 - Beginner', 'A2 - Elementary', 'B1 - Intermediate', 'B2 - Upper Intermediate', 'C1 - Advanced'] as const;

/** Index of the first list entry with the same CEFR code (Flutter's indexWhere on resolveCode), 0 when none. */
export function currentLevelIndex(raw: string | null | undefined): number {
	const code = resolveLevelCode(raw);
	const i = PROFICIENCY_LEVELS.findIndex((l) => resolveLevelCode(l) === code);
	return i < 0 ? 0 : i;
}

/** "B1 · Intermediate": the code and the name of a stored level (any stored format). */
export function levelButtonParts(raw: string | null | undefined): { code: string; name: string } {
	const [code, name] = resolveDisplayLevel(raw).split(/\s[–-]\s/);
	return { code: code ?? 'A1', name: name ?? '' };
}

interface LanguageProfile {
	currentLanguage: string;
	targetLanguages: string[];
	languageLevels: Record<string, string>;
}

const lowerKeys = (m: Record<string, string>): Record<string, string> => Object.fromEntries(Object.entries(m).map(([k, v]) => [k.toLowerCase(), v]));

/**
 * AuthTargetLanguageChanged: currentLanguage, and the language added to targetLanguages when new. The web router sends a profile
 * without a level for its current language back to onboarding, so a language that has none yet starts at A1 (as the web onboarding does).
 */
export function switchLanguageUpdate(p: LanguageProfile, language: string): Record<string, unknown> {
	const code = language.toLowerCase();
	const targets = p.targetLanguages.includes(code) ? [...p.targetLanguages] : [...p.targetLanguages, code];
	const updates: Record<string, unknown> = { currentLanguage: code, targetLanguages: targets };
	const levels = lowerKeys(p.languageLevels);
	if (!(code in levels)) updates.languageLevels = { ...levels, [code]: 'A1' };
	return updates;
}

/** AuthLanguageLevelChanged: languageLevels[currentLanguage.toLowerCase()] = level, existing keys lower-cased. 'A1' is sent as 'a1', as the sheet does. */
export function switchLevelUpdate(p: LanguageProfile, level: string): Record<string, unknown> {
	const code = resolveLevelCode(level);
	return { languageLevels: { ...lowerKeys(p.languageLevels), [p.currentLanguage.toLowerCase()]: code === 'A1' ? 'a1' : code } };
}
