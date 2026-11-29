// Port of screens/onboarding/age_gate.dart: our terms require people to be at least 13.
export const MINIMUM_AGE = 13;

export function ageOn(birth: { year: number; month: number; day: number }, now: Date): number {
	let age = now.getFullYear() - birth.year;
	const month = now.getMonth() + 1;
	if (month < birth.month || (month === birth.month && now.getDate() < birth.day)) age--;
	return age;
}

export const isOldEnough = (birth: { year: number; month: number; day: number }, now: Date) => ageOn(birth, now) >= MINIMUM_AGE;

/** Real calendar date (rejects 31 February). */
export function validDate(y: number, m: number, d: number): boolean {
	const dt = new Date(y, m - 1, d);
	return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
}

export type BirthDateStatus = 'invalid' | 'under' | 'ok';

/**
 * The picker of StepBirthday allows 1900-01-01 up to today and the gate then runs `isOldEnough`.
 * `invalid` is an impossible date, a date in the future or before 1900; `under` is younger than MINIMUM_AGE.
 */
export function birthDateStatus(birth: { year: number; month: number; day: number }, now: Date): BirthDateStatus {
	if (!validDate(birth.year, birth.month, birth.day) || birth.year < 1900) return 'invalid';
	if (new Date(birth.year, birth.month - 1, birth.day).getTime() > now.getTime()) return 'invalid';
	return isOldEnough(birth, now) ? 'ok' : 'under';
}

/** `_blockUnderAge` deletes the account only when it is brand new (no language level yet), never an established one. */
export const mustDeleteBlockedAccount = (languageLevels: Record<string, string>) => Object.keys(languageLevels).length === 0;
