import { readFileSync, existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decideRedirect, safeNext, tabLocation, type RedirectInput } from '../../src/lib/domain/routing';
import { PREMIUM_FIELDS, hasSavedLearningLanguage, newUserDoc, passesUserCreateRule, registrationDoc } from '../../src/lib/domain/user-profile';
import { isCompleteForUser, markComplete, resetOnboarding, resolveLevelCode, saveGuestSetup } from '../../src/lib/domain/onboarding';
import { MemoryPrefs } from '../../src/lib/storage/prefs';

const codebase = process.env.FLULY_CODEBASE_DIR ?? '/Users/mac/projects/fluly_codebase';
const userModel = `${codebase}/packages/shared_models/lib/src/user/user_model.dart`;

describe.skipIf(!existsSync(userModel))('registration document vs Flutter UserModel.toMap', () => {
	it('has exactly the keys UserModel.toMap writes', () => {
		const src = readFileSync(userModel, 'utf8');
		const body = src.slice(src.indexOf('Map<String, dynamic> toMap()'), src.indexOf('UserModel copyWith('));
		const keys = [...body.matchAll(/^\s{6}'([A-Za-z]+)':/gm)].map((m) => m[1]);
		expect(keys.length).toBeGreaterThan(60);
		expect(Object.keys(newUserDoc({ email: 'a@b.c', displayName: 'A', createdAt: new Date() })).sort()).toEqual([...new Set(keys)].sort());
	});
});

describe('user create rule', () => {
	const base = { email: 'a@b.c', displayName: 'A', createdAt: new Date('2026-01-01T00:00:00Z') };
	it('registration and recovery documents pass; Premium fields are never written', () => {
		for (const doc of [registrationDoc(base), newUserDoc(base)]) {
			expect(passesUserCreateRule(doc)).toBe(true);
			expect(doc.isPremium).toBe(false);
			for (const f of PREMIUM_FIELDS) if (f !== 'isPremium') expect(doc).not.toHaveProperty(f);
		}
	});
	it('the rule check itself rejects a Premium grant', () => {
		expect(passesUserCreateRule({ ...registrationDoc(base), isPremium: true })).toBe(false);
		expect(passesUserCreateRule({ ...registrationDoc(base), premiumType: 'pro' })).toBe(false);
	});
	it('Flutter defaults: Google/email sign-up uses en/en/[es]; the recovery path leaves model defaults', () => {
		expect(registrationDoc(base)).toMatchObject({ nativeLanguage: 'en', currentLanguage: 'en', targetLanguages: ['es'], xp: 0, streakDays: 0, roles: ['student'], dailyGoalMinutes: 15 });
		expect(newUserDoc(base)).toMatchObject({ nativeLanguage: 'en', currentLanguage: '', targetLanguages: [] });
	});
});

describe('onboarding preferences (shared keys)', () => {
	it('markComplete / isCompleteForUser per account, legacy flag adoption, reset', () => {
		const p = new MemoryPrefs();
		expect(isCompleteForUser(p, 'u1', false)).toBe(false);
		markComplete(p, 'u1');
		expect(isCompleteForUser(p, 'u1', false)).toBe(true);
		expect(isCompleteForUser(p, 'u2', true)).toBe(false);
		resetOnboarding(p);
		p.setBool('onboarding_complete', true); // legacy device-wide flag
		expect(isCompleteForUser(p, 'u3', false)).toBe(false);
		expect(isCompleteForUser(p, 'u3', true)).toBe(true);
		expect(p.getString('onboarding_completed_user_id')).toBe('u3');
	});
	it('guest setup writes the Flutter keys', () => {
		const p = new MemoryPrefs();
		saveGuestSetup(p, 'es', 'A2');
		expect(p.getString('guest_language_code')).toBe('es');
		expect(p.getString('guest_level_es')).toBe('A2');
		expect(p.getBool('onboarding_guest_access')).toBe(true);
	});
	it('level codes', () => {
		expect(resolveLevelCode('a2 - Elementary')).toBe('A2');
		expect(resolveLevelCode(undefined)).toBe('A1');
	});
	it('hasSavedLearningLanguage', () => {
		expect(hasSavedLearningLanguage({ nativeLanguage: 'en', currentLanguage: 'FR', languageLevels: { fr: 'A1' } })).toBe(true);
		expect(hasSavedLearningLanguage({ nativeLanguage: '', currentLanguage: 'fr', languageLevels: { fr: 'A1' } })).toBe(false);
	});
});

const base: RedirectInput = { path: '/home', search: '', status: 'guest', onboardingComplete: false, hasGuestLanguage: false, pendingRoom: null, wasLoggedIn: false };
const r = (o: Partial<RedirectInput>) => decideRedirect({ ...base, ...o });

describe('router redirect rules (app_router.dart:142-277)', () => {
	it('does nothing while auth initialises', () => expect(r({ status: 'initializing' }).to).toBeNull());
	it('guest without a chosen language goes to onboarding, keeping the tab', () => {
		expect(r({}).to).toBe('/onboarding');
		expect(r({ search: '?tab=library' }).to).toBe('/onboarding?tab=library');
		expect(r({ search: '?tab=home' }).to).toBe('/onboarding');
		expect(r({ search: '?tab=bogus' }).to).toBe('/onboarding');
	});
	it('guest with a language skips onboarding/welcome and may use /home', () => {
		expect(r({ hasGuestLanguage: true }).to).toBeNull();
		expect(r({ hasGuestLanguage: true, path: '/onboarding', search: '?tab=library' }).to).toBe('/home?tab=library');
		expect(r({ hasGuestLanguage: true, path: '/welcome' }).to).toBe('/home');
	});
	it('guests can reach login routes and lessons', () => {
		for (const path of ['/login', '/login/email', '/web-login', '/lesson/x']) expect(r({ path }).to).toBeNull();
	});
	it('/complete-profile is not available to guests on web', () => expect(r({ path: '/complete-profile' }).to).toBe('/home'));
	it('records a valid ?room= and ignores a malformed one', () => {
		expect(r({ path: '/login', search: '?room=abc_12-X' }).pendingRoom).toBe('/speak/room/abc_12-X');
		expect(r({ path: '/login', search: '?room=../x' }).pendingRoom).toBeUndefined();
	});
	it('signed in without onboarding goes to onboarding, except for lessons', () => {
		const s = { status: 'signed-in' as const };
		expect(r({ ...s, path: '/home' }).to).toBe('/onboarding');
		expect(r({ ...s, path: '/lesson/abc' }).to).toBeNull();
		expect(r({ ...s, path: '/onboarding' }).to).toBeNull();
	});
	it('signed in with onboarding done leaves auth/onboarding routes, honouring pending room and ?next=', () => {
		const s = { status: 'signed-in' as const, onboardingComplete: true };
		expect(r({ ...s, path: '/onboarding' }).to).toBe('/home');
		expect(r({ ...s, path: '/login' }).to).toBe('/home');
		expect(r({ ...s, path: '/login/email', next: '/lesson/x' }).to).toBe('/lesson/x');
		expect(r({ ...s, path: '/login', next: '//evil.example' }).to).toBe('/home');
		expect(r({ ...s, path: '/login', pendingRoom: '/speak/room/r1' })).toMatchObject({ to: '/speak/room/r1' });
		expect(r({ ...s, path: '/home' }).to).toBeNull();
	});
	it('an explicit sign-out returns to the start page', () => expect(r({ wasLoggedIn: true }).to).toBe('/'));
});

describe('helpers', () => {
	it('safeNext only follows same-origin absolute paths', () => {
		expect(safeNext('/lesson/a')).toBe('/lesson/a');
		for (const bad of ['https://x.io', '//x.io', 'javascript:1', '\\x', '', null, undefined]) expect(safeNext(bad as string)).toBeNull();
	});
	it('safeNext refuses control characters the URL parser would strip into a protocol-relative URL', () => {
		for (const bad of ['/\t/evil.com', '/\n/evil.com', '/\r//evil.com', '/a\u0000b']) expect(safeNext(bad)).toBeNull();
		expect(new URL('/\t/evil.com', 'https://fluly.io').host).toBe('evil.com'); // why it matters
	});
	it('tabLocation', () => expect(tabLocation('?tab=review', '/home')).toBe('/home?tab=review'));
});
