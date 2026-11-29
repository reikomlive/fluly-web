import { describe, expect, it } from 'vitest';
import { PlacementEngine, initialAssessmentDocs, isMeasurementApproved, learnerPriorDoc, parsePlacementItem } from '../../src/lib/domain/placement';
import { buildProfileUpdate } from '../../src/lib/domain/profile';
import { adminGet, adminList, adminSet, backend, denied, idTokenOf, restWrite, signedInUser } from './helpers';

const DOMAINS = ['vocabulary', 'grammar', 'reading', 'listening'];
const item = (d: string, i: number, status = 'approvedHuman') => ({
	language: 'es', domain: d, format: d === 'listening' ? 'listeningMultipleChoice' : 'multipleChoice', difficulty: -2.5 + i * 0.7, discrimination: 1.2, prompt: `${d} ${i}`, options: ['a', 'b', 'c', 'd'], correctIndex: i % 4,
	reviewStatus: status, bankVersion: 'v1', reviewerId: 'rev', reviewedAt: new Date('2026-01-01T00:00:00Z'), audioText: d === 'listening' ? 'hola' : ''
});

describe('placement', () => {
	it('loads only approved items (the rules allow exactly that query), runs the engine, and saves profile + attempt in one batch', async () => {
		const b = await backend();
		const { uid } = await signedInUser('place');
		for (const d of DOMAINS) for (let i = 0; i < 8; i++) await adminSet(`placementItemBanks/es/items/${d[0]}${i}`, item(d, i));
		await adminSet('placementItemBanks/es/items/draft1', item('grammar', 1, 'aiCandidate'));
		const docs = await b.loadPlacementBank('es');
		expect(docs).toHaveLength(32);
		expect(docs.some((d) => d.id === 'draft1')).toBe(false);
		const items = docs.map((d) => parsePlacementItem(d.id, 'es', d.data)).filter(isMeasurementApproved);
		expect(items).toHaveLength(32); // Timestamps came back in a parseable shape
		const engine = new PlacementEngine({ items, language: 'es', initialLevel: 'A1' });
		expect(engine.hasMinimumCoverage).toBe(true);
		for (let n = 0; n < 8; n++) {
			const it = engine.nextItem()!;
			engine.answer({ item: it, selectedIndex: it.correctIndex, responseTimeMs: 1500 });
		}
		const assessment = engine.result();
		const d = initialAssessmentDocs(assessment);
		await b.savePlacementAssessment(uid, 'es', d);
		expect(await adminGet(`users/${uid}/placementProfiles/es`)).toMatchObject({ language: 'es', calibrationSource: 'reviewed_item_bank', bankVersion: 'v1' });
		const attempts = await adminList(`users/${uid}/placementProfiles/es/attempts`);
		expect(attempts).toHaveLength(1);
		expect(((await adminGet(`users/${uid}/placementProfiles/es/attempts/${attempts[0]}`))?.responses as unknown[]).length).toBe(8);
		await b.savePlacementPrior(uid, 'fr', learnerPriorDoc('fr', 'b1'));
		expect(await adminGet(`users/${uid}/placementProfiles/fr`)).toMatchObject({ overallLevel: 'B1', calibrationSource: 'learner_selected_start', isProvisional: true });
	});

	it('unreviewed items are not readable through the app\'s own query, and a signed-out request cannot read the bank', async () => {
		const token = await idTokenOf((await signedInUser('pl2')).email);
		const res = await fetch(`http://${process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8080'}/v1/projects/demo-fluly/databases/(default)/documents/placementItemBanks/es/items/draft1`, { headers: { Authorization: `Bearer ${token}` } });
		expect(res.status).toBe(403); // the rule only lets a signed-in user read approvedHuman documents
		const anon = await fetch(`http://${process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8080'}/v1/projects/demo-fluly/databases/(default)/documents/placementItemBanks/es/items/d0`);
		expect(anon.status).toBe(403);
	});

	it('another user\'s placement profile cannot be written', async () => {
		const b = await backend();
		const a = await signedInUser('pa');
		await signedInUser('pb');
		await b.savePlacementPrior(a.uid, 'es', learnerPriorDoc('es', 'a2')); // never rejects, like Flutter
		expect(await adminGet(`users/${a.uid}/placementProfiles/es`)).toBeNull();
	});
});

describe('playlist and library reads', () => {
	it('getPlaylist and listPlaylists read the owner\'s playlists; a missing one is null', async () => {
		const b = await backend();
		const { uid } = await signedInUser('pl');
		await adminSet(`users/${uid}/playlists/p1`, { name: 'Morning', language: 'es', lessonIds: ['b', 'a', 'a', ' '], updatedAt: new Date('2026-02-02T00:00:00Z'), kind: 'custom' });
		await adminSet(`users/${uid}/playlists/p2`, { name: 'Downloads', language: 'es', lessonIds: [], updatedAt: new Date('2026-03-03T00:00:00Z'), kind: 'downloads' });
		await adminSet(`users/${uid}/playlists/p3`, { name: 'French', language: 'fr', lessonIds: [], updatedAt: new Date('2026-01-01T00:00:00Z') });
		expect(await b.getPlaylist(uid, 'p1')).toEqual({ id: 'p1', name: 'Morning', kind: 'custom', lessonIds: ['b', 'a'], language: 'es' });
		expect(await b.getPlaylist(uid, 'nope')).toBeNull();
		expect((await b.listPlaylists(uid, 'es')).map((p) => p.id)).toEqual(['p2', 'p1']); // newest update first
	});
	it('NEGATIVE: somebody else\'s playlists are not readable (the app shows "not found"), but own lessons are public to read', async () => {
		const owner = await signedInUser('plown');
		await adminSet(`users/${owner.uid}/playlists/secret`, { name: 'Private', language: 'es', lessonIds: ['a'] });
		await adminSet(`users/${owner.uid}/lessons/a`, { title: 'A', language: 'es', content: 'Hola.' });
		const b = await backend();
		await signedInUser('plother');
		expect(await b.getPlaylist(owner.uid, 'secret')).toBeNull(); // permission denied is swallowed into "not found"
		expect(await b.getOwnLesson(owner.uid, 'a')).toMatchObject({ title: 'A' }); // the rules make users/{uid}/lessons public to read
	});
	it('own lessons and public lessons paginate with the real cursor', async () => {
		const b = await backend();
		const { uid } = await signedInUser('own');
		await adminSet(`users/${uid}/lessons/mine`, { title: 'Mine', language: 'es', content: 'Hola.' });
		expect(await b.getOwnLesson(uid, 'mine')).toMatchObject({ title: 'Mine' });
		expect(await b.getOwnLesson(uid, 'absent')).toBeNull();
		for (let i = 0; i < 52; i++) await adminSet(`lessons/pub${String(i).padStart(2, '0')}`, { title: `P${i}`, language: 'zz', isPublic: true, createdAt: new Date(Date.UTC(2026, 0, 1, 0, i)), userId: 'x' });
		const first = await b.queryLessons('zz', null);
		expect(first.items).toHaveLength(50);
		expect(first.items[0].id).toBe('pub51'); // newest first
		const second = await b.queryLessons('zz', first.next);
		expect(second.items.map((i) => i.id)).toEqual(['pub01', 'pub00']);
		expect(second.next).toBeNull();
	});
});

describe('onboarding update and profile edit', () => {
	it('updateProfile writes the onboarding fields and the edit-profile fields; the doc keeps the rest', async () => {
		const b = await backend();
		const { uid } = await signedInUser('edit', 'Original Name');
		await b.updateProfile(uid, { currentLanguage: 'es', targetLanguages: ['es', 'fr'], languageLevels: { es: 'a2' }, nativeLanguage: 'en' });
		expect(await adminGet(`users/${uid}`)).toMatchObject({ currentLanguage: 'es', targetLanguages: ['es', 'fr'], languageLevels: { es: 'a2' }, nativeLanguage: 'en', displayName: 'Original Name' });
		await b.updateProfile(uid, buildProfileUpdate({ displayName: 'New Name', bio: 'Hi there', city: 'Lyon', country: 'France', countryCode: 'FR', topics: ['travel'], learningGoal: 'speak' }));
		const doc = await adminGet(`users/${uid}`);
		expect(doc).not.toHaveProperty('city'); // private now
		expect(await adminGet(`users/${uid}/private/profile`)).toMatchObject({ city: 'Lyon' });
		expect(doc).toMatchObject({ displayName: 'New Name', bio: 'Hi there', countryCode: 'FR', topics: ['travel'], learningGoal: 'speak' });
		expect((doc?.searchKeywords as string[]).includes('new')).toBe(true);
		const profile = await b.getProfile(uid);
		expect(profile).toMatchObject({ displayName: 'New Name', currentLanguage: 'es', learningGoal: 'speak' });
		expect(await b.getUserDoc(uid)).toMatchObject({ displayName: 'New Name' }); // any signed-in user, and the rules allow a public read
		await b.setAuthDisplayName('New Name');
	});

	it('NEGATIVE: every Premium field is rejected by the rules, alone or mixed with a legal change', async () => {
		const b = await backend();
		const { uid, email } = await signedInUser('prem');
		for (const field of ['isPremium', 'premiumType', 'premiumStatus', 'premiumProductId', 'premiumCheckedAt', 'premiumAdminGrant', 'subscriptionExpiry', 'subscriptionId', 'purchaseToken', 'lastPurchaseDate']) {
			expect(await denied(b.updateProfile(uid, { [field]: field === 'isPremium' || field === 'premiumAdminGrant' ? true : 'x' })), field).toBe('permission-denied');
			expect(await denied(b.updateProfile(uid, { bio: 'ok', [field]: 'x' })), `${field} mixed`).toBe('permission-denied');
		}
		expect(await adminGet(`users/${uid}`)).toMatchObject({ isPremium: false });
		expect(await adminGet(`users/${uid}`)).not.toHaveProperty('premiumType');
		// and a client cannot delete its own document
		const token = await idTokenOf(email);
		const del = await fetch(`http://${process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8080'}/v1/projects/demo-fluly/databases/(default)/documents/users/${uid}`, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } });
		expect(del.status).toBe(403);
		void restWrite;
	});
});
