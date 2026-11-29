// StreakTracker._logReminderEvent: users/{uid}/streakEvents/reminder_{sent|opened}_{date}_{n} written by the owner under the real rules.
import { describe, expect, it } from 'vitest';
import { adminGet, adminList, backend, signedInUser } from './helpers';

describe('daily reminder events', () => {
	it('the owner writes sent and opened with a server timestamp; the same id is overwritten, never duplicated', async () => {
		const b = await backend();
		const { uid } = await signedInUser('rem');
		await b.logStreakReminderEvent(uid, 'reminder_sent_2026-03-10_1', { eventType: 'streak_reminder_sent', localDate: '2026-03-10', ordinal: 1, timeZoneId: 'UTC' });
		await b.logStreakReminderEvent(uid, 'reminder_opened_2026-03-10_1', { eventType: 'streak_reminder_opened', localDate: '2026-03-10', ordinal: 1, timeZoneId: 'UTC' });
		await b.logStreakReminderEvent(uid, 'reminder_sent_2026-03-10_1', { eventType: 'streak_reminder_sent', localDate: '2026-03-10', ordinal: 1, timeZoneId: 'UTC' });
		expect((await adminList(`users/${uid}/streakEvents`)).sort()).toEqual(['reminder_opened_2026-03-10_1', 'reminder_sent_2026-03-10_1']);
		const sent = await adminGet(`users/${uid}/streakEvents/reminder_sent_2026-03-10_1`);
		expect(sent).toMatchObject({ eventType: 'streak_reminder_sent', localDate: '2026-03-10', ordinal: 1, timeZoneId: 'UTC' });
		expect(sent?.createdAt).toBeTruthy();
	});

	it('another person cannot write into this one, and a refusal does not throw', async () => {
		const b = await backend();
		const { uid } = await signedInUser('rem-a');
		await signedInUser('rem-b');
		await expect(b.logStreakReminderEvent(uid, 'reminder_sent_2026-03-10_1', { eventType: 'streak_reminder_sent' })).resolves.toBeUndefined();
		expect(await adminGet(`users/${uid}/streakEvents/reminder_sent_2026-03-10_1`)).toBeNull();
	});
});
