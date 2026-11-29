import { describe, expect, it } from 'vitest';
import { buildVocabularyWrite, parseVocabularyItem, vocabularyToMap } from '../../src/lib/domain/vocabulary';
import { DAILY_LOOKUPS_LIMIT, localDateKey } from '../../src/lib/domain/usage';
import { loadVocabulary, updateVocabulary } from '../../src/lib/features/vocab/vocabulary-service';
import { review } from '../../src/lib/domain/srs';
import { adminGet, adminList, adminSet, backend, denied, signedInUser } from './helpers';

const write = (word: string, status = 2) =>
	buildVocabularyWrite({ word, baseForm: word, language: 'es', translation: 'tr', status, xpGained: 6, isAutoMark: false, learnedAt: new Date('2026-02-01T00:00:00Z'), sourceVideoUrl: null, timestamp: null, sentenceContext: null });

describe('save word, vocabulary listener, review writes', () => {
	it('saveWord merges the Flutter field set into users/{uid}/vocabulary/{id}, increments, and the live listener sees it', async () => {
		const b = await backend();
		const { uid } = await signedInUser('vocab');
		const seen: string[][] = [];
		const stop = b.watchVocabulary(uid, (docs) => seen.push(docs.map((d) => d.id).sort()));
		await b.saveWord(uid, 'hola', write('hola'));
		await b.saveWord(uid, 'hola', write('hola', 3)); // the same word again
		await b.saveWord(uid, 'adios', write('adios'));
		await expect.poll(() => seen.at(-1)).toEqual(['adios', 'hola']);
		stop();
		const d = await adminGet(`users/${uid}/vocabulary/hola`);
		expect(d).toMatchObject({ word: 'hola', language: 'es', status: 3, xpGained: 12, timesEncountered: 2, translation: 'tr' });
		expect(d?.lastReviewed).toBeTruthy();
		expect(d?.learnedAt).toBeTruthy();
	});

	it('a signed-in user cannot write into another user\'s vocabulary', async () => {
		const b = await backend();
		const a = await signedInUser('va');
		const other = await signedInUser('vb'); // now signed in as "other"
		expect(await denied(b.saveWord(a.uid, 'x', write('x')))).toBe('permission-denied');
		expect(await denied(b.getVocabularyPage(a.uid, null))).toBe('permission-denied');
	});

	it('review writes: pages ordered by id, writeVocabulary to the stored doc id, delete', async () => {
		const b = await backend();
		const { uid } = await signedInUser('rev');
		const base = (w: string) => ({ word: w, baseForm: w, language: 'es', translation: 'tr', status: 2, timesEncountered: 2, reviewCount: 2, stability: 2, difficulty: 5, lastReviewed: '2026-01-01T00:00:00.000Z', createdAt: '2025-12-01T00:00:00.000Z', dueAt: '2026-01-01T00:00:00.000Z', userId: uid });
		for (const w of ['c', 'a', 'd', 'b', 'e']) await adminSet(`users/${uid}/vocabulary/${w}`, { ...base(w), lastReviewed: new Date('2026-01-01T00:00:00Z'), createdAt: new Date('2025-12-01T00:00:00Z'), dueAt: new Date('2026-01-01T00:00:00Z') });
		// pagination by document id (the cursor is a real DocumentSnapshot)
		const ids: string[] = [];
		let cursor: unknown = null;
		let pages = 0;
		for (;;) {
			const page = await b.getVocabularyPage(uid, cursor, 2);
			ids.push(...page.items.map((i) => i.id));
			pages++;
			if (page.next === null) break;
			cursor = page.next;
		}
		expect(ids).toEqual(['a', 'b', 'c', 'd', 'e']);
		expect(pages).toBe(3);
		const items = await loadVocabulary(b, uid);
		const item = items.find((i) => i.id === 'a')!;
		const reviewed = review(item, { rating: 3, mode: 'recognition' });
		expect(await updateVocabulary(b, uid, reviewed)).toBe(true);
		const stored = await adminGet(`users/${uid}/vocabulary/a`);
		expect(stored).toMatchObject({ word: 'a', reviewCount: 3 });
		expect(stored?.dueAt).toBeTruthy();
		expect(await adminList(`users/${uid}/vocabulary`)).toEqual(['a', 'b', 'c', 'd', 'e']); // written in place, no duplicate
		await b.deleteVocabulary(uid, 'e');
		expect(await adminGet(`users/${uid}/vocabulary/e`)).toBeNull();
		void parseVocabularyItem; void vocabularyToMap;
	});
});

describe('dictionary limit transaction', () => {
	it('counts lookups per day, resets on a new day, and stops at the limit', async () => {
		const b = await backend();
		const { uid } = await signedInUser('dict');
		const today = localDateKey();
		expect(await b.consumeDictionaryLookup(uid, today)).toBe(true);
		expect(await b.consumeDictionaryLookup(uid, today)).toBe(true);
		expect(await adminGet(`users/${uid}/usage/dictionary_limit`)).toEqual({ date: today, count: 2 });
		await adminSet(`users/${uid}/usage/dictionary_limit`, { date: today, count: DAILY_LOOKUPS_LIMIT });
		expect(await b.consumeDictionaryLookup(uid, today)).toBe(false);
		expect(await b.consumeDictionaryLookup(uid, '2099-01-01')).toBe(true); // a new day starts over
		expect(await adminGet(`users/${uid}/usage/dictionary_limit`)).toEqual({ date: '2099-01-01', count: 1 });
	});
	it('another user\'s counter cannot be changed (the transaction reports false, as in Flutter)', async () => {
		const b = await backend();
		const a = await signedInUser('da');
		await signedInUser('db');
		expect(await b.consumeDictionaryLookup(a.uid, localDateKey())).toBe(false);
		expect(await adminGet(`users/${a.uid}/usage/dictionary_limit`)).toBeNull();
	});
});
