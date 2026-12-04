import { beforeEach, describe, expect, it } from 'vitest';
import { ProfilePromptPolicy, type PromptUser } from '../../src/lib/domain/profile-prompt-policy';
import { FlutterPrefs, MemoryPrefs } from '../../src/lib/storage/prefs';

// Port of packages/shared_ui/test/profile_prompt_policy_test.dart
const now = new Date(2026, 10, 7);
const days = (n: number) => new Date(now.getTime() + n * 86_400_000);
const user = (id: string, extra: Partial<PromptUser> = {}): PromptUser => ({ id, createdAt: days(-10), topics: [], ...extra });
let prefs: MemoryPrefs;
let policy: ProfilePromptPolicy;
beforeEach(() => {
	prefs = new MemoryPrefs();
	policy = new ProfilePromptPolicy(prefs);
});
const visits = (id: string, tab: number) => {
	policy.recordVisit(id, tab);
	policy.recordVisit(id, tab);
};

describe('ProfilePromptPolicy', () => {
	it('requires repeated relevant visits; never prompts on home', () => {
		expect(policy.candidate(user('a'), 5, now)).toBeNull();
		policy.recordVisit('a', 5);
		expect(policy.candidate(user('a'), 5, now)).toBeNull();
		policy.recordVisit('a', 5);
		expect(policy.candidate(user('a'), 5, now)).toBe('photo');
		visits('a', 0);
		expect(policy.candidate(user('a'), 0, now)).toBeNull();
	});
	it('context and missing fields select the relevant question', () => {
		visits('a', 1);
		visits('a', 4);
		expect(policy.candidate(user('a'), 1, now)).toBe('topics');
		expect(policy.candidate(user('a', { photoUrl: 'photo' }), 4, now)).toBe('bio');
		expect(policy.candidate(user('a', { topics: ['Music'] }), 1, now)).toBe('goal');
		expect(policy.candidate(user('a', { topics: ['Music'], learningGoal: 'Travel' }), 1, now)).toBeNull();
		expect(policy.candidate(user('a', { createdAt: now }), 4, now)).toBeNull();
		expect(policy.candidate(user('a', { createdAt: null }), 4, now)).toBeNull();
	});
	it('the photo is skipped where the app cannot take one', () => {
		visits('a', 5);
		expect(policy.candidate(user('a'), 5, now, { allowPhoto: false })).toBe('bio');
	});
	it('launch and persisted global cooldown apply across contexts', () => {
		visits('a', 5);
		visits('a', 1);
		policy.recordShown('a', 'photo', now);
		expect(policy.candidate(user('a'), 1, days(8))).toBeNull();
		policy = new ProfilePromptPolicy(prefs);
		expect(policy.candidate(user('a'), 1, days(6))).toBeNull();
		expect(policy.candidate(user('a'), 1, days(8))).toBe('topics');
	});
	it('field cooldown, maximum impressions and permanent dismissal persist', () => {
		visits('a', 5);
		policy.recordShown('a', 'photo', now);
		policy = new ProfilePromptPolicy(prefs);
		expect(policy.candidate(user('a'), 5, days(8))).toBe('bio');
		expect(policy.candidate(user('a'), 5, days(31))).toBe('photo');
		policy.recordShown('a', 'photo', days(31));
		policy = new ProfilePromptPolicy(prefs);
		policy.disable('a', 'bio');
		expect(policy.candidate(user('a'), 5, days(70))).toBe('topics');
		visits('b', 5);
		expect(policy.candidate(user('b'), 5, now)).toBe('photo');
	});
	it('a field is shown at most twice', () => {
		visits('a', 4);
		policy.recordShown('a', 'photo', now);
		policy = new ProfilePromptPolicy(prefs);
		policy.recordShown('a', 'photo', days(31));
		policy = new ProfilePromptPolicy(prefs);
		expect(policy.candidate(user('a'), 4, days(90))).toBe('bio');
	});
	it('uses Flutter\'s keys and value encoding', () => {
		const raw = new Map<string, string>();
		const store = { getItem: (k: string) => raw.get(k) ?? null, setItem: (k: string, v: string) => void raw.set(k, v), removeItem: (k: string) => void raw.delete(k) };
		const p = new ProfilePromptPolicy(new FlutterPrefs(store));
		p.recordVisit('u1', 5);
		p.recordShown('u1', 'bio', now);
		p.disable('u1', 'bio');
		expect(raw.get('flutter.profile_prompt_v1_u1_visits_5')).toBe('1');
		expect(raw.get('flutter.profile_prompt_v1_u1_last')).toBe(String(now.getTime()));
		expect(raw.get('flutter.profile_prompt_v1_u1_bio_count')).toBe('1');
		expect(raw.get('flutter.profile_prompt_v1_u1_bio_disabled')).toBe('true');
	});
});
