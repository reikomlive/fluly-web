// Port of LanguageHelper.calculateSmartXP / getWordComplexityMultiplier / getStopWords
// and UserModel.currentLevel (+ LevelHelper.resolveDisplayLevel).
import { getLangCode, usesNoSpaces } from './language';
import { STOP_WORDS } from './stopwords-data';

const SCRIPT_BONUS = new Set(['ar', 'hi', 'th', 'am', 'ti', 'km', 'lo', 'my', 'ka', 'hy', 'he', 'ary']);

export function getStopWords(langCode: string): ReadonlySet<string> {
	return new Set(STOP_WORDS[getLangCode(langCode)] ?? []);
}

export function getWordComplexityMultiplier(word: string, langCode: string): number {
	let multiplier = 1.0;
	const code = getLangCode(langCode);
	if (!usesNoSpaces(word, code)) {
		if (word.length > 8) multiplier += 0.4;
		if (word.length > 12) multiplier += 0.6;
	} else {
		if (word.length > 2) multiplier += 0.5;
		if (word.length > 4) multiplier += 1.0;
	}
	if (SCRIPT_BONUS.has(code)) multiplier += 0.2;
	return multiplier;
}

export function calculateSmartXP(args: {
	word: string;
	langCode: string;
	oldStatus: number;
	newStatus: number;
	userLevel: string;
}): number {
	const cleanWord = args.word.toLowerCase().trim();
	if (cleanWord === '') return 0;
	if (getStopWords(args.langCode).has(cleanWord)) return 1;
	if (args.oldStatus >= 5) return 0;
	const multiplier = getWordComplexityMultiplier(cleanWord, args.langCode);
	let progressionBonus = 0;
	if (args.oldStatus === 0 && args.newStatus > 0) progressionBonus = 5;
	else if (args.newStatus > args.oldStatus) progressionBonus = 2;
	const beginner = args.userLevel.includes('A1') || args.userLevel.includes('A2');
	if (beginner && multiplier > 1.4) progressionBonus += 3;
	return Math.round(1 * multiplier + progressionBonus);
}

const LABELS: Record<string, string> = {
	a1: 'Newcomer',
	a2: 'Elementary',
	b1: 'Intermediate',
	b2: 'Upper Intermediate',
	c1: 'Advanced',
	c2: 'Mastery'
};

export function resolveDisplayLevel(raw: string | null | undefined): string {
	if (raw === null || raw === undefined || raw === '') return 'A1 – Newcomer';
	const clean = raw.toLowerCase().trim();
	if (clean in LABELS) return `${clean.toUpperCase()} – ${LABELS[clean]}`;
	const codePart = clean.split(/[\s\-–]/)[0];
	if (codePart in LABELS) return `${codePart.toUpperCase()} – ${LABELS[codePart]}`;
	for (const [k, v] of Object.entries(LABELS)) {
		if (v.toLowerCase() === clean) return `${k.toUpperCase()} – ${v}`;
	}
	return raw;
}

/** UserModel.currentLevel */
export function currentLevel(profile: { currentLanguage?: string; languageLevels?: Record<string, string> }): string {
	const lang = profile.currentLanguage ?? '';
	if (lang === '') return 'A1 – Newcomer';
	return resolveDisplayLevel(profile.languageLevels?.[lang.toLowerCase()]);
}
