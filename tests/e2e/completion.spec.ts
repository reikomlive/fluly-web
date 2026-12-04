import { expect, type Page } from '@playwright/test';
import { test } from './helpers';
import { TRANSLATION, CARD_TRANSLATION, USER, lsJson, mockTranslation, ready, seedFake, tapWord } from './helpers';

test.use({ locale: 'en-US' });
test.beforeEach(async ({ page }) => {
	await page.addInitScript(() => localStorage.setItem('fluly_web.native_language', 'es'));
});
const fake = (page: Page) => page.evaluate(() => (window as any).__flulyFake);
const localDate = (page: Page) => page.evaluate(() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; });
const journal = async (page: Page) => JSON.parse((await lsJson(page, 'guest_learning_journal_v2')) as string);

test.describe('lesson completion (reader_screen_web.dart _markLessonAsComplete)', () => {
	test('a guest finishing a lesson writes the completion and 50 XP to the guest journal and the analytics row', async ({ page }) => {
		await page.goto('/lesson/fx_story_en');
		await ready(page);
		await page.getByTestId('finish-btn').click();
		await expect(page.getByTestId('finish')).toHaveAttribute('data-complete', 'true');
		const j = await journal(page);
		expect(j.lessons['fx_story_en']).toMatchObject({ lessonId: 'fx_story_en', language: 'en', progress: 1, completed: true });
		expect(j.lessons['fx_story_en']).toHaveProperty('completedAt');
		expect(j.xp).toBe(50);
		expect(j.events.map((e: { type: string }) => e.type)).toEqual(['lesson_opened', 'xp_earned', 'lesson_completed']);
		expect(j.events.find((e: { type: string }) => e.type === 'xp_earned').value).toBe(50);
		expect(await lsJson(page, 'guest_progress_xp')).toBe(50);
		// a second press changes nothing (_hasMarkedLessonComplete)
		await page.getByTestId('finish-btn').click();
		expect((await journal(page)).xp).toBe(50);
		// the analytics journal got a lessonCompleted row
		await page.evaluate(() => (window as any).__flulyAnalytics.flush());
		await expect.poll(async () => JSON.stringify((await fake(page)).analytics)).toContain('lessonCompleted');
	});

	test('a signed-in completion: counters, XP, streak, activity log and analytics all go through the backend', async ({ page }) => {
		await seedFake(page, { sessionUid: 'u1', users: { u1: { ...USER, profile: { ...USER.profile, doc: { lessonsCompleted: 5, todayLessonsCompleted: 2, lastLessonDate: { seconds: 1_700_000_000, nanoseconds: 0 } } } } } });
		await page.goto('/lesson/fx_story_en');
		await ready(page);
		await expect.poll(() => page.evaluate(() => localStorage.getItem('fluly_web.signed_in'))).toBe('1');
		await page.getByTestId('finish-btn').click();
		const date = await localDate(page);
		// AuthIncrementLessonsCompleted: an old lastLessonDate means a new day, so today's count restarts at 1
		await expect.poll(async () => (await fake(page)).lessonCounterWrites.length).toBe(1);
		expect((await fake(page)).lessonCounterWrites[0]).toMatchObject({ uid: 'u1', lessonsCompleted: 6, todayLessonsCompleted: 1 });
		// _logActivitySession(0, xp)
		expect((await fake(page)).activityLog).toEqual([{ uid: 'u1', dateId: date, minutes: 0, xp: 50, lessonId: 'fx_story_en' }]);
		// StreakTracker.record(lessonRead, completedLesson: true)
		await expect.poll(async () => (await fake(page)).streak.u1?.state?.current).toBe(1);
		const s = (await fake(page)).streak.u1;
		expect(s.days[date]).toMatchObject({ status: 'practiced' });
		expect(JSON.stringify(s.days[date].activityIds)).toContain('_lessonRead');
		await expect(page.getByTestId('finish-streak')).toHaveText('1');
		// AuthUpdateXP is buffered; leaving the page flushes it
		await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
		await expect.poll(async () => (await fake(page)).xp.u1).toBe(50);
		// analytics
		await page.evaluate(() => (window as any).__flulyAnalytics.flush());
		await expect.poll(async () => JSON.stringify((await fake(page)).analytics)).toContain('lessonCompleted');
		// pressing again does not count a second lesson
		await page.getByTestId('finish-btn').click();
		expect((await fake(page)).lessonCounterWrites).toHaveLength(1);
	});

	test('saving the last unknown word completes the lesson without pressing Finish', async ({ page }) => {
		await mockTranslation(page);
		const text = 'Hello world.';
		void text;
		// every word of the lesson except "world" is already known; the page text is read in the browser to build the vocabulary
		await page.goto('/lesson/fx_story_en');
		const words: string[] = await page.evaluate(() =>
			[...new Set([...document.querySelectorAll('#lesson-text p[data-i]')].flatMap((p) => (p.textContent ?? '').toLowerCase().match(/[\p{L}\p{N}]+(?:['’_-][\p{L}\p{N}]+)*/gu) ?? []))]
		);
		expect(words).toContain('world');
		const known = Object.fromEntries(
			words.filter((w) => w !== 'world').map((w) => [w, { word: w, baseForm: w, language: 'en', translation: 'x', status: 2, timesEncountered: 1, reviewCount: 1, stability: 2, difficulty: 5, lastReviewed: '2026-01-01T00:00:00.000Z', createdAt: '2025-12-01T00:00:00.000Z', userId: 'u1' }])
		);
		await seedFake(page, { sessionUid: 'u1', users: { u1: USER }, vocab: { u1: known } });
		await page.goto('/lesson/fx_story_en');
		await ready(page);
		await expect.poll(() => page.evaluate(() => (window as any).__flulyReader?.vocabularySize)).toBe(words.length - 1);
		await expect(page.getByTestId('finish-btn')).toHaveText('Finish Anyway');
		await tapWord(page, 0, 'world');
		await expect(page.getByTestId('translation')).toHaveText(CARD_TRANSLATION);
		await page.getByTestId('save-2').click();
		await expect(page.getByTestId('finish')).toHaveAttribute('data-complete', 'true');
		// Like Flutter, the vocabulary listener then re-snapshots the unknown words (now none), so the button label falls back to "Finish Anyway".
		await expect.poll(async () => (await fake(page)).lessonCounterWrites.length).toBe(1);
		// one word was saved with XP this session, so the completion XP is still the 50 floor
		expect((await fake(page)).activityLog[0].xp).toBe(50);
	});

});
