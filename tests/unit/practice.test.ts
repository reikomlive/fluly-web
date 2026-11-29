import { describe, expect, it } from 'vitest';
import { learningWords, mergePosts, newCorrectionDoc, newPracticePostDoc, parseCorrection, parsePracticePost } from '../../src/lib/domain/practice';

const at = (s: number) => ({ seconds: s, nanoseconds: 0 });
describe('practice domain', () => {
	it('parses posts like PracticePost.fromMap', () => {
		const p = parsePracticePost('a', { userId: 'u', displayName: 'Ana', userPhotoUrl: 'http://x', audioUrl: 'https://x/a.m4a', textContent: 'hola', language: 'es', relatedWords: ['a', 1], createdAt: at(100), correctionCount: 2 });
		expect(p).toMatchObject({ id: 'a', userPhotoUrl: null, audioUrl: 'https://x/a.m4a', relatedWords: ['a', '1'], correctionCount: 2 });
		expect(p.createdAt.getTime()).toBe(100000);
		expect(parsePracticePost('b', {})).toMatchObject({ language: 'en', textContent: '', correctionCount: 0, relatedWords: [] });
		expect(parseCorrection('c', { correctedText: 'x', feedback: 'y', createdAt: at(5) })).toMatchObject({ id: 'c', correctedText: 'x', feedback: 'y' });
	});
	it('merges de-duplicated, newest first, first occurrence wins', () => {
		const a = parsePracticePost('1', { createdAt: at(10), textContent: 'first' });
		const b = parsePracticePost('2', { createdAt: at(30) });
		const dup = parsePracticePost('1', { createdAt: at(10), textContent: 'second' });
		const m = mergePosts([a], [b, dup]);
		expect(m.map((p) => p.id)).toEqual(['2', '1']);
		expect(m[1].textContent).toBe('first');
	});
	it('learning words: language and status ranges, lower case', () => {
		const items = [{ word: 'Hola', language: 'ES', status: 0 }, { word: 'b', language: 'es', status: 3 }, { word: 'c', language: 'fr', status: 0 }];
		expect(learningWords(items, 'es', 3)).toEqual(['hola']);
		expect(learningWords(items, 'es', 4)).toEqual(['hola', 'b']);
	});
	it('documents have the Flutter shape', () => {
		expect(newPracticePostDoc({ uid: 'u', displayName: 'A', photoUrl: null, text: ' hi ', language: 'es', relatedWords: ['Hola'] })).toEqual({ userId: 'u', displayName: 'A', userPhotoUrl: null, textContent: 'hi', audioUrl: null, storageProvider: null, language: 'es', relatedWords: ['hola'], createdAt: { $serverTimestamp: true }, correctionCount: 0 });
		expect(newCorrectionDoc({ postId: 'p', uid: 'u', displayName: 'A', photoUrl: null, correctedText: ' c ', feedback: ' f ' })).toMatchObject({ postId: 'p', userId: 'u', correctedText: 'c', feedback: 'f', audioFeedbackUrl: null });
	});
});
