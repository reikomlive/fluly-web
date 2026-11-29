import { describe, expect, it } from 'vitest';
import {
	GUEST_LESSON_LIMIT, checkGuestLessonAccess, clearMigrated, consumeGuestTap, guestId, loadResume, readJournal,
	recordListening, recordWordSaved, recordWordTapped, resumeKey, saveResume, migratableWords
} from '../../src/lib/domain/guest';
import { FlutterPrefs, MemoryPrefs } from '../../src/lib/storage/prefs';

class FakeStorage {
	m = new Map<string, string>();
	getItem(k: string) { return this.m.get(k) ?? null; }
	setItem(k: string, v: string) { this.m.set(k, v); }
	removeItem(k: string) { this.m.delete(k); }
}

describe('FlutterPrefs adapter (assumption A2: "flutter." prefix, JSON-encoded values)', () => {
	it('stores strings JSON-quoted, ints as numbers, lists as JSON arrays', () => {
		const s = new FakeStorage();
		const p = new FlutterPrefs(s);
		p.setString('a', 'x');
		p.setInt('n', 5);
		p.setStringList('l', ['1', '2']);
		expect(s.m.get('flutter.a')).toBe('"x"');
		expect(s.m.get('flutter.n')).toBe('5');
		expect(s.m.get('flutter.l')).toBe('["1","2"]');
		expect(p.getString('a')).toBe('x');
		expect(p.getInt('n')).toBe(5);
		expect(p.getStringList('l')).toEqual(['1', '2']);
		expect(p.getString('n')).toBeNull(); // type mismatch behaves like shared_preferences
	});
	it('reads values written by Flutter', () => {
		const s = new FakeStorage();
		s.setItem('flutter.guest_viewed_ids', '["a","b"]');
		s.setItem('flutter.guest_tap_date', '"2026-01-01"');
		const p = new FlutterPrefs(s);
		expect(p.getStringList('guest_viewed_ids')).toEqual(['a', 'b']);
		expect(p.getString('guest_tap_date')).toBe('2026-01-01');
	});
	it('survives corrupt values', () => {
		const s = new FakeStorage();
		s.setItem('flutter.k', '{oops');
		expect(new FlutterPrefs(s).getString('k')).toBeNull();
	});
});

describe('guest gates', () => {
	it('allows 50 distinct lessons, then blocks new ones but not known ones', () => {
		const p = new MemoryPrefs();
		for (let i = 0; i < GUEST_LESSON_LIMIT; i++) expect(checkGuestLessonAccess(p, `l${i}`)).toBe('allowed');
		expect(checkGuestLessonAccess(p, 'new')).toBe('blocked');
		expect(checkGuestLessonAccess(p, 'l3')).toBe('allowed');
		expect(p.getStringList('guest_viewed_ids')).toHaveLength(50);
	});
	it('tap counter: 50 per local day', () => {
		const p = new MemoryPrefs();
		const day = new Date(2026, 4, 3, 12);
		for (let i = 0; i < 50; i++) expect(consumeGuestTap(p, day)).toBe(true);
		expect(consumeGuestTap(p, day)).toBe(false);
		expect(p.getString('guest_tap_date')).toBe('2026-05-03');
		expect(p.getInt('guest_tap_count')).toBe(50);
		expect(consumeGuestTap(p, new Date(2026, 4, 4, 0, 5))).toBe(true);
		expect(p.getInt('guest_tap_count')).toBe(1);
	});
});

describe('guest journal (GuestProgressStore)', () => {
	const t0 = new Date('2026-02-01T10:00:00.000Z');
	it('saves a word with the exact Flutter shape', () => {
		const p = new MemoryPrefs();
		recordWordTapped(p, { cleanId: 'bonjour', word: 'Bonjour', languageCode: 'FR_fr', lessonId: 'l1', sentenceIndex: 2 }, t0);
		recordWordSaved(p, { cleanId: 'bonjour', word: 'Bonjour', translation: '  Hello  there ', baseForm: 'bonjour', languageCode: 'FR_fr', lessonId: 'l1', status: 3, timestamp: 1.5 }, t0);
		const j = readJournal(p);
		expect(j.words['fr-fr:bonjour']).toEqual({
			id: 'bonjour', word: 'Bonjour', baseForm: 'bonjour', translation: 'Hello there', language: 'fr-fr', lessonId: 'l1',
			lastSentenceIndex: 2, firstTappedAt: t0.toISOString(), lastTappedAt: t0.toISOString(), tapCount: 1, status: 3,
			timestamp: 1.5, savedAt: t0.toISOString(), lastReviewed: t0.toISOString(), createdAt: t0.toISOString()
		});
		expect(j.lastLanguage).toBe('fr-fr');
		expect(j.events.map((e) => e.type)).toEqual(['word_tapped', 'word_saved']);
		expect(p.getString('guest_progress_language')).toBe('fr-fr');
	});
	it('ignores unusable translations and blank ids', () => {
		const p = new MemoryPrefs();
		recordWordSaved(p, { cleanId: 'a', translation: 'Loading...', languageCode: 'en' }, t0);
		recordWordSaved(p, { cleanId: '  ', translation: 'ok', languageCode: 'en' }, t0);
		expect(Object.keys(readJournal(p).words)).toHaveLength(0);
	});
	it('caps events at 1000', () => {
		const p = new MemoryPrefs();
		for (let i = 0; i < 1005; i++) recordWordTapped(p, { cleanId: 'w', word: 'w', languageCode: 'en', lessonId: 'l' }, t0);
		expect(readJournal(p).events).toHaveLength(1000);
	});
	it('upgrades legacy keys when no journal exists', () => {
		const p = new MemoryPrefs();
		p.setStringList('guest_viewed_ids', ['a', 'b']);
		p.setStringList('completed_lesson_ids', ['guest_a']);
		p.setStringList('guest_progress_saved_word_ids', ['hola']);
		p.setInt('guest_progress_xp', 20);
		p.setString('guest_progress_language', 'es');
		const j = readJournal(p, t0.toISOString());
		expect(Object.keys(j.lessons)).toEqual(['a', 'b']);
		expect(j.lessons.a).toMatchObject({ completed: true, progress: 1 });
		expect(j.words['es:hola']).toMatchObject({ status: 1, translation: '' });
		expect(j.xp).toBe(20);
		expect(migratableWords(j)).toHaveLength(0); // empty translations are skipped
	});
	it('listening seconds accumulate', () => {
		const p = new MemoryPrefs();
		recordListening(p, { seconds: 40, languageCode: 'en' }, t0);
		recordListening(p, { seconds: 35, languageCode: 'en' }, t0);
		expect(readJournal(p).listeningSeconds).toBe(75);
	});
	it('clearMigrated removes every guest key and guest id is stable until then', () => {
		const p = new MemoryPrefs();
		recordWordTapped(p, { cleanId: 'w', word: 'w', languageCode: 'en', lessonId: 'l' }, t0);
		const id = guestId(p, () => 'uuid-1');
		expect(guestId(p, () => 'uuid-2')).toBe(id);
		clearMigrated(p);
		expect(p.map.size).toBe(0);
		expect(guestId(p, () => 'uuid-3')).toBe('uuid-3');
	});
});

describe('resume key (TodayPlanStore)', () => {
	it('round trips [lessonId, page, positionMs] and obeys the save rules', () => {
		const p = new MemoryPrefs();
		const key = resumeKey('guest', 'en');
		expect(key).toBe('lesson_resume_v1:guest:en');
		saveResume(p, key, { lessonId: 'a', page: 0, positionMs: 500, completed: false });
		expect(loadResume(p, key)).toBeNull(); // too early to be worth saving
		saveResume(p, key, { lessonId: 'a', page: 0, positionMs: 4200, completed: false });
		expect(p.getStringList(key)).toEqual(['a', '0', '4200']);
		expect(loadResume(p, key)).toEqual({ lessonId: 'a', page: 0, positionMs: 4200 });
		saveResume(p, key, { lessonId: 'other', page: 0, positionMs: 0, completed: true });
		expect(loadResume(p, key)).not.toBeNull(); // completing a different lesson keeps it
		saveResume(p, key, { lessonId: 'a', page: 0, positionMs: 0, completed: true });
		expect(loadResume(p, key)).toBeNull();
	});
});
