// ProfilePromptPolicy (services/profile/profile_prompt_policy.dart): device-local, account-scoped limits for the quiet
// "complete your profile" suggestion. An impression counts even if ignored. Keys and value encoding are Flutter's
// (`profile_prompt_v1_{uid}_*`, ints as epoch milliseconds), so both apps share the state on one origin.
import type { PrefsStore } from '$lib/storage/prefs';

export type ProfilePromptField = 'photo' | 'bio' | 'topics' | 'goal';
/** Flutter's tab numbers: 1 Library, 4 Inbox, 5 Practice (the web's Speak). */
export type PromptTab = 0 | 1 | 2 | 4 | 5 | 6;

export interface PromptUser {
	id: string;
	createdAt: Date | null;
	photoUrl?: string | null;
	bio?: string | null;
	topics: string[];
	learningGoal?: string | null;
}

const DAY = 86_400_000;
const empty = (s: string | null | undefined) => (s ?? '').trim() === '';

export class ProfilePromptPolicy {
	private readonly shownThisLaunch = new Set<string>();
	constructor(private readonly prefs: PrefsStore) {}

	private key = (id: string, suffix: string) => `profile_prompt_v1_${id}_${suffix}`;

	recordVisit(id: string, tab: number): void {
		const k = this.key(id, `visits_${tab}`);
		this.prefs.setInt(k, (this.prefs.getInt(k) ?? 0) + 1);
	}

	candidate(user: PromptUser, tab: number, now: Date, opts: { allowPhoto?: boolean } = {}): ProfilePromptField | null {
		const allowPhoto = opts.allowPhoto ?? true;
		// No readable createdAt: treated as a new account (the suggestion waits).
		if (this.shownThisLaunch.has(user.id) || !user.createdAt || now.getTime() - user.createdAt.getTime() < DAY || (this.prefs.getInt(this.key(user.id, `visits_${tab}`)) ?? 0) < 2) return null;
		const last = this.prefs.getInt(this.key(user.id, 'last'));
		if (last !== null && now.getTime() - last < 7 * DAY) return null;
		const fields: ProfilePromptField[] = [];
		if (tab === 4 || tab === 5) {
			if (allowPhoto && empty(user.photoUrl)) fields.push('photo');
			if (empty(user.bio)) fields.push('bio');
			if (user.topics.length === 0) fields.push('topics');
		} else if (tab === 1) {
			if (user.topics.length === 0) fields.push('topics');
			if (empty(user.learningGoal)) fields.push('goal');
		}
		for (const field of fields) {
			const prefix = this.key(user.id, field);
			if (this.prefs.getBool(`${prefix}_disabled`) === true || (this.prefs.getInt(`${prefix}_count`) ?? 0) >= 2) continue;
			const seen = this.prefs.getInt(`${prefix}_last`);
			if (seen !== null && now.getTime() - seen < 30 * DAY) continue;
			return field;
		}
		return null;
	}

	recordShown(id: string, field: ProfilePromptField, now: Date): void {
		this.shownThisLaunch.add(id);
		const prefix = this.key(id, field);
		this.prefs.setInt(this.key(id, 'last'), now.getTime());
		this.prefs.setInt(`${prefix}_last`, now.getTime());
		this.prefs.setInt(`${prefix}_count`, (this.prefs.getInt(`${prefix}_count`) ?? 0) + 1);
	}

	disable(id: string, field: ProfilePromptField): void {
		this.prefs.setBool(this.key(id, `${field}_disabled`), true);
	}
}
