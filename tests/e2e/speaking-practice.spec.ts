import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';
import { test, ready, seedFake } from './helpers';

test.use({ locale: 'en-US' });
const profile = { isPremium: false, nativeLanguage: 'es', currentLanguage: 'en', targetLanguages: ['en'], languageLevels: { en: 'A1' }, displayName: 'Ana', email: 'a@b.c', doc: { correctionStyle: 'strict' } };
const signedIn = { sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile } } };
const fake = (page: Page) => page.evaluate(() => (window as any).__flulyFake);

// A stand-in for the browser's recognizer: the test says what was heard.
async function stubRecognition(page: Page) {
	await page.addInitScript(() => {
		const w = window as any;
		w.__recs = [] as any[];
		w.SpeechRecognition = class {
			lang = '';
			start() {
				w.__recs.push(this);
			}
			stop() {
				(this as any).onend?.();
			}
		};
		w.__say = (text: string, isFinal = true) => {
			const rec = w.__recs[w.__recs.length - 1];
			const result = Object.assign([{ transcript: text }], { isFinal });
			rec.onresult({ resultIndex: 0, results: [result] });
		};
	});
}
const say = (page: Page, text: string, isFinal = true) => page.evaluate(([t, f]) => (window as any).__say(t, f), [text, isFinal] as const);

async function mockCoach(page: Page, answer: (body: any) => { status?: number; json: unknown }) {
	const calls: any[] = [];
	await page.route('**/functions/v1/web-tools', async (route) => {
		const body = route.request().postDataJSON();
		calls.push(body);
		const a = answer(body);
		await route.fulfill({ status: a.status ?? 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(a.json) });
	});
	return calls;
}
const COACH = { configured: true, summary: 'Clear and well organized.', correctedVersion: 'The scientists found something in Madrid.', corrections: ['Use "found" instead of "did find".'], vocabularyUsed: ['scientists'], score: 0.8 };

async function open(page: Page, id = 'fs_speak', query = '') {
	await page.goto(`/lesson/${id}${query}`);
	await ready(page);
}
async function record(page: Page, text: string) {
	await page.getByTestId('sp-record').click();
	await expect(page.getByTestId('sp-record')).toContainText('Stop and review');
	await say(page, text);
	await expect(page.getByTestId('sp-transcript')).toContainText(text);
	await page.getByTestId('sp-record').click();
}
const settle = (page: Page) => page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity));

test.describe('lesson speaking practice', () => {
	test('entry points: AI practice on the reader, Speak about this lesson once the lesson is complete', async ({ page }) => {
		await stubRecognition(page);
		await seedFake(page, signedIn);
		await open(page);
		await expect(page.getByTestId('speaking-open')).toHaveText('AI practice');
		await expect(page.getByTestId('finish-speak')).toHaveCount(0);
		await page.getByTestId('finish-btn').click();
		await expect(page.getByTestId('finish')).toHaveAttribute('data-complete', 'true');
		await page.getByTestId('finish-speak').click();
		await expect(page.getByTestId('speaking-practice')).toBeVisible();
		await expect(page.getByTestId('sp-count')).toHaveText('1/5');
	});

	test('?speak=single opens one exercise on arrival (the Today plan step) and the address is cleaned', async ({ page }) => {
		await stubRecognition(page);
		await seedFake(page, signedIn);
		await page.goto('/lesson/fs_speak?speak=single');
		await expect(page.getByTestId('speaking-practice')).toBeVisible({ timeout: 20_000 });
		await expect(page.getByTestId('sp-count')).toHaveText('1/1');
		expect(page.url()).not.toContain('speak=');
	});

	test('server feedback: the request has fields only, the answer is shown, and the attempt, counter, mastery and streak are written', async ({ page }) => {
		await stubRecognition(page);
		await seedFake(page, signedIn);
		const calls = await mockCoach(page, () => ({ json: COACH }));
		await open(page);
		await page.getByTestId('speaking-open').click();
		const dialog = page.getByTestId('speaking-practice');
		await expect(dialog.getByRole('heading', { name: 'Speak from this lesson' })).toBeVisible();
		await expect(page.getByTestId('sp-type')).toHaveText('Retell');
		await expect(page.getByTestId('sp-title')).toHaveText('Retell what happened');
		await expect(page.getByTestId('sp-style')).toHaveText('Corrections: Strict');
		await expect(page.getByTestId('sp-words')).toBeVisible();

		await record(page, 'The scientists did find something in Madrid');
		await expect(page.getByTestId('sp-feedback')).toBeVisible();
		await expect(page.getByTestId('sp-score')).toHaveText('AI transcript estimate: 80%');
		await expect(page.getByTestId('sp-summary')).toHaveText('Clear and well organized.');
		await expect(page.getByTestId('sp-corrections')).toContainText('Use "found"');
		await expect(page.getByTestId('sp-corrected')).toHaveText('The scientists found something in Madrid.');
		await expect(page.getByTestId('sp-status')).toHaveAttribute('aria-live', 'polite');

		expect(calls).toHaveLength(1);
		expect(Object.keys(calls[0]).sort()).toEqual(['action', 'excerpt', 'language', 'sourceTitle', 'style', 'taskType', 'transcript', 'vocabulary']);
		expect(calls[0]).toMatchObject({ action: 'speaking-feedback', taskType: 'retell', style: 'strict', language: 'en', sourceTitle: 'Speak Lesson', transcript: 'The scientists did find something in Madrid' });
		expect(calls[0].excerpt).toContain('The scientists announced a remarkable discovery');

		await settle(page);
		expect(await new AxeBuilder({ page }).analyze().then((r) => r.violations)).toEqual([]);

		await expect.poll(async () => (await fake(page)).speakingAttempts.length).toBe(1);
		const f = await fake(page);
		expect(f.speakingAttempts[0].uid).toBe('u1');
		expect(f.speakingAttempts[0].data).toMatchObject({
			sourceLessonId: 'fs_speak', sourceTitle: 'Speak Lesson', language: 'en', taskId: 'fs_speak_retell', taskType: 'retell', transcript: 'The scientists did find something in Madrid',
			vocabularyUsed: ['scientists'], correctionStyle: 'strict', feedbackSummary: 'Clear and well organized.', correctedVersion: 'The scientists found something in Madrid.',
			corrections: ['Use "found" instead of "did find".'], score: 0.8, feedbackGeneratedByAi: true, attemptNumber: 1, createdAt: { $serverTimestamp: true }
		});
		expect(f.speakingAttempts[0].data.targetVocabulary.length).toBeGreaterThan(0);
		expect(f.speakingCounterWrites).toHaveLength(1);
		expect(f.speakingCounterWrites[0]).toMatchObject({ uid: 'u1', todaySpeakingPracticesCompleted: 1 });
		await expect.poll(async () => (await fake(page)).masteryEvidence.length).toBe(1);
		expect((await fake(page)).masteryEvidence[0].data).toMatchObject({
			userId: 'u1', language: 'en', ability: 'spokenProduction', score: 0.8, reliability: 0.55, source: 'content_speaking_retell', sourceId: 'fs_speak'
		});
		expect((await fake(page)).masteryEvidence[0].data.metadata).toMatchObject({ feedbackMetric: 'ai_transcript_evaluation', phoneticAssessment: false });
	});

	test('all five tasks: repeat and shadow are scored on the transcript without the coach; Finish records the streak; Done closes', async ({ page }) => {
		await stubRecognition(page);
		await seedFake(page, signedIn);
		const calls = await mockCoach(page, () => ({ json: COACH }));
		await open(page);
		await page.getByTestId('speaking-open').click();
		const order: string[] = [];
		for (let i = 0; i < 5; i++) {
			order.push((await page.getByTestId('sp-type').textContent()) ?? '');
			const model = await page.getByTestId('sp-model').count() ? ((await page.getByTestId('sp-model').textContent()) ?? '') : 'We talked about the discovery in Madrid and the research team.';
			await record(page, model);
			await expect(page.getByTestId('sp-feedback')).toBeVisible();
			if (i >= 3) {
				await expect(page.getByTestId('sp-score')).toHaveText('Transcript match: 100%');
				await expect(page.getByTestId('sp-corrections')).toHaveCount(0);
			}
			await expect(page.getByTestId('sp-next')).toHaveText(i === 4 ? 'Finish practice' : 'Next activity');
			await page.getByTestId('sp-next').click();
		}
		expect(order).toEqual(['Retell', 'Opinion', 'Role-play', 'Repeat', 'Shadow']);
		expect(calls.map((c) => c.taskType)).toEqual(['retell', 'opinion', 'rolePlay']); // repeat and shadow never reach the server
		await expect(page.getByTestId('sp-complete')).toContainText('You turned “Speak Lesson” into active speaking practice.');
		await expect.poll(async () => (await fake(page)).speakingAttempts.length).toBe(5);
		const f = await fake(page);
		expect(f.speakingAttempts.map((a: any) => a.data.attemptNumber)).toEqual([1, 2, 3, 4, 5]);
		expect(f.speakingCounterWrites.map((c: any) => c.todaySpeakingPracticesCompleted)).toEqual([1, 2, 3, 4, 5]);
		await expect.poll(async () => (await fake(page)).masteryEvidence.length).toBe(5);
		const ev = (await fake(page)).masteryEvidence.map((e: any) => [e.data.source, e.data.reliability]);
		expect(ev).toEqual([['content_speaking_retell', 0.55], ['content_speaking_opinion', 0.55], ['content_speaking_rolePlay', 0.55], ['content_speaking_repeat', 0.2], ['content_speaking_shadow', 0.2]]);
		await expect.poll(async () => (await fake(page)).streak.u1?.state?.current).toBe(1);
		await page.getByTestId('sp-done').click();
		await expect(page.getByTestId('speaking-practice')).toHaveCount(0);
		await expect(page.getByTestId('speaking-open')).toBeFocused(); // the dialog gives focus back
	});

	test('not configured, a failure or a limit: local feedback, as Flutter falls back', async ({ page }) => {
		await stubRecognition(page);
		await seedFake(page, signedIn);
		let n = 0;
		const calls = await mockCoach(page, () => (++n === 1 ? { json: { configured: false } } : n === 2 ? { status: 503, json: { error: 'down' } } : { status: 429, json: { error: 'Daily speaking feedback limit reached.' } }));
		await open(page);
		await page.getByTestId('speaking-open').click();
		for (let i = 0; i < 3; i++) {
			await record(page, 'I think the scientists made a remarkable discovery');
			await expect(page.getByTestId('sp-score')).toContainText('Transcript estimate:');
			await expect(page.getByTestId('sp-score')).not.toContainText('AI');
			await expect(page.getByTestId('sp-corrected')).toHaveText('I think the scientists made a remarkable discovery');
			await page.getByTestId('sp-next').click();
		}
		expect(calls).toHaveLength(3);
		await expect.poll(async () => (await fake(page)).speakingAttempts.length).toBe(3);
		expect((await fake(page)).speakingAttempts.every((a: any) => a.data.feedbackGeneratedByAi === false)).toBe(true);
		expect((await fake(page)).masteryEvidence[0].data.metadata.feedbackMetric).toBe('local_transcript_heuristic');
	});

	test('guests practise with the local feedback and nothing is written', async ({ page }) => {
		await stubRecognition(page);
		await seedFake(page, { sessionUid: null, users: {} });
		await mockCoach(page, () => ({ json: COACH }));
		await open(page);
		await page.getByTestId('speaking-open').click();
		await record(page, 'The scientists found a discovery');
		await expect(page.getByTestId('sp-score')).toContainText('Transcript estimate:');
		await page.waitForTimeout(300);
		const f = await fake(page);
		expect(f.speakingAttempts).toHaveLength(0);
		expect(f.speakingCounterWrites).toHaveLength(0);
		expect(f.masteryEvidence).toHaveLength(0);
	});

	test('nothing heard: a message, no feedback and nothing written', async ({ page }) => {
		await stubRecognition(page);
		await seedFake(page, signedIn);
		await open(page);
		await page.getByTestId('speaking-open').click();
		await page.getByTestId('sp-record').click();
		await page.getByTestId('sp-record').click();
		await expect(page.getByTestId('sp-silent')).toHaveText('No speech was recognized. Try once more in a quieter place.');
		await expect(page.getByTestId('sp-feedback')).toHaveCount(0);
		expect((await fake(page)).speakingAttempts).toHaveLength(0);
	});

	test('a browser without speech recognition shows a clear message and no record button; Escape closes and returns focus', async ({ page }) => {
		await page.addInitScript(() => {
			(window as any).SpeechRecognition = undefined;
			(window as any).webkitSpeechRecognition = undefined;
		});
		await seedFake(page, signedIn);
		await open(page);
		await page.getByTestId('speaking-open').focus();
		await page.keyboard.press('Enter');
		await expect(page.getByTestId('sp-unsupported')).toHaveText('Speech recognition is not available in this browser. Try Chrome, Edge or Safari.');
		await expect(page.getByTestId('sp-record')).toHaveCount(0);
		await settle(page);
		expect(await new AxeBuilder({ page }).analyze().then((r) => r.violations)).toEqual([]);
		await page.keyboard.press('Escape');
		await expect(page.getByTestId('speaking-practice')).toHaveCount(0);
		await expect(page.getByTestId('speaking-open')).toBeFocused();
	});

	test('a blocked microphone is explained', async ({ page }) => {
		await page.addInitScript(() => {
			(window as any).SpeechRecognition = class {
				start() {
					setTimeout(() => (this as any).onerror?.({ error: 'not-allowed' }), 0);
				}
				stop() {}
			};
		});
		await seedFake(page, signedIn);
		await open(page);
		await page.getByTestId('speaking-open').click();
		await page.getByTestId('sp-record').click();
		await expect(page.getByTestId('sp-denied')).toContainText('Microphone access was blocked.');
		await expect(page.getByTestId('sp-record')).toContainText('Start speaking');
	});

	test('a podcast with direct audio: the repeat line plays its own clip from the episode', async ({ page }) => {
		await stubRecognition(page);
		await seedFake(page, signedIn);
		await mockCoach(page, () => ({ json: COACH }));
		await open(page, 'fs_pod_vocab');
		await page.getByTestId('speaking-open').click();
		await expect(page.getByRole('heading', { name: 'Speak from this episode' })).toBeVisible();
		for (let i = 0; i < 3; i++) {
			await record(page, 'something spoken about the discovery');
			await page.getByTestId('sp-next').click();
		}
		await expect(page.getByTestId('sp-type')).toHaveText('Repeat');
		await expect(page.getByTestId('sp-model')).toContainText('Today the scientists announced');
		const played = page.evaluate(() => new Promise<string>((resolve) => {
			const orig = HTMLMediaElement.prototype.play;
			HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
				resolve(this.currentSrc || this.src);
				return orig.call(this);
			};
		}));
		await page.getByTestId('sp-hear').click();
		expect(await played).toContain('/media/test.wav');
	});
});

// ---- the Today plan: the speaking step opens the lesson's practice and counts as done afterwards ----
const NOW = new Date('2026-12-02T10:00:00Z');
const sec = (d: Date) => ({ seconds: Math.floor(d.getTime() / 1000), nanoseconds: 0 });
const card = { id: 'fs_speak', title: 'Speak Lesson', language: 'en', type: 'text', owner: 'system_storybooks', imageUrl: null, difficulty: 'A1', genre: 'general', seriesId: null, seriesTitle: null, seriesIndex: null, tags: [], durationSeconds: 120, createdAt: '2026-01-01T00:00:00Z', createdAtKind: 'string', mediaKind: 'none', sample: 'hello' };

test.describe('today plan speaking step', () => {
	test('Practice speaking opens one exercise on the lesson; finishing it completes the step', async ({ page }) => {
		await stubRecognition(page);
		await page.clock.setFixedTime(NOW);
		await seedFake(page, { sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile: { ...profile, doc: { lastLessonDate: sec(new Date(NOW.getTime() - 3_600_000)), todayLessonsCompleted: 1 } } } } });
		await page.route('**/catalog/cards/en/manifest.json', (r) => r.fulfill({ json: { language: 'en', total: 1, pageSize: 50, sections: { stories: { count: 1, pages: 1 } } } }));
		await page.route('**/catalog/cards/en/pool.json', (r) => r.fulfill({ json: [card] }));
		await page.route('**/catalog/cards/en/all.json', (r) => r.fulfill({ json: [card] }));
		await page.route('**/catalog/cards/en/stories/head.json', (r) => r.fulfill({ json: [card] }));
		await mockCoach(page, () => ({ json: COACH }));
		await page.goto('/home');
		const plan = page.getByTestId('today-plan');
		await expect(plan).toHaveAttribute('data-step', 'speaking');
		await expect(plan.getByTestId('plan-step-speaking')).toHaveAttribute('data-done', 'false');
		await page.evaluate(() => ((window as any).__marker = 1));
		await plan.getByTestId('plan-cta').click();
		await expect(page.getByTestId('speaking-practice')).toBeVisible({ timeout: 20_000 });
		await expect(page.getByTestId('sp-count')).toHaveText('1/1');
		await expect(page.getByTestId('sp-next')).toHaveCount(0);
		await record(page, 'The scientists found a discovery in Madrid');
		await expect(page.getByTestId('sp-next')).toHaveText('Finish practice');
		await expect.poll(async () => (await fake(page)).speakingCounterWrites.length).toBe(1);
		await page.getByTestId('sp-next').click();
		await page.getByTestId('sp-done').click();
		// back to the Today card in the same page session: the step is done and the plan moves on
		expect(await page.evaluate(() => (window as any).__marker)).toBe(1);
		await page.getByRole('link', { name: /back|home/i }).first().click();
		await expect(plan.getByTestId('plan-step-speaking')).toHaveAttribute('data-done', 'true');
		await expect(plan).not.toHaveAttribute('data-step', 'speaking');
	});
});
