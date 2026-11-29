import { describe, expect, it } from 'vitest';
import { MemoryPrefs } from '../../src/lib/storage/prefs';
import { activityDateId, allWordsExplored, completionXp, nextLessonCounters, sessionXpTotal, unknownWords, vocabProgress } from '../../src/lib/domain/lesson-completion';
import { readJournal, recordLessonCompleted, recordLessonOpened, recordXp } from '../../src/lib/domain/guest';

describe('completion XP and counters', () => {
	it('completionXp is (1 + words learned) clamped to 50..200', () => {
		expect([0, 1, 48, 49, 60, 199, 500].map(completionXp)).toEqual([50, 50, 50, 50, 61, 200, 200]);
	});
	it('sessionXpTotal: 20 + 2 per tap + 10 per learned word + 15 at full progress + bonus, clamped 20..300', () => {
		expect(sessionXpTotal({ tappedManual: 0, learned: 0, vocabProgress: 0, bonusXp: 0 })).toBe(20);
		expect(sessionXpTotal({ tappedManual: 3, learned: 2, vocabProgress: 1, bonusXp: 4 })).toBe(20 + 6 + 20 + 15 + 4);
		expect(sessionXpTotal({ tappedManual: 100, learned: 100, vocabProgress: 1, bonusXp: 0 })).toBe(300);
	});
	it('nextLessonCounters: a new local day restarts today\'s count, the same day adds one', () => {
		const now = new Date(2026, 2, 10, 15, 0);
		expect(nextLessonCounters({ lessonsCompleted: 5, todayLessonsCompleted: 3, lastLessonDate: new Date(2026, 2, 9, 23, 59) }, now)).toMatchObject({ lessonsCompleted: 6, todayLessonsCompleted: 1 });
		expect(nextLessonCounters({ lessonsCompleted: 5, todayLessonsCompleted: 3, lastLessonDate: new Date(2026, 2, 10, 0, 1) }, now)).toMatchObject({ lessonsCompleted: 6, todayLessonsCompleted: 4 });
		expect(nextLessonCounters({ lessonsCompleted: 0, todayLessonsCompleted: 0, lastLessonDate: null }, now)).toMatchObject({ lessonsCompleted: 1, todayLessonsCompleted: 1 });
	});
	it('activityDateId is the local date', () => {
		expect(activityDateId(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
	});
});

describe('all words explored', () => {
	const status: Record<string, number> = { hello: 2 };
	it('unknown words are the distinct tokens with status 0; nothing unknown never counts as explored', () => {
		const unknown = unknownWords(['Hello world.', 'World again!'], 'en', (id) => status[id] ?? 0);
		expect([...unknown].sort()).toEqual(['again', 'world']);
		expect(allWordsExplored(unknown, new Set(['world']))).toBe(false);
		expect(allWordsExplored(unknown, new Set(['world', 'again']))).toBe(true);
		expect(allWordsExplored(new Set(), new Set())).toBe(false);
		expect(vocabProgress(new Set(), new Set())).toBe(1);
		expect(vocabProgress(unknown, new Set(['world']))).toBe(0.5);
	});
});

describe('guest journal: completion', () => {
	it('recordLessonCompleted and recordXp write the Flutter shapes and keep the legacy xp key', () => {
		const prefs = new MemoryPrefs();
		recordLessonOpened(prefs, { lessonId: 'l1', languageCode: 'en' });
		recordXp(prefs, { xp: 50, languageCode: 'en' });
		recordLessonCompleted(prefs, { lessonId: 'l1', languageCode: 'en' });
		recordXp(prefs, { xp: 0, languageCode: 'en' }); // ignored
		const j = readJournal(prefs);
		expect(j.xp).toBe(50);
		expect(j.lessons.l1).toMatchObject({ progress: 1, completed: true });
		expect(j.events.map((e) => e.type)).toEqual(['lesson_opened', 'xp_earned', 'lesson_completed']);
		expect(prefs.getInt('guest_progress_xp')).toBe(50);
		const first = j.lessons.l1.completedAt;
		recordLessonCompleted(prefs, { lessonId: 'l1', languageCode: 'en' });
		expect(readJournal(prefs).lessons.l1.completedAt).toBe(first); // completedAt ??= now
	});
});
