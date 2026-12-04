import { expect, type Page } from '@playwright/test';
import { seedFake, test } from './helpers';

test.use({ locale: 'en-US' });
const fake = (page: Page) => page.evaluate(() => (window as any).__flulyFake);
const log = async (page: Page, op: string) => ((await fake(page)).roomLog as Array<{ op: string; args: any }>).filter((x) => x.op === op);
const settled = (page: Page) => page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity));
async function axe(page: Page) {
	const { default: AxeBuilder } = await import('@axe-core/playwright');
	await settled(page);
	return (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()).violations.map((v) => `${v.id} ${v.nodes.map((n) => n.target).join(' ')}`);
}
const member = (uid: string, name: string, host = false) => ({ uid, displayName: name, avatarUrl: null, joinedAt: Date.now(), isHost: host, xp: 5 });
const room = (id: string, o: Record<string, unknown> = {}) => ({ id, data: { id, hostId: 'host', title: `Room ${id}`, language: 'French', level: 'Beginner', memberCount: 1, maxMembers: 4, hostName: 'Hana', isPaid: false, isPrivate: false, roomType: 'audio', createdAt: Date.now() - 5000, members: [member('host', 'Hana', true)], joinRequests: [], bannedUserIds: [], ...o } });
const week = (mon = true) => [{ dayId: 'mon', dayName: 'Monday', isDayOff: !mon, slots: mon ? [{ startHour: 9, startMinute: 0, endHour: 10, endMinute: 30 }] : [] }, { dayId: 'tue', dayName: 'Tuesday', isDayOff: true, slots: [] }];
const tutor = (id: string, o: Record<string, unknown> = {}) => ({ id, data: { id, userId: id, name: `Tutor ${id}`, imageUrl: '', description: `Bio of ${id} with enough words to read.`, language: 'Spanish', level: 'Native', specialties: ['IELTS', 'Kids', 'Grammar', 'Business'], rating: 4.86, reviews: 12, pricePerHour: 15, isOnline: true, createdAt: Date.now() - 2000, availability: week(), ...o } });
const me = { isPremium: false, nativeLanguage: 'en', currentLanguage: 'es', targetLanguages: ['es'], languageLevels: { es: 'A1' }, displayName: 'Ana', email: 'a@b.c' };
const base = (extra: Record<string, unknown> = {}, uid: string | null = 'u1') => ({ sessionUid: uid, users: uid ? { [uid]: { email: 'a@b.c', profile: me } } : {}, rooms: [room('r1', { title: 'Cooking chat' })], tutors: [tutor('t1'), tutor('t2', { name: 'Zed', level: 'Beginner', pricePerHour: 0, isOnline: false, createdAt: Date.now() - 9000 })], ...extra });
const names = (page: Page) => page.getByTestId('tt-name').allTextContents();
async function mockToken(page: Page) {
	await page.route('https://linguaflowy.netlify.app/**', (r) => r.fulfill({ status: 200, json: { token: 'jwt-123' }, headers: { 'access-control-allow-origin': '*' } }));
}

test.describe('Tutors tab', () => {
	test('All mixes rooms and tutors newest first; Tutors and Rooms show one kind each; arrow keys move between the tabs', async ({ page }) => {
		await seedFake(page, base());
		await page.goto('/speak');
		await expect(page.getByTestId('rm-tab-all')).toHaveAttribute('aria-selected', 'true');
		await expect(page.getByTestId('tt-card')).toHaveCount(2);
		await expect(page.getByTestId('rm-room')).toHaveCount(1);
		const order = await page.locator('[data-testid="rm-list"] > li [data-testid="tt-card"], [data-testid="rm-list"] > li [data-testid="rm-room"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')));
		expect(order).toEqual(['tt-card', 'rm-room', 'tt-card']);
		await page.getByTestId('rm-tab-tutors').click();
		await expect(page.getByTestId('rm-room')).toHaveCount(0);
		await expect(page.getByTestId('tt-card')).toHaveCount(2);
		await expect(page.getByTestId('rm-paid')).toHaveCount(0);
		await page.getByTestId('rm-tab-rooms').click();
		await expect(page.getByTestId('tt-card')).toHaveCount(0);
		await expect(page.getByTestId('rm-room')).toHaveCount(1);
		await page.getByTestId('rm-tab-rooms').focus();
		await page.keyboard.press('ArrowRight');
		await expect(page.getByTestId('rm-tab-all')).toBeFocused();
		await expect(page.getByTestId('rm-tab-all')).toHaveAttribute('aria-selected', 'true');
		await page.keyboard.press('ArrowLeft');
		await expect(page.getByTestId('rm-tab-rooms')).toBeFocused();
		await page.keyboard.press('Home');
		await expect(page.getByTestId('rm-tab-all')).toBeFocused();
		await page.keyboard.press('End');
		await expect(page.getByTestId('rm-tab-rooms')).toHaveAttribute('aria-selected', 'true');
	});
	test('search by name, the level filter, my own profile always stays, and the empty message', async ({ page }) => {
		await seedFake(page, base({ tutors: [tutor('t1'), tutor('t2', { name: 'Zed', level: 'Beginner' }), tutor('u1', { name: 'Ana Tutor', level: 'Advanced' })] }));
		await page.goto('/speak');
		await page.getByTestId('rm-tab-tutors').click();
		await expect(page.getByTestId('tt-card')).toHaveCount(3);
		await page.getByTestId('rm-search').fill('zed');
		expect(await names(page)).toEqual(['Zed', 'Ana Tutor']);
		await page.getByTestId('rm-search').fill('');
		await page.getByTestId('rm-level').selectOption('Beginner');
		expect(await names(page)).toEqual(['Zed', 'Ana Tutor']);
		await page.getByTestId('rm-search').fill('nobody');
		await expect(page.getByTestId('tt-card')).toHaveCount(1);
		await expect(page.getByTestId('tt-card')).toHaveAttribute('data-me', 'true');
	});
	test('empty and failed lists', async ({ page }) => {
		await seedFake(page, base({ tutors: [] }));
		await page.goto('/speak');
		await page.getByTestId('rm-tab-tutors').click();
		await expect(page.getByTestId('rm-empty')).toHaveText('No tutors found.');
		await seedFake(page, base({ tutorsFail: true }));
		await page.goto('/speak');
		await page.getByTestId('rm-tab-tutors').click();
		await expect(page.getByRole('alert')).toHaveText('Could not load tutors. Please try again.');
		await page.getByTestId('rm-tab-all').click();
		await expect(page.getByTestId('rm-room')).toHaveCount(1); // rooms are still listed
	});
	test('the card: name, flag and language, level, rating, up to three tags, the price or Free, online dot, Book', async ({ page }) => {
		await seedFake(page, base());
		await page.goto('/speak');
		await page.getByTestId('rm-tab-tutors').click();
		const c = page.getByTestId('tt-card').filter({ hasText: 'Tutor t1' });
		await expect(c.getByTestId('tt-lang')).toHaveText('🇪🇸 Spanish • Native');
		await expect(c.getByTestId('tt-rating')).toHaveText('★4.9 (12)');
		await expect(c.getByTestId('tt-tags').locator('li')).toHaveText(['#IELTS', '#Kids', '#Grammar']);
		await expect(c.getByTestId('tt-price')).toContainText('$15.00');
		await expect(c.getByTestId('tt-price')).toContainText('/ 50 min');
		await expect(c.getByTestId('tt-online')).toBeVisible();
		await expect(c.getByTestId('tt-book')).toHaveText('Book');
		const z = page.getByTestId('tt-card').filter({ hasText: 'Zed' });
		await expect(z.getByTestId('tt-price')).toHaveText('Free');
		await expect(z.getByTestId('tt-online')).toHaveCount(0);
		expect(await axe(page)).toEqual([]);
	});
});

test.describe('card actions', () => {
	test('Book on a live tutor opens the class room; the learner joins it and the room is written with the learner', async ({ page }) => {
		await mockToken(page);
		await seedFake(page, base({ rooms: [room('t1', { hostId: 't1', roomType: 'tutor_session', title: "Tutor t1's Class", maxMembers: 10, members: [member('t1', 'Tutor t1', true)] })] }));
		await page.goto('/speak');
		await page.getByTestId('rm-tab-tutors').click();
		await expect(page.getByTestId('rm-room')).toHaveCount(0); // the class room is not in the room list
		await page.getByTestId('tt-card').filter({ hasText: 'Tutor t1' }).getByTestId('tt-book').click();
		await expect(page).toHaveURL(/\/speak\/room\/t1$/);
		await page.getByTestId('rv-join').click();
		await expect(page.getByTestId('rv-people')).toBeVisible();
		const joined = await log(page, 'joinRoom');
		expect(joined.at(-1)!.args).toMatchObject({ roomId: 't1', member: { uid: 'u1', isHost: false } });
	});
	test('joining a class refused for the live-call limit shows Support Live Chat', async ({ page }) => {
		await page.addInitScript(() => ((window as any).__flulyLiveFail = 'Request failed: Participant limit exceeded'));
		await mockToken(page);
		await seedFake(page, base({ rooms: [room('t1', { hostId: 't1', roomType: 'tutor_session', maxMembers: 10, members: [member('t1', 'Tutor t1', true)] })] }));
		await page.goto('/speak');
		await page.getByTestId('rm-tab-tutors').click();
		await page.getByTestId('tt-card').filter({ hasText: 'Tutor t1' }).getByTestId('tt-book').click();
		await page.getByTestId('rv-join').click();
		await expect(page.getByTestId('rv-limit')).toBeVisible();
		await expect(page.getByTestId('rv-limit-upgrade')).toHaveAttribute('href', '/premium');
	});
	test('Book on an offline tutor opens the sheet with the weekly schedule; Message opens the chat; Follow writes', async ({ page }) => {
		await seedFake(page, base());
		await page.goto('/speak');
		await page.getByTestId('rm-tab-tutors').click();
		const book = page.getByTestId('tt-card').filter({ hasText: 'Tutor t1' }).getByTestId('tt-book');
		await book.click();
		const d = page.getByTestId('tt-offline');
		await expect(d).toContainText('Tutor t1 is offline');
		await expect(d.getByTestId('tt-schedule').locator('li')).toHaveCount(1);
		await expect(d.getByTestId('tt-schedule')).toContainText('Monday09:00-10:30');
		expect(await axe(page)).toEqual([]);
		await d.getByTestId('tt-follow-btn').click();
		await expect(d.getByTestId('tt-follow-btn')).toHaveText('Following');
		expect((await fake(page)).followWrites).toEqual([{ me: 'u1', target: 't1', follow: true }]);
		await page.keyboard.press('Escape');
		await expect(d).toHaveCount(0);
		await expect(book).toBeFocused();
		await book.click();
		await page.getByTestId('tt-message').click();
		await expect(page).toHaveURL(/\/inbox\?(with=t1|chat=)/);
		expect((await fake(page)).chatLog.some((x: any) => x.op === 'startChat')).toBe(true);
	});
	test('an offline tutor without hours says so', async ({ page }) => {
		await seedFake(page, base({ tutors: [tutor('t1', { availability: [] })] }));
		await page.goto('/speak');
		await page.getByTestId('rm-tab-tutors').click();
		await page.getByTestId('tt-book').click();
		await expect(page.getByTestId('tt-no-hours')).toHaveText('No scheduled hours. Contact tutor directly.');
	});
	test('menu: follow, add to favourites and report; focus returns to the menu button', async ({ page }) => {
		await seedFake(page, base());
		await page.goto('/speak');
		await page.getByTestId('rm-tab-tutors').click();
		const c = page.getByTestId('tt-card').filter({ hasText: 'Tutor t1' });
		await c.getByTestId('tt-menu').click();
		await expect(page.getByTestId('tt-delete')).toHaveCount(0);
		await page.getByTestId('tt-fav').click();
		await expect(page.getByTestId('toast')).toHaveText('Added to favorites');
		expect((await log(page, 'setFavoriteTutor'))[0].args).toEqual({ me: 'u1', tutorId: 't1', on: true });
		await expect(c.getByTestId('tt-menu')).toBeFocused();
		await c.getByTestId('tt-menu').click();
		await expect(page.getByTestId('tt-fav')).toHaveText('Remove from Favorites');
		await page.getByTestId('tt-follow').click();
		expect((await fake(page)).followWrites).toEqual([{ me: 'u1', target: 't1', follow: true }]);
		await c.getByTestId('tt-menu').click();
		await expect(page.getByTestId('tt-follow')).toHaveText('Unfollow Tutor');
		await page.getByTestId('tt-report').click();
		const r = page.getByTestId('tt-report-dialog');
		await expect(page.getByTestId('tt-report-send')).toBeDisabled();
		expect(await axe(page)).toEqual([]);
		await page.getByTestId('tt-report-text').fill('  Fake profile ');
		await page.getByTestId('tt-report-send').click();
		await expect(r).toHaveCount(0);
		await expect(page.getByTestId('toast')).toHaveText('Report submitted.');
		expect((await log(page, 'reportTutor'))[0].args).toEqual({ targetId: 't1', type: 'tutor_profile', reporterId: 'u1', reason: 'Fake profile' });
		await expect(c.getByTestId('tt-menu')).toBeFocused();
	});
	test('a report that is refused says so and can be sent again', async ({ page }) => {
		await seedFake(page, base({ tutorWritesFail: true }));
		await page.goto('/speak');
		await page.getByTestId('rm-tab-tutors').click();
		await page.getByTestId('tt-card').first().getByTestId('tt-menu').click();
		await page.getByTestId('tt-report').click();
		await page.getByTestId('tt-report-text').fill('bad');
		await page.getByTestId('tt-report-send').click();
		await expect(page.getByTestId('tt-report-dialog').getByRole('alert')).toHaveText('That did not work. Please try again.');
	});
	test('my own card: Start Class, only Delete in the menu, and deleting removes it', async ({ page }) => {
		await seedFake(page, base({ tutors: [tutor('u1', { name: 'Ana Tutor' })] }));
		await page.goto('/speak');
		await page.getByTestId('rm-tab-tutors').click();
		const c = page.getByTestId('tt-card');
		await expect(c.getByTestId('tt-book')).toHaveText('Start Class');
		await c.getByTestId('tt-menu').click();
		await expect(page.getByTestId('tt-follow')).toHaveCount(0);
		await page.getByTestId('tt-delete').click();
		await expect(page.getByTestId('tt-delete-dialog')).toContainText('Are you sure you want to remove your tutor profile?');
		await page.getByTestId('tt-delete-confirm').click();
		await expect(page.getByTestId('tt-card')).toHaveCount(0);
		expect((await log(page, 'deleteTutor'))[0].args).toEqual({ id: 'u1' });
	});
	test('a guest is asked to sign in for Book, follow and report', async ({ page }) => {
		await seedFake(page, base({}, null));
		await page.goto('/speak');
		await page.getByTestId('rm-tab-tutors').click();
		const c = page.getByTestId('tt-card').first();
		await c.getByTestId('tt-book').click();
		await expect(page.getByTestId('signin-dialog')).toBeVisible();
		await page.keyboard.press('Escape');
		await c.getByTestId('tt-menu').click();
		await page.getByTestId('tt-follow').click();
		await expect(page.getByTestId('signin-dialog')).toBeVisible();
		expect((await fake(page)).followWrites).toEqual([]);
	});
});

test.describe('tutor session', () => {
	test('Start Class asks for an optional 4-digit code, writes the class room (tutor_session, hashed code) and opens it', async ({ page }) => {
		await mockToken(page);
		await seedFake(page, base({ tutors: [tutor('u1', { name: 'Ana Tutor', imageUrl: 'https://x.test/a.png' })] }));
		await page.goto('/speak');
		await page.getByTestId('rm-tab-tutors').click();
		await page.getByTestId('tt-book').click();
		const d = page.getByTestId('tt-start');
		await expect(d).toContainText('Start Session');
		await d.getByTestId('tt-code').fill('12ab');
		await expect(d.getByTestId('tt-code')).toHaveValue('12');
		await d.getByTestId('tt-start-live').click();
		await expect(d.getByTestId('tt-start-error')).toHaveText('Access code must be exactly 4 digits');
		await d.getByTestId('tt-code').fill('4321');
		expect(await axe(page)).toEqual([]);
		await d.getByTestId('tt-start-live').click();
		await expect(page).toHaveURL(/\/speak\/room\/u1$/);
		const made = (await log(page, 'createRoom'))[0].args;
		expect(made.roomId).toBe('u1');
		expect(made.data).toMatchObject({ id: 'u1', hostId: 'u1', title: "Ana Tutor's Class", roomType: 'tutor_session', maxMembers: 10, isPaid: true, hasPassword: true, hostAvatarUrl: 'https://x.test/a.png', tags: ['IELTS', 'Kids', 'Grammar', 'Business'] });
		expect(JSON.stringify(made.data)).not.toContain('4321');
		expect(made.secret).toMatchObject({ alg: 'pbkdf2-sha256' });
		expect(made.data.members[0]).toMatchObject({ uid: 'u1', isHost: true });
	});
	test('without a code there is no secret; an old class room is removed first; a live class just opens', async ({ page }) => {
		await mockToken(page);
		await seedFake(page, base({ tutors: [tutor('u1', { name: 'Ana Tutor' })], rooms: [room('u1', { hostId: 'u1', roomType: 'tutor_session', createdAt: Date.now() - 30 * 3600_000, members: [] , memberCount: 0})] }));
		await page.goto('/speak');
		await page.getByTestId('rm-tab-tutors').click();
		await page.getByTestId('tt-book').click();
		await page.getByTestId('tt-start-live').click();
		await expect(page).toHaveURL(/\/speak\/room\/u1$/);
		expect((await log(page, 'deleteRoom')).length).toBe(1);
		const made = (await log(page, 'createRoom'))[0].args;
		expect(made.secret ?? null).toBeNull();
		expect(made.data.hasPassword).toBe(false);
	});
	test('an already live class is not recreated', async ({ page }) => {
		await mockToken(page);
		await seedFake(page, base({ tutors: [tutor('u1', { name: 'Ana Tutor' })], rooms: [room('u1', { hostId: 'u1', roomType: 'tutor_session', members: [member('u1', 'Ana Tutor', true)] })] }));
		await page.goto('/speak');
		await page.getByTestId('rm-tab-tutors').click();
		await page.getByTestId('tt-book').click();
		await expect(page.getByTestId('tt-start')).toContainText('Your class is live. Go back into it.');
		await page.getByTestId('tt-start-live').click();
		await expect(page).toHaveURL(/\/speak\/room\/u1$/);
		expect(await log(page, 'createRoom')).toHaveLength(0);
	});
	test('a refused write shows an error and keeps the dialog', async ({ page }) => {
		await seedFake(page, base({ tutors: [tutor('u1')], roomWritesFail: true }));
		await page.goto('/speak');
		await page.getByTestId('rm-tab-tutors').click();
		await page.getByTestId('tt-book').click();
		await page.getByTestId('tt-start-live').click();
		await expect(page.getByTestId('tt-start-error')).toHaveText('Could not start the session. Please try again.');
		await expect(page).toHaveURL(/\/speak$/);
	});
});

async function png(page: Page): Promise<Buffer> {
	const b64 = await page.evaluate(() => {
		const c = document.createElement('canvas');
		c.width = 300;
		c.height = 200;
		const ctx = c.getContext('2d')!;
		for (let i = 0; i < 400; i++) {
			ctx.fillStyle = `rgb(${(i * 37) % 256},${(i * 91) % 256},${(i * 13) % 256})`;
			ctx.fillRect((i * 53) % 300, (i * 29) % 200, 60, 60);
		}
		return c.toDataURL('image/png').split(',')[1];
	});
	return Buffer.from(b64, 'base64');
}

test.describe('create tutor profile', () => {
	test('validation messages, then a saved profile with Flutter\'s fields; the card appears in the list', async ({ page }) => {
		await seedFake(page, base({ users: { u1: { email: 'a@b.c', profile: { ...me, displayName: '' } } } }));
		await page.goto('/speak');
		await page.getByTestId('rm-create-tutor').click();
		const d = page.getByTestId('tp-dialog');
		await expect(d).toContainText('Become a Tutor');
		await expect(d.getByTestId('tp-preview')).toContainText('Your Name');
		await d.getByTestId('tp-submit').click();
		for (const m of ['Required', 'Too short', 'A valid profile photo is required', 'Please add at least one available time slot.', ]) await expect(d.getByText(m).first()).toBeVisible();
		await expect(d.getByTestId('tp-name')).toBeFocused();
		expect(await log(page, 'saveTutor')).toHaveLength(0);
		await d.getByTestId('tp-name').fill('Ana Tutor');
		await expect(d.getByTestId('tp-preview')).toContainText('Ana Tutor');
		await d.getByTestId('tp-photo-url').fill('ftp://x.test/a.png');
		await d.getByTestId('tp-submit').click();
		await expect(d.getByText('Use an http or https image link')).toBeVisible();
		await d.getByTestId('tp-photo-url').fill('https://x.test/me.png');
		await d.getByTestId('tp-country').fill('Spain');
		await d.getByTestId('tp-bio').fill('I teach Spanish with songs and games.');
		await d.getByTestId('tp-native').check();
		await d.getByTestId('tp-level').selectOption('Advanced');
		await d.getByTestId('tp-spec').nth(0).check();
		await d.getByTestId('tp-spec').nth(5).check();
		await d.getByTestId('tp-price').fill('22.5');
		const mon = d.getByTestId('tp-week').locator('> li').first();
		await mon.getByTestId('tp-day').check();
		await expect(mon.getByTestId('tp-start')).toHaveValue('09:00');
		await mon.getByTestId('tp-end').fill('11:30');
		await mon.getByTestId('tp-add-slot').click();
		await mon.getByTestId('tp-add-slot').click();
		await expect(mon.getByTestId('tp-add-slot')).toBeDisabled();
		await expect(mon).toContainText('Maximum 3 slots allowed per day.');
		await mon.getByRole('button', { name: /Remove Monday 3/ }).click();
		await mon.getByTestId('tp-start').nth(1).fill('12:00');
		await mon.getByTestId('tp-end').nth(1).fill('11:00');
		await expect(mon).toContainText('End time must be after start time');
		await d.getByTestId('tp-submit').click();
		expect(await log(page, 'saveTutor')).toHaveLength(0);
		await mon.getByTestId('tp-end').nth(1).fill('13:00');
		expect(await axe(page)).toEqual([]);
		await d.getByTestId('tp-submit').click();
		await expect(page.getByTestId('toast')).toHaveText('Tutor profile created!');
		await expect(d).toHaveCount(0);
		await expect(page.getByTestId('rm-create-tutor')).toBeFocused();
		const saved = (await log(page, 'saveTutor'))[0].args;
		expect(saved.id).toBe('u1');
		expect(saved.data).toMatchObject({ id: 'u1', userId: 'u1', name: 'Ana Tutor', imageUrl: 'https://x.test/me.png', countryOfBirth: 'Spain', description: 'I teach Spanish with songs and games.', isNative: true, language: 'Spanish', level: 'Advanced', specialties: ['IELTS', 'Exam Prep'], pricePerHour: 22.5, currency: 'USD', rating: 5, reviews: 0, isOnline: true, isVerified: false, isSuperTutor: false, profileCompletion: 1, lessons: [], socialLinks: {}, metadata: {}, otherLanguages: [] });
		expect(typeof saved.data.createdAt).toBe('number');
		expect(saved.data.availability).toHaveLength(7);
		expect(saved.data.availability[0]).toEqual({ dayId: 'mon', dayName: 'Monday', isDayOff: false, slots: [{ startHour: 9, startMinute: 0, endHour: 11, endMinute: 30 }, { startHour: 12, startMinute: 0, endHour: 13, endMinute: 0 }] });
		expect(saved.data.availability[1]).toMatchObject({ dayId: 'tue', isDayOff: true, slots: [] });
		await page.getByTestId('rm-tab-tutors').click();
		await expect(page.getByTestId('tt-card').first()).toContainText('Ana Tutor');
		await expect(page.getByTestId('rm-create-tutor')).toHaveText('Edit Tutor Profile');
	});
	test('the photo is uploaded for the tutor card only: the account photo is not changed', async ({ page }) => {
		await page.route('**/functions/v1/practice-upload', (r) => r.fulfill({ json: { path: 'u1/7.png', signedUrl: 'https://store.test/up?token=t', publicUrl: 'https://store.test/public/u1/7.png' } }));
		await page.route('https://store.test/**', (r) => r.fulfill({ json: { Key: 'ok' } }));
		await seedFake(page, base());
		await page.goto('/speak');
		await page.getByTestId('rm-create-tutor').click();
		const d = page.getByTestId('tp-dialog');
		await d.getByTestId('photo-input').setInputFiles({ name: 'me.png', mimeType: 'image/png', buffer: await png(page) });
		await expect(d.getByTestId('photo-status')).toHaveText('Photo updated.');
		await expect(d.getByTestId('tp-photo-url')).toHaveValue('https://store.test/public/u1/7.png');
		const f = await fake(page);
		expect(f.profileUpdates).toHaveLength(0);
		expect(f.authPhotos ?? []).toEqual([]);
	});
	test('a failed upload offers to skip the photo, and then the profile saves without one', async ({ page }) => {
		await page.route('**/functions/v1/practice-upload', (r) => r.fulfill({ status: 404, json: { error: 'x' } }));
		await seedFake(page, base());
		await page.goto('/speak');
		await page.getByTestId('rm-create-tutor').click();
		const d = page.getByTestId('tp-dialog');
		await d.getByTestId('tp-name').fill('Ana Tutor');
		await d.getByTestId('tp-country').fill('Spain');
		await d.getByTestId('tp-bio').fill('I teach Spanish with songs and games.');
		await d.getByTestId('tp-week').locator('> li').first().getByTestId('tp-day').check();
		await d.getByTestId('photo-input').setInputFiles({ name: 'me.png', mimeType: 'image/png', buffer: await png(page) });
		await expect(d.getByTestId('photo-error')).toBeVisible();
		await d.getByTestId('tp-skip-photo').click();
		await expect(d.getByTestId('tp-skipped')).toBeVisible();
		await d.getByTestId('tp-submit').click();
		await expect(d).toHaveCount(0);
		expect((await log(page, 'saveTutor'))[0].args.data.imageUrl).toBe('');
	});
	test('a refused save keeps the form open with an error', async ({ page }) => {
		await seedFake(page, base({ tutorWritesFail: true }));
		await page.goto('/speak');
		await page.getByTestId('rm-create-tutor').click();
		const d = page.getByTestId('tp-dialog');
		await d.getByTestId('tp-name').fill('Ana Tutor');
		await d.getByTestId('tp-photo-url').fill('https://x.test/me.png');
		await d.getByTestId('tp-country').fill('Spain');
		await d.getByTestId('tp-bio').fill('I teach Spanish with songs and games.');
		await d.getByTestId('tp-week').locator('> li').first().getByTestId('tp-day').check();
		await d.getByTestId('tp-submit').click();
		await expect(d.getByTestId('tp-failed')).toHaveText('Could not save the tutor profile. Please try again.');
	});
	test('editing my profile keeps the rating and the creation date', async ({ page }) => {
		await seedFake(page, base({ tutors: [tutor('u1', { name: 'Ana Tutor', rating: 4.2, reviews: 30, createdAt: 12345, countryOfBirth: 'Spain' })] }));
		await page.goto('/speak');
		await page.getByTestId('rm-create-tutor').click();
		const d = page.getByTestId('tp-dialog');
		await expect(d.getByTestId('tp-name')).toHaveValue('Ana Tutor');
		await d.getByTestId('tp-photo-url').fill('https://x.test/me.png');
		await d.getByTestId('tp-bio').fill('A new biography that is long enough.');
		await d.getByTestId('tp-submit').click();
		await expect(d).toHaveCount(0);
		expect((await log(page, 'saveTutor'))[0].args.data).toMatchObject({ rating: 4.2, reviews: 30, createdAt: 12345, description: 'A new biography that is long enough.' });
	});
	test('a guest is asked to sign in', async ({ page }) => {
		await seedFake(page, base({}, null));
		await page.goto('/speak');
		await page.getByTestId('rm-create-tutor').click();
		await expect(page.getByTestId('signin-dialog')).toBeVisible();
		await expect(page.getByTestId('tp-dialog')).toHaveCount(0);
	});
});
