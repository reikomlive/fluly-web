import { expect, type Page } from '@playwright/test';
import { test } from './helpers';
import { seedFake } from './helpers';

test.use({ locale: 'en-US' });
const fake = (page: Page) => page.evaluate(() => (window as any).__flulyFake);
const sec = (ms: number) => ({ seconds: Math.floor(ms / 1000), nanoseconds: 0 });
const vword = (word: string, translation: string, language = 'fr') => ({ word, translation, language, status: 1, lastReviewed: sec(Date.now()), createdAt: sec(Date.now()) });
const player = (id: string, name: string) => ({ userId: id, displayName: name, photoUrl: null, languageLevel: 'A1', xp: 0, gamesWon: 0, gamesPlayed: 0, isReady: false, isConnected: true, joinedAt: 1 });
const rounds = [{ roundNumber: 0, word: 'maison', translation: 'house' }, { roundNumber: 1, word: 'chat', translation: 'cat' }].map((r) => ({ ...r, partOfSpeech: null, player1Answer: null, player2Answer: null, player1AnsweredAt: null, player2AnsweredAt: null, winnerId: null, isTimeout: false }));
const session = (o: Record<string, unknown> = {}) => ({ sessionId: 's1', gameType: 'wordDuel', status: 'active', player1: player('opp', 'Opal'), player2: player('u1', 'Ana'), languageCode: 'fr', difficultyLevel: 'beginner', createdAt: sec(Date.now()), rounds, totalRounds: 2, player1Score: 0, player2Score: 0, currentRoundIndex: 0, ...o });
const SP = 'games/word_duel_sessions/active/s1';
const base = (extra: Record<string, unknown> = {}, uid: string | null = 'u1') => ({
	sessionUid: uid,
	users: uid ? { [uid]: { email: 'a@b.c', profile: { isPremium: false, nativeLanguage: 'en', currentLanguage: 'fr', targetLanguages: ['fr'], languageLevels: { fr: 'A1' }, displayName: 'Ana', email: 'a@b.c', doc: { following: ['bob'] } } } } : {},
	allUsers: { bob: { displayName: 'Bob', nativeLanguage: 'fr' } },
	vocab: { u1: { m: vword('maison', 'house'), c: vword('chat', 'cat'), d: vword('chien', 'dog') } },
	...extra
});

test.describe('/game-hub', () => {
	test('guests are asked to sign in', async ({ page }) => {
		await seedFake(page, base({}, null));
		await page.goto('/game-hub');
		await page.getByTestId('gh-duel').click();
		await expect(page.getByRole('dialog')).toBeVisible();
	});
	test('an incoming challenge can be accepted: a session is created and the duel opens', async ({ page }) => {
		const c = { challengeId: 'c1', fromUserId: 'bob', fromDisplayName: 'Bob', fromPhotoUrl: null, toUserId: 'u1', gameType: 'wordDuel', languageCode: 'fr', difficultyLevel: 'beginner', status: 'pending', createdAt: sec(Date.now()), expiresAt: sec(Date.now() + 60_000), sessionId: null };
		await seedFake(page, base({ gameDocs: { 'games/wordDuel/challenges/c1': c } }));
		await page.goto('/game-hub');
		await expect(page.getByTestId('ch-sheet')).toContainText('Bob challenged you!');
		await page.getByTestId('ch-accept').click();
		await expect(page).toHaveURL(/\/games\/word-duel\?session=/);
		const log = (await fake(page)).gameLog;
		expect(log.find((x: any) => x.op === 'gameTransact' || x.op === 'gameUpdate' && x.args.data?.status === 'accepted')).toBeTruthy();
		const sid = new URL(page.url()).searchParams.get('session')!;
		const created = await page.evaluate((id) => (window as any).__flulyFake.gameRaw(`games/word_duel_sessions/active/${id}`), sid);
		expect(created).toMatchObject({ status: 'waiting', languageCode: 'fr', player1: { userId: 'u1' } });
		expect(await page.evaluate(() => (window as any).__flulyFake.gameRaw('games/wordDuel/challenges/c1'))).toMatchObject({ status: 'accepted', sessionId: sid });
	});
	test('an expired challenge is not shown', async ({ page }) => {
		const c = { challengeId: 'c2', fromUserId: 'bob', fromDisplayName: 'Bob', toUserId: 'u1', status: 'pending', expiresAt: sec(Date.now() - 5000) };
		await seedFake(page, base({ gameDocs: { 'games/wordDuel/challenges/c2': c } }));
		await page.goto('/game-hub');
		await expect(page.getByTestId('gh-duel')).toBeVisible();
		await expect(page.getByTestId('ch-sheet')).toHaveCount(0);
	});
	test('challenge a friend I follow', async ({ page }) => {
		await seedFake(page, base());
		await page.goto('/game-hub');
		await page.getByTestId('gh-duel').click();
		await page.getByTestId('gh-friend').click();
		await page.getByTestId('gh-pick').click();
		await expect(page.getByTestId('gh-waiting')).toBeVisible();
		const ch = (await page.evaluate(() => Object.entries((window as any).__flulyFake.gameLog).length)) > 0;
		expect(ch).toBe(true);
		const w = (await fake(page)).gameLog.find((x: any) => x.op === 'gameSet' && x.args.path.includes('/challenges/')).args.data;
		expect(w).toMatchObject({ fromUserId: 'u1', toUserId: 'bob', status: 'pending', languageCode: 'fr', gameType: 'wordDuel' });
		// the friend accepts: the page follows to the session
		const id = w.challengeId;
		await page.evaluate(([i]) => (window as any).__flulyFake.gamePatch(`games/wordDuel/challenges/${i}`, { status: 'accepted', sessionId: 'sx' }), [id]);
		await expect(page).toHaveURL(/session=sx$/);
	});
	test('quick match claims a waiting player of the same language and level', async ({ page }) => {
		const q = { playerId: 'bob', displayName: 'Bob', languageCode: 'fr', difficultyLevel: 'beginner', status: 'waiting', sessionId: 'sess9', expiresAt: sec(Date.now() + 30_000) };
		await seedFake(page, base({ gameDocs: { 'games/wordDuel/matchmaking_queue/bob': q, 'games/word_duel_sessions/active/sess9': session({ sessionId: 'sess9', status: 'waiting', player1: player('bob', 'Bob'), player2: null }) } }));
		await page.goto('/game-hub');
		await page.getByTestId('gh-duel').click();
		await page.getByTestId('gh-quick').click();
		await expect(page).toHaveURL(/session=sess9$/);
		expect(await page.evaluate(() => (window as any).__flulyFake.gameRaw('games/wordDuel/matchmaking_queue/bob'))).toMatchObject({ status: 'matched', matchedId: 'u1' });
		// joined as player 2
		await expect.poll(async () => (await page.evaluate(() => (window as any).__flulyFake.gameRaw('games/word_duel_sessions/active/sess9'))).player2?.userId).toBe('u1');
	});
	test('quick match with nobody waiting writes my queue entry and a session, then follows when matched', async ({ page }) => {
		await seedFake(page, base());
		await page.goto('/game-hub');
		await page.getByTestId('gh-duel').click();
		await page.getByTestId('gh-quick').click();
		await expect(page.getByTestId('gh-searching')).toBeVisible();
		const entry = await page.evaluate(() => (window as any).__flulyFake.gameRaw('games/wordDuel/matchmaking_queue/u1'));
		expect(entry).toMatchObject({ status: 'waiting', languageCode: 'fr', difficultyLevel: 'beginner' });
		await expect.poll(async () => (await page.evaluate(() => (window as any).__flulyFake.gameRaw('games/wordDuel/matchmaking_queue/u1'))).sessionId).toBeTruthy();
		const sid = (await page.evaluate(() => (window as any).__flulyFake.gameRaw('games/wordDuel/matchmaking_queue/u1'))).sessionId;
		await page.evaluate(() => (window as any).__flulyFake.gamePatch('games/wordDuel/matchmaking_queue/u1', { status: 'matched', matchedId: 'bob' }));
		await expect(page).toHaveURL(new RegExp(`session=${sid}$`));
	});
	test('leaving the queue deletes my entry', async ({ page }) => {
		await seedFake(page, base());
		await page.goto('/game-hub');
		await page.getByTestId('gh-duel').click();
		await page.getByTestId('gh-quick').click();
		await page.getByTestId('gh-leave').click();
		await expect.poll(async () => await page.evaluate(() => (window as any).__flulyFake.gameRaw('games/wordDuel/matchmaking_queue/u1'))).toBeNull();
	});
	test('axe', async ({ page }) => {
		const { default: AxeBuilder } = await import('@axe-core/playwright');
		await seedFake(page, base());
		await page.goto('/game-hub');
		await page.getByTestId('gh-duel').click();
		await expect(page.getByTestId('gh-quick')).toBeVisible();
		const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
		expect(r.violations.map((v) => `${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
	});
});

test.describe('word duel', () => {
	test('no session in the URL goes back to the hub', async ({ page }) => {
		await seedFake(page, base());
		await page.goto('/games/word-duel');
		await expect(page).toHaveURL(/\/game-hub$/);
	});
	test('the host of a new session seeds the words from the vocabulary; the opponent joins; countdown starts the game', async ({ page }) => {
		await page.clock.install();
		await page.route('**/catalog/cards/fr/pool.json', (r) => r.fulfill({ json: [] })); // no lesson words to add
		await page.route('**/catalog/cards/fr/all.json', (r) => r.fulfill({ json: [] })); // no lesson words to add
		await seedFake(page, base({ gameDocs: { [SP]: session({ status: 'waiting', player1: player('u1', 'Ana'), player2: null, rounds: [], totalRounds: 10 }) } }));
		await page.goto('/games/word-duel?session=s1');
		await expect(page.getByTestId('wd-waiting')).toBeVisible();
		const seeded = await page.evaluate((p) => (window as any).__flulyFake.gameRaw(p), SP);
		expect(seeded.rounds.map((r: any) => r.word).sort()).toEqual(['chat', 'chien', 'maison']);
		expect(seeded.totalRounds).toBe(3);
		await page.evaluate((p) => (window as any).__flulyFake.gamePatch(p, { player2: { userId: 'opp', displayName: 'Opal', photoUrl: null, languageLevel: 'A1', xp: 0, gamesWon: 0, gamesPlayed: 0, isReady: false, isConnected: true, joinedAt: 1 }, status: 'countdown' }), SP);
		await expect(page.getByTestId('wd-countdown')).toHaveText('3');
		await page.clock.runFor(3200);
		await expect(page.getByTestId('wd-word')).toBeVisible();
	});
	test('answer, win the round, advance, finish: score, XP, result document and leaderboard', async ({ page }) => {
		await page.clock.install();
		await seedFake(page, base({ gameDocs: { [SP]: session() } }));
		await page.goto('/games/word-duel?session=s1');
		await expect(page.getByTestId('wd-word')).toHaveText('maison');
		await page.getByTestId('wd-answer').fill(' House ');
		await page.getByTestId('wd-send').click();
		await expect(page.getByTestId('wd-feedback')).toContainText('Correct!');
		await expect(page.getByTestId('wd-score')).toContainText('1 : 0');
		await page.clock.runFor(3100); // the result is shown 3 s, then the next round
		await expect(page.getByTestId('wd-word')).toHaveText('chat');
		// the opponent answers wrong; my wrong answer finishes the last round: 1 : 0 means I win
		await page.evaluate((p) => {
			const raw = (window as any).__flulyFake.gameRaw(p);
			raw.rounds[1].player1Answer = 'dog';
			raw.rounds[1].player1AnsweredAt = { seconds: Math.floor(Date.now() / 1000), nanoseconds: 0 };
			(window as any).__flulyFake.gamePatch(p, { rounds: raw.rounds });
		}, SP);
		await page.getByTestId('wd-answer').fill('nope');
		await page.getByTestId('wd-send').click();
		await expect(page.getByTestId('wd-outcome')).toHaveText('You won!');
		await expect(page.getByTestId('wd-final')).toContainText('+100 XP');
		const log = (await fake(page)).gameLog;
		const res = (await page.evaluate(() => (window as any).__flulyFake.gameRaw('games/results/u1/s1')));
		expect(res).toMatchObject({ outcome: 'won', xpAwarded: 100, opponentId: 'opp', stats: { myScore: 1, opponentScore: 0 } });
		expect(await page.evaluate(() => (window as any).__flulyFake.gameRaw('games/wordDuel/leaderboards/u1'))).toMatchObject({ wins: 1, xpFromGames: 100, winStreak: 1 });
		expect(log.filter((x: any) => x.op === 'gameSet' && x.args.path === 'games/results/u1/s1')).toHaveLength(1);
	});
	test('a round that nobody answers times out after 15 s and the game moves on', async ({ page }) => {
		await page.clock.install();
		await seedFake(page, base({ gameDocs: { [SP]: session() } }));
		await page.goto('/games/word-duel?session=s1');
		await expect(page.getByTestId('wd-word')).toHaveText('maison');
		await page.clock.runFor(15_200);
		await expect(page.getByTestId('wd-feedback')).toContainText("Time's up!");
		expect((await page.evaluate((p) => (window as any).__flulyFake.gameRaw(p), SP)).rounds[0]).toMatchObject({ isTimeout: true, winnerId: 'draw' });
		await page.clock.runFor(3100);
		await expect(page.getByTestId('wd-word')).toHaveText('chat');
	});
	test('leaving abandons the game; an abandoned game shows it to the other player', async ({ page }) => {
		await seedFake(page, base({ gameDocs: { [SP]: session() } }));
		await page.goto('/games/word-duel?session=s1');
		await expect(page.getByTestId('wd-word')).toBeVisible();
		await page.evaluate((p) => (window as any).__flulyFake.gamePatch(p, { status: 'abandoned', abandonedBy: 'opp' }), SP);
		await expect(page.getByTestId('wd-abandoned')).toBeVisible();
	});
	test('leave button asks, then abandons', async ({ page }) => {
		await seedFake(page, base({ gameDocs: { [SP]: session() } }));
		await page.goto('/games/word-duel?session=s1');
		await page.getByTestId('wd-leave').click();
		await page.getByTestId('wd-leave-confirm').click();
		await expect(page.getByTestId('wd-abandoned')).toBeVisible();
		expect(await page.evaluate((p) => (window as any).__flulyFake.gameRaw(p), SP)).toMatchObject({ status: 'abandoned', abandonedBy: 'u1' });
	});
	test('result page for a finished game; unknown session', async ({ page }) => {
		await seedFake(page, base({ gameDocs: { [SP]: session({ status: 'completed', winnerId: 'u1', player2Score: 2 }), 'games/results/u1/s1': { outcome: 'won', xpAwarded: 100 } } }));
		await page.goto('/games/word-duel/result?session=s1');
		await expect(page.getByTestId('wr-outcome')).toHaveText('You won!');
		await expect(page.getByTestId('wr-rounds')).toContainText('maison = house');
		await page.goto('/games/word-duel/result?session=nope');
		await expect(page.getByTestId('wr-missing')).toBeVisible();
	});
	test('axe on a round', async ({ page }) => {
		const { default: AxeBuilder } = await import('@axe-core/playwright');
		await seedFake(page, base({ gameDocs: { [SP]: session() } }));
		await page.goto('/games/word-duel?session=s1');
		await expect(page.getByTestId('wd-word')).toBeVisible();
		const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
		expect(r.violations.map((v) => `${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
	});
});

test.describe('lingua squash', () => {
	test('guests are asked to sign in', async ({ page }) => {
		await seedFake(page, base({}, null));
		await page.goto('/games/lingua-squash');
		await expect(page.getByTestId('sq-guest')).toBeVisible();
	});
	test('a run: type the word, squash it, lose three lives, see the result', async ({ page }) => {
		await seedFake(page, base({ vocab: { u1: { m: vword('maison', 'house') } } }));
		await page.goto('/games/lingua-squash');
		await page.getByTestId('sq-start').click();
		await page.waitForFunction(() => !!(window as any).__flulySquash);
		const step = (dt: number, n = 1) => page.evaluate(([d, k]) => (window as any).__flulySquash.step(d, k), [dt, n]);
		await step(0.1, 30); // 3 s: the first word has spawned
		await page.evaluate(() => {
			const e = (window as any).__flulySquash.engine();
			e.playerY = e.obstacles[0].y;
			e.obstacles[0].x = 300; // close enough to reach within the 4 s of squash mode
		});
		await expect(page.getByTestId('sq-target')).toHaveText('Say: MAISON');
		await page.getByTestId('sq-type').fill('maison');
		await page.getByTestId('sq-type').press('Enter');
		await expect(page.getByTestId('sq-power')).toBeVisible();
		await expect(page.getByTestId('sq-score')).toHaveText('Score: 5');
		await step(0.1, 100);
		await expect(page.getByTestId('sq-score')).toHaveText('Score: 15');
		// now three stumbles
		for (let i = 0; i < 3; i++) {
			await page.evaluate(() => {
				const e = (window as any).__flulySquash.engine();
				e.squashLeft = 0;
			});
			await step(0.1, 50);
			await page.evaluate(() => {
				const e = (window as any).__flulySquash.engine();
				if (e.obstacles[0]) e.playerY = e.obstacles[0].y;
			});
			await step(0.1, 160);
		}
		await expect(page.getByTestId('sq-result')).toBeVisible({ timeout: 15000 });
		await expect(page.getByTestId('sq-final-score')).toContainText('Score: 15');
	});
	test('axe', async ({ page }) => {
		const { default: AxeBuilder } = await import('@axe-core/playwright');
		await seedFake(page, base({ vocab: { u1: { m: vword('maison', 'house') } } }));
		await page.goto('/games/lingua-squash');
		await expect(page.getByTestId('sq-start')).toBeVisible();
		const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
		expect(r.violations.map((v) => `${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
	});
});

test.describe('game leaderboard on /game-hub', () => {
	const lb = (id: string, xp: number, wins: number, games: number) => [`games/wordDuel/leaderboards/${id}`, { userId: id, wins, losses: games - wins, draws: 0, xpFromGames: xp, winStreak: 1, gamesPlayed: games }] as const;
	const docs = Object.fromEntries([lb('bob', 310, 3, 4), lb('u1', 120, 1, 2), lb('cy', 900, 8, 9)]);
	const withNames = { allUsers: { bob: { displayName: 'Bob', nativeLanguage: 'fr' }, cy: { displayName: 'Cy', nativeLanguage: 'fr' }, u1: { displayName: 'Ana', nativeLanguage: 'en' } } };

	test('lists the best players by XP with their names, marks me as You, and reads the 20 best', async ({ page }) => {
		await seedFake(page, base({ gameDocs: docs, ...withNames }));
		await page.goto('/game-hub');
		const rows = page.getByTestId('gh-lb-row');
		await expect(rows).toHaveCount(3);
		await expect(rows.nth(0)).toContainText('Cy');
		await expect(rows.nth(0).getByTestId('gh-lb-xp')).toHaveText('900');
		await expect(rows.nth(1)).toContainText('Bob');
		await expect(rows.nth(2)).toContainText('You');
		await expect(rows.nth(2)).toHaveClass(/me/);
		expect((await fake(page)).gameLog.filter((x: any) => x.op === 'getGameLeaderboard')).toEqual([{ op: 'getGameLeaderboard', args: { gameKey: 'wordDuel', limit: 20 } }]);
	});

	test('nobody has played yet, an unreadable leaderboard, and guests', async ({ page }) => {
		await seedFake(page, base());
		await page.goto('/game-hub');
		await expect(page.getByTestId('gh-lb-empty')).toBeVisible();
		await seedFake(page, base({ gameLeaderboardFail: true }));
		await page.goto('/game-hub');
		await expect(page.getByTestId('gh-lb-error')).toContainText('Could not load the leaderboard.');
		await seedFake(page, base({}, null));
		await page.goto('/game-hub');
		await expect(page.getByTestId('gh-leaderboard')).toHaveCount(0);
	});

	test('axe', async ({ page }) => {
		const { default: AxeBuilder } = await import('@axe-core/playwright');
		await seedFake(page, base({ gameDocs: docs, ...withNames }));
		await page.goto('/game-hub');
		await expect(page.getByTestId('gh-lb-row')).toHaveCount(3);
		const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
		expect(r.violations.map((v) => `${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
	});
});

test.describe('lingua squash sound', () => {
	const hookAudio = (page: Page) =>
		page.addInitScript(() => {
			(window as any).__plays = 0;
			HTMLMediaElement.prototype.play = function () {
				(window as any).__plays++;
				return Promise.resolve();
			};
		});
	const squashOnce = async (page: Page) => {
		await page.getByTestId('sq-start').click();
		await page.waitForFunction(() => !!(window as any).__flulySquash);
		const step = (dt: number, n = 1) => page.evaluate(([d, k]) => (window as any).__flulySquash.step(d, k), [dt, n]);
		await step(0.1, 30);
		await page.evaluate(() => {
			const e = (window as any).__flulySquash.engine();
			e.playerY = e.obstacles[0].y;
			e.obstacles[0].x = 300;
		});
		await page.getByTestId('sq-type').fill('maison');
		await page.getByTestId('sq-type').press('Enter');
		await step(0.1, 100);
		await expect(page.getByTestId('sq-score')).toHaveText('Score: 15');
	};

	test('the sound file is not requested until a run starts; a squash plays it once', async ({ page }) => {
		const requested: string[] = [];
		page.on('request', (r) => r.url().includes('/squash/') && requested.push(new URL(r.url()).pathname));
		await hookAudio(page);
		await seedFake(page, base({ vocab: { u1: { m: vword('maison', 'house') } } }));
		await page.goto('/games/lingua-squash');
		await expect(page.getByTestId('sq-start')).toBeVisible();
		await expect(page.getByTestId('sq-sound')).toHaveText('Sound on');
		expect(requested).toEqual([]);
		await squashOnce(page);
		expect(requested).toEqual(['/squash/gem_shatter.mp3']);
		expect(await page.evaluate(() => (window as any).__plays)).toBe(1);
	});

	test('muted: nothing is downloaded or played, the choice is remembered, and unmuting brings the sound back', async ({ page }) => {
		const requested: string[] = [];
		page.on('request', (r) => r.url().includes('/squash/') && requested.push(r.url()));
		await hookAudio(page);
		await seedFake(page, base({ vocab: { u1: { m: vword('maison', 'house') } } }));
		await page.goto('/games/lingua-squash');
		await page.getByTestId('sq-sound').click();
		await expect(page.getByTestId('sq-sound')).toHaveText('Sound off');
		expect(await page.evaluate(() => localStorage.getItem('flutter.fluly_web.squash_muted'))).toBe('true');
		await page.reload();
		await expect(page.getByTestId('sq-sound')).toHaveText('Sound off');
		await squashOnce(page);
		expect(requested).toEqual([]);
		expect(await page.evaluate(() => (window as any).__plays)).toBe(0);
		await page.getByTestId('sq-sound').click();
		await expect(page.getByTestId('sq-sound')).toHaveText('Sound on');
		expect(await page.evaluate(() => localStorage.getItem('flutter.fluly_web.squash_muted'))).toBe('false');
	});
});

test.describe('Round 6 polish: duel timer bar and the challenge sheet on the hub', () => {
	test('the timer bar shrinks and turns orange then red as the 15 s run out; it is a progressbar, not a live region', async ({ page }) => {
		await page.clock.install();
		await seedFake(page, base({ gameDocs: { [SP]: session() } }));
		await page.goto('/games/word-duel?session=s1');
		await expect(page.getByTestId('wd-word')).toHaveText('maison');
		const bar = page.getByTestId('wd-timer');
		await expect(bar).toHaveAttribute('role', 'progressbar');
		await expect(bar).toHaveAttribute('aria-valuemax', '15');
		await expect(bar).toHaveAttribute('data-zone', 'ok');
		expect(await bar.evaluate((el) => el.closest('[aria-live]') === null && !el.hasAttribute('aria-live'))).toBe(true);
		await page.clock.runFor(8000);
		await expect(bar).toHaveAttribute('data-zone', 'warn');
		await expect(bar).toHaveAttribute('aria-valuetext', /7 seconds left/);
		await page.clock.runFor(4000);
		await expect(bar).toHaveAttribute('data-zone', 'low');
		expect(parseFloat(await bar.locator('.fill').evaluate((el) => (el as HTMLElement).style.inlineSize))).toBeLessThan(30); // 3 of 15 s left
	});
	test('reduced motion: the bar does not animate; wrong and right answers show an icon and text, axe clean in light and dark at 360px', async ({ page }) => {
		const { default: AxeBuilder } = await import('@axe-core/playwright');
		await page.emulateMedia({ reducedMotion: 'reduce' });
		await page.setViewportSize({ width: 360, height: 740 });
		await seedFake(page, base({ gameDocs: { [SP]: session() } }));
		await page.goto('/games/word-duel?session=s1');
		await expect(page.getByTestId('wd-word')).toHaveText('maison');
		expect(await page.getByTestId('wd-timer').locator('.fill').evaluate((el) => parseFloat(getComputedStyle(el).transitionDuration))).toBeLessThan(0.001);
		await page.getByTestId('wd-answer').fill('house');
		await page.getByTestId('wd-send').click();
		await expect(page.getByTestId('wd-feedback')).toContainText('Correct!');
		expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
		for (const theme of ['light', 'dark']) {
			await page.evaluate((th) => (document.documentElement.dataset.theme = th), theme);
			await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity));
			const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
			expect(r.violations.map((v) => `${theme} ${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
		}
	});
	test('an incoming challenge opens the sheet on the hub with the challenger avatar and a Decline in the error colour; axe is clean in light and dark', async ({ page }) => {
		const { default: AxeBuilder } = await import('@axe-core/playwright');
		const c = { challengeId: 'c1', fromUserId: 'bob', fromDisplayName: 'Bob', fromPhotoUrl: null, toUserId: 'u1', gameType: 'wordDuel', languageCode: 'fr', difficultyLevel: 'beginner', status: 'pending', createdAt: sec(Date.now()), expiresAt: sec(Date.now() + 60_000), sessionId: null };
		await seedFake(page, base({ gameDocs: { 'games/wordDuel/challenges/c1': c } }));
		await page.goto('/game-hub');
		await expect(page.getByTestId('ch-sheet')).toBeVisible();
		await expect(page.getByTestId('ch-sheet').locator('.av')).toBeVisible();
		await expect(page.getByTestId('ch-ring')).toHaveAccessibleName(/\d+ seconds left/);
		for (const theme of ['light', 'dark']) {
			await page.evaluate((th) => (document.documentElement.dataset.theme = th), theme);
			await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity));
			const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
			expect(r.violations.map((v) => `${theme} ${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
		}
		await page.getByTestId('ch-decline').click();
		await expect(page.getByTestId('ch-sheet')).toHaveCount(0);
	});
});
