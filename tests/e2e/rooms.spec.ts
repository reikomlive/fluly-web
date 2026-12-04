import { expect, type Page } from '@playwright/test';
import { test } from './helpers';
import { seedFake } from './helpers';

test.use({ locale: 'en-US' });
const fake = (page: Page) => page.evaluate(() => (window as any).__flulyFake);
const live = (page: Page) => page.evaluate(() => (window as any).__flulyLiveLog as Array<{ op: string; args?: any }>);
const member = (uid: string, name: string, host = false) => ({ uid, displayName: name, avatarUrl: null, joinedAt: Date.now(), isHost: host, xp: 5 });
const room = (id: string, o: Record<string, unknown> = {}) => ({ id, data: { id, hostId: 'host', title: `Room ${id}`, language: 'French', level: 'A2', memberCount: 1, maxMembers: 4, hostName: 'Hana', isPaid: false, isPrivate: false, roomType: 'audio', createdAt: Date.now() - 1000, members: [member('host', 'Hana', true)], joinRequests: [], bannedUserIds: [], ...o } });
const profile = (email: string) => ({ isPremium: false, nativeLanguage: 'en', currentLanguage: 'fr', targetLanguages: ['fr'], languageLevels: { fr: 'A1' }, displayName: 'Hana', email });
const base = (extra: Record<string, unknown> = {}, uid: string | null = 'u1') => ({
	sessionUid: uid,
	users: uid ? { [uid]: { email: 'a@b.c', profile: { isPremium: false, nativeLanguage: 'en', currentLanguage: 'fr', targetLanguages: ['fr'], languageLevels: { fr: 'A1' }, displayName: 'Ana', email: 'a@b.c' } } } : {},
	rooms: [room('abc23')],
	...extra
});
async function mockToken(page: Page, status = 200) {
	const calls: Array<{ url: string; auth: string | undefined }> = [];
	await page.route('https://linguaflowy.netlify.app/**', (r) => {
		const req = r.request();
		calls.push({ url: req.url(), auth: req.headers()['authorization'] });
		if (req.url().includes('banUser')) return r.fulfill({ status: 200, json: {}, headers: { 'access-control-allow-origin': '*' } });
		return r.fulfill({ status, json: status === 200 ? { token: 'jwt-123' } : { error: 'x' }, headers: { 'access-control-allow-origin': '*' } });
	});
	return calls;
}

test.describe('/speak list', () => {
	test('the Tutors tab shows card skeletons (RoomCardShimmer, TutorCardShimmer) with status and aria-busy while it loads, then the list', async ({ page }) => {
		await seedFake(page, base({ tutorsDelayMs: 1500, tutors: [] }));
		await page.goto('/speak');
		await page.getByTestId('rm-tab-tutors').click();
		const sk = page.getByTestId('rm-skeleton');
		await expect(sk).toBeVisible();
		await expect(sk).toHaveAttribute('role', 'status');
		await expect(sk).toHaveAttribute('aria-busy', 'true');
		await expect(sk).toContainText('Loading...');
		const { default: AxeBuilder } = await import('@axe-core/playwright');
		await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity));
		expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
		await page.evaluate(() => (document.documentElement.dataset.theme = 'dark'));
		expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
		await expect(sk).toHaveCount(0);
		await expect(page.getByTestId('rm-empty')).toBeVisible();
	});

	test('reduced motion stops the skeleton shimmer', async ({ page }) => {
		await page.emulateMedia({ reducedMotion: 'reduce' });
		await seedFake(page, base({ tutorsDelayMs: 1500 }));
		await page.goto('/speak');
		await page.getByTestId('rm-tab-tutors').click();
		await expect(page.getByTestId('rm-skeleton')).toBeVisible();
		expect(await page.evaluate(() => getComputedStyle(document.querySelector('[data-testid=rm-skeleton] .sk')!, '::after').animationName)).toBe('none');
	});

	test('lists public rooms only (no private, tutor or old empty rooms) and filters', async ({ page }) => {
		await seedFake(page, base({ rooms: [room('a1', { title: 'French chat' }), room('a2', { title: 'Cooking', level: 'B1', hostName: 'Zed' }), room('p1', { isPrivate: true }), room('t1', { roomType: 'tutor_session' }), room('g1', { memberCount: 0, members: [], createdAt: Date.now() - 3 * 3600_000 })] }));
		await page.goto('/speak');
		await expect(page.getByTestId('rm-room')).toHaveCount(2);
		await page.getByTestId('rm-search').fill('zed');
		await expect(page.getByTestId('rm-room')).toHaveCount(1);
		await page.getByTestId('rm-search').fill('');
		await page.getByTestId('rm-level').selectOption('A2');
		await expect(page.getByTestId('rm-room')).toHaveText(/French chat/);
		await page.getByTestId('rm-level').selectOption('C2');
		await expect(page.getByTestId('rm-empty')).toBeVisible();
	});
	test('create room writes the Flutter document and opens it', async ({ page }) => {
		await seedFake(page, base({ rooms: [] }));
		await page.goto('/speak');
		await page.getByTestId('rm-create').click();
		await page.getByTestId('rm-submit').click();
		await expect(page.getByTestId('rm-error')).toHaveText('Please enter a topic.');
		await page.getByTestId('rm-title').fill('Café talk');
		await page.getByTestId('rm-submit').click();
		await expect(page).toHaveURL(/\/speak\/room\/[a-z0-9]{5}$/);
		const w = (await fake(page)).roomLog.find((x: any) => x.op === 'createRoom').args;
		expect(w.data).toMatchObject({ hostId: 'u1', title: 'Café talk', memberCount: 1, isPaid: false, hostName: 'Ana', roomType: 'audio', bannedUserIds: [] });
		expect(w.data.members[0]).toMatchObject({ uid: 'u1', isHost: true });
		await expect(page.getByTestId('rv-title')).toHaveText('Café talk');
	});
	test('/speak?create=1 opens the create sheet once, drops the parameter, creates the room, and Cancel returns focus to Create room', async ({ page }) => {
		await seedFake(page, base({ rooms: [] }));
		await page.goto('/speak?create=1');
		await expect(page.getByTestId('rm-dialog')).toBeVisible();
		await expect(page).toHaveURL(/\/speak$/);
		await page.getByRole('button', { name: 'Cancel' }).click();
		await expect(page.getByTestId('rm-dialog')).toHaveCount(0);
		await expect(page.getByTestId('rm-create')).toBeFocused();
		await page.reload();
		await expect(page.getByTestId('rm-create')).toBeVisible();
		await expect(page.getByTestId('rm-dialog')).toHaveCount(0);
		await page.goto('/speak?create=1');
		await page.getByTestId('rm-title').fill('Go live room');
		await page.getByTestId('rm-submit').click();
		await expect(page).toHaveURL(/\/speak\/room\/[a-z0-9]{5}$/);
		expect((await fake(page)).roomLog.find((x: any) => x.op === 'createRoom').args.data).toMatchObject({ hostId: 'u1', title: 'Go live room' });
	});
	test('/speak?create=1 asks guests to sign in', async ({ page }) => {
		await seedFake(page, base({}, null));
		await page.goto('/speak?create=1');
		await expect(page.getByRole('dialog')).toBeVisible();
		await expect(page.getByTestId('rm-dialog')).toHaveCount(0);
	});
	test('guests are asked to sign in before creating', async ({ page }) => {
		await seedFake(page, base({}, null));
		await page.goto('/speak');
		await page.getByTestId('rm-create').click();
		await expect(page.getByRole('dialog')).toBeVisible();
	});
});

test.describe('a live room', () => {
	test('guest lobby: details and a login link that remembers the room', async ({ page }) => {
		await seedFake(page, base({}, null));
		await page.goto('/speak/room/abc23');
		await expect(page.getByTestId('rv-title')).toHaveText('Room abc23');
		await page.getByTestId('rv-signin').click();
		await expect(page).toHaveURL(/\/login\?room=abc23/);
	});
	test('missing room', async ({ page }) => {
		await seedFake(page, base());
		await page.goto('/speak/room/nope1');
		await expect(page.getByTestId('rv-missing')).toBeVisible();
	});
	test('join: token with the ID token, Firestore join, LiveKit connect, mic, chat, leave', async ({ page }) => {
		await seedFake(page, base());
		const calls = await mockToken(page);
		await page.goto('/speak/room/abc23');
		await page.getByTestId('rv-join').click();
		await expect(page.getByTestId('rv-people')).toBeVisible();
		expect(calls[0].url).toContain('roomName=abc23');
		expect(calls[0].auth).toMatch(/^Bearer .+/);
		expect(calls[0].url).not.toContain('username');
		const log = (await fake(page)).roomLog.find((x: any) => x.op === 'joinRoom').args;
		expect(log.member).toMatchObject({ uid: 'u1', displayName: 'Ana', isHost: false });
		expect((await live(page)).find((x) => x.op === 'connect')!.args.token).toBe('jwt-123');
		await expect(page.getByTestId('rv-person')).toHaveCount(2);
		// microphone
		await page.getByTestId('rv-mic').click();
		await expect(page.getByTestId('rv-mic')).toHaveAttribute('aria-pressed', 'true');
		expect((await live(page)).filter((x) => x.op === 'setMic').map((x) => x.args)).toEqual([true]);
		// a speaking person
		await page.evaluate(() => (window as any).__flulyLive.join('host', 'spoof'));
		await page.evaluate(() => (window as any).__flulyLive.speak('host', true));
		await expect(page.getByTestId('rv-person').filter({ hasText: 'Hana' })).toHaveAttribute('data-speaking', 'true');
		// chat: the sender's name comes from the room record, not from the message
		await page.evaluate(() => (window as any).__flulyLive.chat('host', { id: 'm1', text: 'Bonjour', senderId: 'u1', senderName: 'Spoof', createdAt: 1 }));
		await expect(page.getByTestId('rv-msgs')).toContainText('Hana Bonjour');
		await page.getByTestId('rv-text').fill('Salut');
		await page.getByTestId('rv-send').click();
		await expect(page.getByTestId('rv-msgs')).toContainText('Ana Salut');
		expect(JSON.parse((await live(page)).find((x) => x.op === 'sendChat')!.args)).toMatchObject({ text: 'Salut', senderId: 'u1' });
		await page.getByTestId('rv-leave').click();
		await expect(page.getByTestId('rv-leave-dialog')).toContainText('Leave Room?');
		await page.getByTestId('rv-leave-confirm').click();
		await expect(page.getByTestId('rv-ended')).toHaveText('left');
		expect((await fake(page)).roomLog.map((x: any) => x.op)).toContain('leaveRoom');
		expect((await live(page)).map((x) => x.op)).toContain('disconnect');
	});
	test('messages from people I blocked are not shown', async ({ page }) => {
		await seedFake(page, base({ users: { u1: { email: 'a@b.c', profile: { isPremium: false, nativeLanguage: 'en', currentLanguage: 'fr', targetLanguages: ['fr'], languageLevels: { fr: 'A1' }, displayName: 'Ana', email: 'a@b.c', blockedUsers: ['pest'] } } } }));
		await mockToken(page);
		await page.goto('/speak/room/abc23');
		await page.getByTestId('rv-join').click();
		await expect(page.getByTestId('rv-people')).toBeVisible();
		await page.evaluate(() => (window as any).__flulyLive.chat('pest', { id: 'x', text: 'spam', senderId: 'pest', senderName: 'P', createdAt: 1 }));
		await page.evaluate(() => (window as any).__flulyLive.chat('host', { id: 'y', text: 'hello', senderId: 'host', senderName: 'H', createdAt: 1 }));
		await expect(page.getByTestId('rv-msgs')).toContainText('hello');
		await expect(page.getByTestId('rv-msgs')).not.toContainText('spam');
	});
	test('a new password room (hasPassword) asks for the code and sends it only in a header; wrong code and throttling are explained', async ({ page }) => {
		await seedFake(page, base({ rooms: [room('abc23', { isPaid: true, hasPassword: true })] }));
		const seen: Array<{ url: string; pw: string | undefined; auth: string | undefined }> = [];
		await page.route('https://linguaflowy.netlify.app/**', (r) => {
			const req = r.request();
			const pw = req.headers()['x-room-password'];
			seen.push({ url: req.url(), pw, auth: req.headers()['authorization'] });
			const h = { 'access-control-allow-origin': '*' };
			if (pw === encodeURIComponent('too many')) return r.fulfill({ status: 429, json: { code: 'too_many_attempts' }, headers: h });
			if (pw !== encodeURIComponent('sesame 42')) return r.fulfill({ status: 403, json: { code: 'wrong_password' }, headers: h });
			return r.fulfill({ json: { token: 'jwt-123' }, headers: h });
		});
		await page.goto('/speak/room/abc23');
		await page.getByTestId('rv-join').click(); // no code typed: nothing is sent
		await expect(page.getByTestId('rv-problem')).toHaveText('Incorrect access code');
		expect(seen).toHaveLength(0);
		await page.getByTestId('rv-password').fill('nope');
		await page.getByTestId('rv-join').click();
		await expect(page.getByTestId('rv-problem')).toHaveText('Incorrect access code');
		await page.getByTestId('rv-password').fill('too many');
		await page.getByTestId('rv-join').click();
		await expect(page.getByTestId('rv-problem')).toContainText('Too many attempts');
		await page.getByTestId('rv-password').fill('sesame 42');
		await page.getByTestId('rv-join').click();
		await expect(page.getByTestId('rv-people')).toBeVisible();
		expect(seen.at(-1)).toMatchObject({ pw: 'sesame%2042' });
		expect(seen.every((x) => !x.url.includes('sesame') && !!x.auth && !x.url.includes('username'))).toBe(true);
	});
	test('a join refused for the live-call limit shows Support Live Chat with Upgrade to Pro (not "Unable to join room."); Close returns focus to Join', async ({ page }) => {
		const { default: AxeBuilder } = await import('@axe-core/playwright');
		await page.addInitScript(() => ((window as any).__flulyLiveFail = 'Request failed: Participant limit exceeded'));
		await seedFake(page, base());
		await mockToken(page);
		await page.goto('/speak/room/abc23');
		await page.getByTestId('rv-join').click();
		const dlg = page.getByTestId('rv-limit');
		await expect(dlg).toBeVisible();
		await expect(dlg.getByRole('heading', { name: 'Support Live Chat' })).toBeVisible();
		await expect(dlg).toContainText('Live chat is currently unavailable due to high server maintenance costs.');
		await expect(dlg).toContainText('Please upgrade to Premium to help support this feature and unlock unlimited access.');
		await expect(page.getByText('Unable to join room.')).toBeHidden();
		await expect(page.getByTestId('rv-limit-upgrade')).toHaveText('Upgrade to Pro');
		await expect(page.getByTestId('rv-limit-upgrade')).toHaveAttribute('href', '/premium');
		await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity));
		const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
		expect(r.violations.map((v) => `${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
		await page.keyboard.press('Escape');
		await expect(dlg).toHaveCount(0);
		await expect(page.getByTestId('rv-join')).toBeFocused();
		await page.getByTestId('rv-join').click();
		await expect(dlg).toBeVisible();
		await dlg.getByTestId('rv-limit-upgrade').click();
		await expect(page).toHaveURL(/\/premium$/);
	});
	test('a join that fails for another reason still says "Unable to join room."', async ({ page }) => {
		await page.addInitScript(() => ((window as any).__flulyLiveFail = 'Something else broke'));
		await seedFake(page, base());
		await mockToken(page);
		await page.goto('/speak/room/abc23');
		await page.getByTestId('rv-join').click();
		await expect(page.getByTestId('rv-problem')).toHaveText('Unable to join room.');
		await expect(page.getByTestId('rv-limit')).toHaveCount(0);
	});
	test('a legacy room (public password) is checked here', async ({ page }) => {
		await seedFake(page, base({ rooms: [room('abc23', { isPaid: true, password: 'sesame' })] }));
		const calls = await mockToken(page);
		await page.goto('/speak/room/abc23');
		await page.getByTestId('rv-password').fill('wrong');
		await page.getByTestId('rv-join').click();
		await expect(page.getByTestId('rv-problem')).toHaveText('Incorrect access code');
		expect(calls).toHaveLength(0);
		await page.getByTestId('rv-password').fill('sesame');
		await page.getByTestId('rv-join').click();
		await expect(page.getByTestId('rv-people')).toBeVisible();
	});
	test('the host of a password room does not need the code', async ({ page }) => {
		await seedFake(page, base({ sessionUid: 'host', users: { host: { email: 'h@b.c', profile: profile('h@b.c') } }, rooms: [room('abc23', { isPaid: true, hasPassword: true })] }));
		await mockToken(page);
		await page.goto('/speak/room/abc23');
		await expect(page.getByTestId('rv-password')).toHaveCount(0);
		await page.getByTestId('rv-join').click();
		await expect(page.getByTestId('rv-people')).toBeVisible();
	});
	test('creating a password room writes the hash secret with the room and never the code', async ({ page }) => {
		await seedFake(page, base({ rooms: [], users: { u1: { email: 'a@b.c', profile: { ...profile('a@b.c'), isPremium: true } } } })); // password rooms are for Premium
		await page.goto('/speak');
		await page.getByTestId('rm-create').click();
		await page.getByTestId('rm-title').fill('Secret chat');
		await page.getByTestId('rm-paid-switch').check();
		await page.getByTestId('rm-code').fill('1234');
		await page.getByTestId('rm-submit').click();
		await expect(page).toHaveURL(/\/speak\/room\/[a-z0-9]{5}$/);
		const w = (await fake(page)).roomLog.find((x: any) => x.op === 'createRoom').args;
		expect(w.data).toMatchObject({ hasPassword: true, isPaid: true });
		expect(w.data).not.toHaveProperty('password');
		expect(JSON.stringify(w)).not.toContain('1234');
		expect(Object.keys(w.secret).sort()).toEqual(['alg', 'hash', 'iterations', 'keyLength', 'salt', 'v']);
		expect(w.secret).toMatchObject({ v: 1, alg: 'pbkdf2-sha256', iterations: 100000, keyLength: 32 });
	});
	test('a full room cannot be joined', async ({ page }) => {
		await seedFake(page, base({ rooms: [room('abc23', { maxMembers: 1 })] }));
		await page.goto('/speak/room/abc23');
		await expect(page.getByTestId('rv-join')).toBeDisabled();
	});
	test('someone who blocked the host (or was blocked) is refused, and the token server 403 is the same message', async ({ page }) => {
		await seedFake(page, base({ allUsers: { host: { blockedUsers: ['u1'] } } }));
		await mockToken(page);
		await page.goto('/speak/room/abc23');
		await page.getByTestId('rv-join').click();
		await expect(page.getByTestId('rv-problem')).toHaveText("You can't join this room.");
		expect((await fake(page)).roomLog.map((x: any) => x.op)).not.toContain('joinRoom');
		await seedFake(page, base());
		await mockToken(page, 403);
		await page.goto('/speak/room/abc23');
		await page.getByTestId('rv-join').click();
		await expect(page.getByTestId('rv-problem')).toHaveText("You can't join this room.");
	});
	test('a banned person can ask to come back', async ({ page }) => {
		await seedFake(page, base({ rooms: [room('abc23', { bannedUserIds: ['u1'] })] }));
		await page.goto('/speak/room/abc23');
		await page.getByTestId('rv-join').click();
		await expect(page.getByTestId('rv-problem')).toHaveText('You are banned');
		await page.getByTestId('rv-request').click();
		await expect(page.getByText('Request sent.')).toBeVisible();
		expect((await fake(page)).roomLog.find((x: any) => x.op === 'requestRejoin').args).toMatchObject({ roomId: 'abc23', request: { uid: 'u1', displayName: 'Ana' } });
	});
	test('the host removes someone (room document and token server), approves a request, and closes the room', async ({ page }) => {
		await seedFake(page, base({ sessionUid: 'host', users: { host: { email: 'h@b.c', profile: { isPremium: false, nativeLanguage: 'en', currentLanguage: 'fr', targetLanguages: ['fr'], languageLevels: { fr: 'A1' }, displayName: 'Hana', email: 'h@b.c' } } }, rooms: [room('abc23', { memberCount: 2, members: [member('host', 'Hana', true), member('guest1', 'Gus')], joinRequests: [{ uid: 'banned1', displayName: 'Bea' }], bannedUserIds: ['banned1'] })] }));
		const calls = await mockToken(page);
		await page.goto('/speak/room/abc23');
		await page.getByTestId('rv-join').click();
		await expect(page.getByTestId('rv-requests')).toContainText('Bea');
		await page.getByTestId('rv-approve').click();
		await expect(page.getByTestId('rv-requests')).toHaveCount(0);
		await page.getByTestId('rv-kick').click();
		await page.getByTestId('rv-kick-confirm').click();
		await expect(page.getByTestId('rv-notice')).toHaveText('Person removed.');
		const ops = (await fake(page)).roomLog.map((x: any) => x.op);
		expect(ops).toEqual(expect.arrayContaining(['joinRoom', 'resolveRejoin', 'kickFromRoom']));
		expect(calls.some((c) => c.url.includes('banUser'))).toBe(true);
		await page.getByTestId('rv-leave').click();
		await expect(page.getByTestId('rv-leave-dialog')).toContainText('End Session?');
		await expect(page.getByTestId('rv-leave-dialog')).toContainText('This will disconnect everyone.');
		await page.getByTestId('rv-leave-confirm').click();
		await expect(page.getByTestId('rv-ended')).toBeVisible();
		await expect.poll(async () => (await fake(page)).roomLog.map((x: any) => x.op)).toContain('deleteRoom');
	});
	test('being removed by the server or losing the connection ends the call', async ({ page }) => {
		await seedFake(page, base());
		await mockToken(page);
		await page.goto('/speak/room/abc23');
		await page.getByTestId('rv-join').click();
		await expect(page.getByTestId('rv-people')).toBeVisible();
		await page.evaluate(() => (window as any).__flulyLive.remove());
		await expect(page.getByTestId('rv-ended')).toHaveText('removed');
	});
	test('a ban seen in the room document also ends the LiveKit call', async ({ page }) => {
		await seedFake(page, base());
		await mockToken(page);
		await page.goto('/speak/room/abc23');
		await page.getByTestId('rv-join').click();
		await expect(page.getByTestId('rv-people')).toBeVisible();
		await page.getByTestId('rv-mic').click();
		await expect(page.getByTestId('rv-mic')).toHaveAttribute('aria-pressed', 'true');
		await page.evaluate(() => (window as any).__flulyFake.roomPatch('abc23', { bannedUserIds: ['u1'] }));
		await expect(page.getByTestId('rv-ended')).toHaveText('removed');
		expect((await live(page)).map((x) => x.op)).toContain('disconnect');
	});
	test('the host closing the room also ends the LiveKit call', async ({ page }) => {
		await seedFake(page, base());
		await mockToken(page);
		await page.goto('/speak/room/abc23');
		await page.getByTestId('rv-join').click();
		await expect(page.getByTestId('rv-people')).toBeVisible();
		await page.evaluate(() => (window as any).__flulyFake.roomPatch('abc23', null));
		await expect(page.getByTestId('rv-ended')).toHaveText('lost');
		expect((await live(page)).map((x) => x.op)).toContain('disconnect');
	});
	test('leaving the page while the join is on its way connects nothing and leaves no entry', async ({ page }) => {
		await seedFake(page, base());
		let release: () => void = () => {};
		const held = new Promise<void>((r) => (release = r));
		await page.route('https://linguaflowy.netlify.app/**', async (r) => {
			await held;
			await r.fulfill({ status: 200, json: { token: 'jwt-123' }, headers: { 'access-control-allow-origin': '*' } }).catch(() => {});
		});
		await page.goto('/speak/room/abc23');
		await page.getByTestId('rv-join').click();
		await page.evaluate(() => {
			const a = document.createElement('a');
			a.href = '/settings';
			document.body.firstElementChild!.append(a);
			a.click();
		});
		await expect(page).toHaveURL(/\/settings$/);
		release();
		await page.waitForTimeout(500);
		const ops = ((await page.evaluate(() => (window as any).__flulyLiveLog)) ?? []).map((x: any) => x.op);
		expect(ops).not.toContain('connect');
		expect((await fake(page)).roomLog.map((x: any) => x.op)).not.toContain('joinRoom');
	});
	test('a failed connection leaves the lobby with a message and takes me out of the room again', async ({ page }) => {
		await seedFake(page, base());
		await mockToken(page);
		await page.addInitScript(() => ((window as any).__flulyLiveFail = 'boom'));
		await page.goto('/speak/room/abc23');
		await page.getByTestId('rv-join').click();
		await expect(page.getByTestId('rv-problem')).toHaveText('Unable to join room.');
		await expect.poll(async () => (await fake(page)).roomLog.map((x: any) => x.op)).toContain('leaveRoom');
	});
	test('axe: lobby and live room', async ({ page }) => {
		const { default: AxeBuilder } = await import('@axe-core/playwright');
		await seedFake(page, base());
		await mockToken(page);
		await page.goto('/speak/room/abc23');
		await expect(page.getByTestId('rv-join')).toBeVisible();
		let r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
		expect(r.violations.map((v) => `${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
		await page.getByTestId('rv-join').click();
		await expect(page.getByTestId('rv-people')).toBeVisible();
		r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
		expect(r.violations.map((v) => `${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
	});
});

test.describe('/r/:roomId landing', () => {
	test('shows the code and continues in the browser', async ({ page }) => {
		await seedFake(page, base({}, null));
		await page.goto('/r/abc23');
		await expect(page.getByTestId('rl-code')).toHaveText('abc23');
		await expect(page.getByTestId('rl-app')).toHaveCount(0); // desktop: no app button
		await page.getByTestId('rl-web').click();
		await expect(page).toHaveURL(/\/speak\/room\/abc23$/);
	});
	test('on Android the app and APK buttons are offered', async ({ browser }) => {
		const ctx = await browser.newContext({ userAgent: 'Mozilla/5.0 (Linux; Android 14) Chrome/120', serviceWorkers: 'block' });
		const page = await ctx.newPage();
		await seedFake(page, base({}, null));
		await page.goto('/r/abc23');
		await expect(page.getByTestId('rl-app')).toBeVisible();
		await expect(page.getByTestId('rl-download')).toHaveAttribute('href', /Fluly-arm64-v8a-release\.apk$/);
		await ctx.close();
	});
});

test('rooms hosted by a person I blocked are not listed', async ({ page }) => {
	await seedFake(page, base({ users: { u1: { email: 'a@b.c', profile: { isPremium: false, nativeLanguage: 'en', currentLanguage: 'fr', targetLanguages: ['fr'], languageLevels: { fr: 'A1' }, displayName: 'Ana', email: 'a@b.c', doc: { blockedUsers: ['badhost'] } } } }, rooms: [room('ok1', { title: 'Friendly chat' }), room('bad1', { title: 'Blocked host room', hostId: 'badhost' })] }));
	await page.goto('/speak');
	await expect(page.getByText('Friendly chat')).toBeVisible();
	await expect(page.getByText('Blocked host room')).toHaveCount(0);
});
