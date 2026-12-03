import { expect, type Page } from '@playwright/test';
import { test } from './helpers';
import { seedFake } from './helpers';

test.use({ locale: 'en-US' });
const profile = { isPremium: false, nativeLanguage: 'en', currentLanguage: 'fr', targetLanguages: ['fr'], languageLevels: { fr: 'A1' }, displayName: 'Ana', email: 'ana@example.com' };
const past = '2026-01-01T00:00:00.000Z';
const future = '2099-01-01T00:00:00.000Z';

const word = (w: string, translation: string, extra: Record<string, unknown> = {}) => ({
	word: w, baseForm: w, language: 'fr', translation, status: 2, timesEncountered: 2, reviewCount: 2, stability: 2, difficulty: 5,
	lastReviewed: '2026-01-01T00:00:00.000Z', createdAt: '2025-12-01T00:00:00.000Z', dueAt: past, userId: 'u1', ...extra
});
const VOCAB = {
	bonjour: word('bonjour', 'hello', { reviewCount: 0, status: 0, createdAt: '2025-12-02T00:00:00.000Z' }),
	merci: word('merci', 'thank you'),
	chat: word('chat', 'cat'),
	chien: word('chien', 'dog'),
	eau: word('eau', 'water'),
	futur: word('futur', 'future', { dueAt: future }),
	pause: word('pause', 'pause', { isSuspended: true, suspensionReason: 'leech_low_value' }),
	espanol: word('hola', 'hello (es)', { language: 'es' }),
	pending: word('pending', 'Loading...')
};
const seed = (extra: Record<string, unknown> = {}) => ({ sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile } }, vocab: { u1: VOCAB }, ...extra });
const fake = (page: Page) => page.evaluate(() => (window as any).__flulyFake);
const translationOf = (w: string) => (VOCAB as Record<string, { translation: string }>)[w]?.translation ?? '';

async function answerCorrectly(page: Page) {
	const w = (await page.getByTestId('review-word').innerText()).trim();
	await page.getByRole('button', { name: new RegExp(`^${translationOf(w).replace(/[()]/g, '\\$&')}$`) }).click();
	return w;
}

async function stubSpeech(page: Page): Promise<void> {
	await page.addInitScript(() => {
		const spoken: string[] = [];
		(window as unknown as { __spoken: string[] }).__spoken = spoken;
		class U {
			text: string;
			lang = '';
			rate = 1;
			onend: (() => void) | null = null;
			onerror: (() => void) | null = null;
			constructor(t: string) {
				this.text = t;
			}
		}
		(window as unknown as { SpeechSynthesisUtterance: unknown }).SpeechSynthesisUtterance = U;
		Object.defineProperty(window, 'speechSynthesis', {
			value: {
				speak(u: U) {
					spoken.push(u.text);
					setTimeout(() => u.onend?.(), 20);
				},
				cancel() {},
				getVoices: () => []
			}
		});
	});
}
const spoken = (page: Page) => page.evaluate(() => (window as unknown as { __spoken: string[] }).__spoken);

test.describe('/vocabulary', () => {
	test('guests are asked to sign in', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: {} });
		await page.addInitScript(() => localStorage.setItem('flutter.guest_language_code', '"fr"'));
		await page.goto('/vocabulary');
		await expect(page.getByTestId('vocab-guest')).toContainText('Build a vocabulary that follows you');
		await page.getByTestId('vocab-signin').click();
		await expect(page.getByRole('dialog')).toBeVisible();
	});

	test('counts follow Flutter\'s eligibility: language, usable translation, not suspended, due', async ({ page }) => {
		await seedFake(page, seed());
		await page.goto('/vocabulary');
		await expect(page.getByTestId('stat-total')).toHaveText('7'); // fr cards with a usable translation (incl. the paused one)
		await expect(page.getByTestId('stat-due')).toHaveText('5'); // bonjour, merci, chat, chien, eau
		await expect(page.getByTestId('stat-mastered')).toHaveText('0');
	});

	test('a review writes the full Flutter document to the stored doc id, with the SRS fields', async ({ page }) => {
		await seedFake(page, seed());
		await page.goto('/vocabulary');
		await expect(page.getByTestId('review-card')).toBeVisible(); // the session starts by itself when cards are due
		const w = await answerCorrectly(page);
		await expect(page.getByTestId('feedback')).toHaveText('Correct!');
		await expect.poll(async () => (await fake(page)).vocabSets.filter((s: any) => s.id === w).length).toBe(1);
		const set = (await fake(page)).vocabSets.find((s: any) => s.id === w);
		const d = set.data;
		expect(Object.keys(d).sort()).toEqual(
			['audioEnd', 'authenticEncounterCount', 'baseForm', 'createdAt', 'difficulty', 'dueAt', 'inflections', 'isSuspended', 'language', 'lapses', 'lastEncounteredAt', 'lastReviewMode', 'lastReviewed', 'learnedAt', 'notes', 'recentSourceLessonIds', 'reviewCount', 'reviewModeCounts', 'sentenceContext', 'sourceAudioUrl', 'sourceLessonId', 'sourceVideoUrl', 'stability', 'status', 'suspensionReason', 'timesEncountered', 'timestamp', 'translation', 'userId', 'word'].sort()
		);
		const was = (VOCAB as any)[w];
		expect(d.reviewCount).toBe(was.reviewCount + 1);
		expect(d.timesEncountered).toBe(was.timesEncountered + 1);
		expect(d.lastReviewMode).toBe('recognition');
		expect(d.reviewModeCounts).toEqual({ recognition: 1 });
		expect(d.lapses).toBe(0);
		expect(typeof d.stability).toBe('number');
		expect(typeof d.difficulty).toBe('number');
		expect(d.stability).toBeGreaterThan(was.stability);
		expect(typeof d.dueAt.$timestamp).toBe('string');
		expect(Date.parse(d.dueAt.$timestamp)).toBeGreaterThan(Date.now());
		expect(Date.parse(d.lastReviewed.$timestamp)).toBeLessThanOrEqual(Date.now());
		expect(d.userId).toBe('u1');
		expect(d.isSuspended).toBe(false);
	});

	test('a document whose id differs from the lowercased word is updated in place: no second document appears', async ({ page }) => {
		// Flutter's updateVocabulary would write to "chat" here and leave "Chat!x" behind as a duplicate.
		await seedFake(page, seed({ vocab: { u1: { 'Chat!x': word('Chat', 'cat'), merci: word('merci', 'thank you'), chien: word('chien', 'dog'), eau: word('eau', 'water') } } }));
		await page.goto('/vocabulary');
		await expect(page.getByTestId('review-card')).toBeVisible(); // the session starts by itself when cards are due
		for (let i = 0; i < 4; i++) {
			const w = (await page.getByTestId('review-word').innerText()).trim();
			const tr: Record<string, string> = { Chat: 'cat', merci: 'thank you', chien: 'dog', eau: 'water' };
			await page.getByRole('button', { name: new RegExp(`^${tr[w]}$`) }).click();
			await expect(page.getByTestId('feedback')).toHaveText('Correct!');
			await page.waitForTimeout(1100);
		}
		const sets = (await fake(page)).vocabSets;
		expect(sets.map((s: any) => s.id).sort()).toEqual(['Chat!x', 'chien', 'eau', 'merci']);
		expect(sets.some((s: any) => s.id === 'chat')).toBe(false); // the lowercased word was never created
		expect(sets.find((s: any) => s.id === 'Chat!x').data.word).toBe('Chat');
	});

	test('a wrong answer is rated Again: lapse counted, due again in 10 minutes', async ({ page }) => {
		await seedFake(page, seed());
		await page.goto('/vocabulary');
		await expect(page.getByTestId('review-card')).toBeVisible(); // the session starts by itself when cards are due
		const w = (await page.getByTestId('review-word').innerText()).trim();
		const right = translationOf(w);
		const wrongBtn = page.locator('[data-testid^="opt-"]').filter({ hasNotText: right }).first();
		await wrongBtn.click();
		await expect(page.getByTestId('feedback')).toContainText('Not quite');
		await expect.poll(async () => (await fake(page)).vocabSets.length).toBeGreaterThan(0);
		const d = (await fake(page)).vocabSets.find((s: any) => s.id === w).data;
		expect(d.lapses).toBe(1);
		expect(d.status).toBe(1);
		expect(Date.parse(d.dueAt.$timestamp) - Date.parse(d.lastReviewed.$timestamp)).toBe(10 * 60_000);
	});

	test('finishing the session credits XP (with the completion bonus) and shows the result', async ({ page }) => {
		await seedFake(page, seed());
		await page.addInitScript(() => localStorage.setItem('flutter.vocabulary_review_daily_limit_v2', '5'));
		await page.goto('/vocabulary');
		await expect(page.getByTestId('daily-limit')).toHaveValue('5');
		await expect(page.getByTestId('review-card')).toBeVisible(); // the session starts by itself when cards are due
		for (let i = 0; i < 5; i++) {
			await answerCorrectly(page);
			await expect(page.getByTestId('feedback')).toHaveText('Correct!');
			await page.waitForTimeout(1100); // the 900 ms pause before the next card
		}
		await expect(page.getByTestId('session-complete')).toBeVisible();
		await expect.poll(async () => (await fake(page)).xp.u1 ?? 0).toBeGreaterThanOrEqual(7); // 5 cards (>= 1 XP each) + 2 for the session
		expect((await fake(page)).vocabSets).toHaveLength(5);
	});

	test('vocabulary loads in pages ordered by document id (1,000 in Flutter; 2 here to exercise the cursor)', async ({ page }) => {
		await seedFake(page, seed({ vocabPageSize: 2 }));
		await page.goto('/vocabulary');
		await expect(page.getByTestId('stat-total')).toHaveText('7');
		const pages = (await fake(page)).vocabPages;
		expect(pages.map((p: any) => p.cursor)).toEqual([null, 2, 4, 6, 8]);
		expect(pages.every((p: any) => p.size === 2)).toBe(true);
	});

	test('duplicate lemmas are suspended on load and persisted in a chunk, like VocabularyDeckOptimizer', async ({ page }) => {
		await seedFake(page, seed({ vocab: { u1: { hablar: word('hablar', 'to speak', { timesEncountered: 5 }), hablo: word('hablo', 'I speak', { baseForm: 'hablar' }) } } }));
		await page.goto('/vocabulary');
		await expect(page.getByTestId('stat-total')).toHaveText('2');
		await expect.poll(async () => (await fake(page)).vocabSets.length).toBe(2);
		const sets = (await fake(page)).vocabSets;
		const dup = sets.find((s: any) => s.id === 'hablo').data;
		expect(dup.isSuspended).toBe(true);
		expect(dup.suspensionReason).toBe('duplicate_lemma:hablar');
		expect(sets.find((s: any) => s.id === 'hablar').data.inflections).toEqual(['hablar', 'hablo']);
	});

	test('the Words tab searches, filters paused cards and deletes after confirmation', async ({ page }) => {
		await seedFake(page, seed());
		await page.goto('/vocabulary');
		await page.getByTestId('tab-words').click();
		await expect(page.getByTestId('words-list').locator('li')).toHaveCount(7);
		await page.getByTestId('words-search').fill('cat');
		await expect(page.getByTestId('words-list').locator('li')).toHaveCount(1);
		await page.getByTestId('words-search').fill('');
		await page.getByTestId('words-filter').selectOption('paused');
		await expect(page.getByTestId('words-list').locator('li')).toHaveCount(1);
		await page.getByTestId('words-filter').selectOption('all');
		await page.getByTestId('words-search').fill('chien');
		await page.getByTestId('word-details').locator('summary').click();
		await page.getByTestId('delete-word').click();
		expect((await fake(page)).vocabDeletes).toEqual([]); // nothing until confirmed
		await page.getByTestId('confirm-delete').click();
		await expect.poll(async () => (await fake(page)).vocabDeletes).toEqual([{ uid: 'u1', id: 'chien' }]);
	});

	test('keys 1 to 4 answer on a wide screen, and the daily limit setting is stored under the Flutter key', async ({ page }) => {
		await seedFake(page, seed());
		await page.setViewportSize({ width: 1280, height: 900 });
		await page.goto('/vocabulary');
		await page.getByTestId('daily-limit').selectOption('20');
		expect(await page.evaluate(() => JSON.parse(localStorage.getItem('flutter.vocabulary_review_daily_limit_v2') ?? 'null'))).toBe(20);
		await expect(page.getByTestId('review-card')).toBeVisible(); // the session starts by itself when cards are due
		await page.keyboard.press('1');
		await expect(page.getByTestId('feedback')).not.toHaveText('');
	});

	test('the card shows "From your lesson" with its sentence; without lesson audio the sentence is spoken', async ({ page }) => {
		await stubSpeech(page);
		await seedFake(page, seed({ vocab: { u1: { chat: word('chat', 'cat', { sentenceContext: 'Le chat dort sur le lit.' }) } } }));
		await page.goto('/vocabulary');
		await expect(page.getByTestId('review-context')).toContainText('FROM YOUR LESSON');
		await expect(page.getByTestId('review-context')).toContainText('Le chat dort sur le lit.');
		await page.getByTestId('review-context-play').click();
		await expect.poll(() => spoken(page)).toContain('Le chat dort sur le lit.');
		await page.getByTestId('review-speak').click();
		await expect.poll(() => spoken(page)).toContain('chat');
	});

	test('with lesson audio and a timestamp, the clip plays from that point', async ({ page }) => {
		await page.addInitScript(() => {
			const plays: Array<{ src: string; at: number }> = [];
			(window as any).__plays = plays;
			HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
				plays.push({ src: this.src, at: this.currentTime });
				return Promise.resolve();
			};
		});
		await page.route('https://media.example/**', (r) => r.fulfill({ status: 200, contentType: 'audio/mpeg', body: '' }));
		await seedFake(page, seed({ vocab: { u1: { chat: word('chat', 'cat', { sentenceContext: 'Le chat dort.', sourceAudioUrl: 'https://media.example/l.mp3', timestamp: 12.5, audioEnd: 15 }) } } }));
		await page.goto('/vocabulary');
		await page.getByTestId('review-context-play').click();
		await expect.poll(() => page.evaluate(() => (window as any).__plays)).toEqual([{ src: 'https://media.example/l.mp3', at: 12.5 }]);
	});

	test('each answer records mastery evidence like MasteryService.record', async ({ page }) => {
		await seedFake(page, seed({ vocab: { u1: { chat: word('chat', 'cat'), chien: word('chien', 'dog') } } }));
		await page.goto('/vocabulary');
		const w = await answerCorrectly(page);
		await expect.poll(async () => (await fake(page)).masteryEvidence.length).toBe(1);
		const ev = (await fake(page)).masteryEvidence[0];
		expect(ev.uid).toBe('u1');
		expect(ev.data).toMatchObject({ language: 'fr', ability: 'recognitionVocabulary', score: 1, reliability: 0.85, source: 'vocabulary_recognition', sourceId: w, taskId: 'recall_everyday_words' });
		expect(ev.data.description).toBe(`Completed recognition review for “${w}”`);
		expect(ev.data.metadata).toMatchObject({ rating: expect.any(Number), lapses: 0 });
	});

	test('after a session, "Practise again" runs the same cards even though none is due', async ({ page }) => {
		await seedFake(page, seed({ vocab: { u1: { chat: word('chat', 'cat'), chien: word('chien', 'dog') } } }));
		await page.goto('/vocabulary');
		for (let i = 0; i < 2; i++) {
			await answerCorrectly(page);
			await page.waitForTimeout(1100);
		}
		await expect(page.getByTestId('session-complete')).toBeVisible();
		await expect(page.getByTestId('stat-due')).toHaveText('0');
		await page.getByTestId('practise-again').click();
		await expect(page.getByTestId('review-card')).toBeVisible();
	});

	test('nothing due: "You are caught up", no session; Start review is not needed', async ({ page }) => {
		await seedFake(page, seed({ vocab: { u1: { futur: word('futur', 'future', { dueAt: future }) } } }));
		await page.goto('/vocabulary');
		await expect(page.getByTestId('all-caught-up')).toContainText('You are caught up');
		await expect(page.getByTestId('review-card')).toHaveCount(0);
	});

	test('word rows: status, context, times seen, memory line, paused reason', async ({ page }) => {
		await seedFake(page, seed({ vocab: { u1: { chat: word('chat', 'cat', { sentenceContext: 'Le chat dort.', timesEncountered: 4, stability: 3.25, difficulty: 6 }), pause: VOCAB.pause } } }));
		await page.goto('/vocabulary');
		await page.getByTestId('tab-words').click();
		const chat = page.getByTestId('word-row').filter({ hasText: 'chat' });
		await expect(chat.getByRole('img', { name: 'Status 2' })).toBeVisible();
		await chat.locator('summary').click();
		await expect(chat).toContainText('CONTEXT');
		await expect(chat).toContainText('Le chat dort.');
		await expect(chat).toContainText('Seen 4 times');
		await expect(chat.getByTestId('word-meta')).toHaveText('Memory 3.3d · Difficulty 6.0/10 · Due now');
		const paused = page.getByTestId('word-row').filter({ hasText: 'pause' });
		await paused.locator('summary').click();
		await expect(paused.getByTestId('word-meta')).toHaveText('Paused: needs fresh lesson context');
	});

	test('phone: the stat tiles, the review card and the words fit at 360px', async ({ page }) => {
		await seedFake(page, seed());
		await page.setViewportSize({ width: 360, height: 740 });
		await page.goto('/vocabulary');
		await expect(page.getByTestId('review-card')).toBeVisible();
		expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
		await page.getByTestId('tab-words').click();
		expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
	});

	test('accessibility: axe finds no WCAG A/AA violations (review card and words list)', async ({ page }) => {
		const { default: AxeBuilder } = await import('@axe-core/playwright');
		await seedFake(page, seed());
		await page.goto('/vocabulary');
		await expect(page.getByTestId('review-card')).toBeVisible(); // the session starts by itself when cards are due
		await expect(page.getByTestId('review-card')).toBeVisible();
		let r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
		expect(r.violations.map((v) => `${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
		await page.getByTestId('tab-words').click();
		await page.getByTestId('word-details').first().locator('summary').click();
		r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
		expect(r.violations.map((v) => `${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
	});
});
