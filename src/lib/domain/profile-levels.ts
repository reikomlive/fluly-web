// Language levels in users/{uid}.languageLevels. Flutter's edit profile writes "A1 - Newcomer" (a hyphen); onboarding, the home and the
// placement test write the bare code ("A1", "a1"). Both are read; edit profile writes the long form, like Flutter.
export const PROFILE_LEVELS = [
	{ code: 'A1', value: 'A1 - Newcomer', label: 'Newcomer' },
	{ code: 'A2', value: 'A2 - Elementary', label: 'Elementary' },
	{ code: 'B1', value: 'B1 - Intermediate', label: 'Intermediate' },
	{ code: 'B2', value: 'B2 - Upper Intermediate', label: 'Upper Intermediate' },
	{ code: 'C1', value: 'C1 - Advanced', label: 'Advanced' },
	{ code: 'C2', value: 'C2 - Proficient', label: 'Proficient' }
] as const;
export const DEFAULT_LEVEL_VALUE = PROFILE_LEVELS[0].value;

const NAMES: Record<string, string> = { newcomer: 'A1', beginner: 'A1', elementary: 'A2', intermediate: 'B1', 'upper intermediate': 'B2', advanced: 'C1', proficient: 'C2', mastery: 'C2' };

/** "A1", "a1", "A1 - Newcomer", "A1 – Newcomer" or "Newcomer" give "A1"; anything else gives null. */
export function levelCode(raw: string | null | undefined): (typeof PROFILE_LEVELS)[number]['code'] | null {
	const clean = (raw ?? '').toLowerCase().trim();
	if (!clean) return null;
	const first = clean.split(/[\s\-–]/)[0].toUpperCase();
	const hit = PROFILE_LEVELS.find((l) => l.code === first);
	if (hit) return hit.code;
	const named = NAMES[clean];
	return (PROFILE_LEVELS.find((l) => l.code === named)?.code) ?? null;
}

/** The value edit profile writes for a stored level (in any format); the default level when it is unreadable. */
export function levelValue(raw: string | null | undefined): string {
	const code = levelCode(raw);
	return PROFILE_LEVELS.find((l) => l.code === code)?.value ?? DEFAULT_LEVEL_VALUE;
}
