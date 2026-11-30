import { describe, expect, it } from 'vitest';
import { ACTIVITY_TYPES, SYSTEM_TYPES, activityPreview, badgeText, notificationDestination, parseNotification, safeImage, timeAgo, unreadIds } from '../../src/lib/domain/notifications';

const n = (m: Record<string, unknown>, id = 'n1') => parseNotification(id, m, Date.UTC(2026, 10, 30, 12));

describe('types', () => {
	it('activity and system are the Flutter lists, disjoint, and chats are in neither', () => {
		expect([...ACTIVITY_TYPES]).toEqual(['newFollower', 'liked', 'mentioned', 'commented', 'correction']);
		expect([...SYSTEM_TYPES]).toEqual(['progress', 'milestone', 'tip', 'earning', 'system']);
		expect(ACTIVITY_TYPES.some((t) => (SYSTEM_TYPES as readonly string[]).includes(t))).toBe(false);
		expect([...ACTIVITY_TYPES, ...SYSTEM_TYPES]).not.toContain('message');
	});
});

describe('parseNotification', () => {
	it('reads a Timestamp, an ISO string or falls back to now; unknown types become unknown; data falls back to metadata', () => {
		expect(n({ type: 'liked', timestamp: { seconds: 1000, nanoseconds: 0 } }).timestamp.getTime()).toBe(1_000_000);
		expect(n({ timestamp: '2026-01-01T00:00:00Z' }).timestamp.toISOString()).toBe('2026-01-01T00:00:00.000Z');
		expect(n({}).timestamp.getTime()).toBe(Date.UTC(2026, 10, 30, 12));
		expect(n({ type: 'weird' }).type).toBe('unknown');
		expect(n({ type: 'tip', metadata: { a: 1 } }).data).toEqual({ a: 1 });
		expect(n({ type: 'tip', data: { b: 2 }, metadata: { a: 1 } }).data).toEqual({ b: 2 });
		expect(n({ data: [1] }).data).toEqual({});
	});
	it('isRead is true only for true; text fields default to empty', () => {
		expect(n({ isRead: true }).isRead).toBe(true);
		expect(n({ isRead: 'yes' }).isRead).toBe(false);
		expect(n({})).toMatchObject({ title: '', message: '', imageUrl: null, actionUrl: null, isRead: false });
	});
});

describe('previews and badges', () => {
	it('the badge shows 99+ above 99', () => {
		expect([0, 5, 99, 100, 101].map(badgeText)).toEqual(['0', '5', '99', '99+', '99+']);
	});
	it('the activity preview is the sender and the message, or the title when there is no message', () => {
		expect(activityPreview(n({ type: 'liked', title: 'New Like', message: 'liked your post', data: { senderName: '  Bea ' } }))).toBe('Bea liked your post');
		expect(activityPreview(n({ type: 'liked', title: 'New Like', message: '' }))).toBe('New Like');
		expect(activityPreview(n({ type: 'liked', message: 'liked your post', data: { senderName: '   ' } }))).toBe('liked your post');
	});
	it('only https images are drawn', () => {
		expect(safeImage('https://x/y.png')).toBe('https://x/y.png');
		expect(safeImage('http://x/y.png')).toBeNull();
		expect(safeImage('javascript:alert(1)')).toBeNull();
		expect(safeImage(null)).toBeNull();
	});
	it('time ago: just now, minutes, hours, days up to a week, then a date', () => {
		const now = Date.UTC(2026, 10, 30, 12);
		const at = (ms: number) => new Date(now - ms);
		expect(timeAgo(at(20_000), now)).toEqual({ kind: 'now' });
		expect(timeAgo(at(5 * 60_000), now)).toEqual({ kind: 'minutes', count: 5 });
		expect(timeAgo(at(3 * 3_600_000), now)).toEqual({ kind: 'hours', count: 3 });
		expect(timeAgo(at(2 * 86_400_000 + 5), now)).toEqual({ kind: 'days', count: 2 });
		expect(timeAgo(at(7 * 86_400_000), now)).toEqual({ kind: 'days', count: 7 });
		expect(timeAgo(at(8 * 86_400_000), now).kind).toBe('date');
		expect(timeAgo(new Date(now + 5000), now)).toEqual({ kind: 'now' }); // a clock a little ahead
	});
});

describe('unreadIds', () => {
	it('lists unread notifications that are not already being written', () => {
		const items = [n({ isRead: false }, 'a'), n({ isRead: true }, 'b'), n({}, 'c')];
		expect(unreadIds(items)).toEqual(['a', 'c']);
		expect(unreadIds(items, new Set(['a']))).toEqual(['c']);
	});
});

describe('where a tap goes', () => {
	it('a message opens its chat, and needs the chatId', () => {
		expect(notificationDestination(n({ type: 'message', data: { chatId: 'a_b' } }))).toBe('/inbox?chat=a_b');
		expect(notificationDestination(n({ type: 'message', data: {} }))).toBeNull();
	});
	it('a new follower opens the follower profile', () => {
		expect(notificationDestination(n({ type: 'newFollower', data: { senderId: 'u9' } }))).toBe('/profile-details/u9');
		expect(notificationDestination(n({ type: 'newFollower', actionUrl: '/profile/u9' }))).toBeNull(); // Flutter uses senderId, not the path, for this type
	});
	it('likes, comments, mentions and corrections open the post: postId, contentId or /post/<id>', () => {
		for (const type of ['liked', 'commented', 'mentioned', 'correction']) {
			expect(notificationDestination(n({ type, data: { postId: 'p1' } }))).toBe('/community/feed?post=p1');
			expect(notificationDestination(n({ type, data: { contentId: 'p2' } }))).toBe('/community/feed?post=p2');
			expect(notificationDestination(n({ type, actionUrl: '/post/p3' }))).toBe('/community/feed?post=p3');
		}
		expect(notificationDestination(n({ type: 'liked', actionUrl: '/post/' }))).toBeNull();
		expect(notificationDestination(n({ type: 'liked' }))).toBeNull();
	});
	it('system updates follow their action path: profile, progress, lesson, community, speak, premium, leaderboard', () => {
		expect(notificationDestination(n({ type: 'tip', actionUrl: '/profile/u7' }))).toBe('/profile-details/u7');
		expect(notificationDestination(n({ type: 'milestone', actionUrl: '/profile/achievements' }))).toBe('/progress');
		expect(notificationDestination(n({ type: 'progress', actionUrl: '/progress' }))).toBe('/progress');
		expect(notificationDestination(n({ type: 'tip', actionUrl: '/learn/fr' }))).toBe('/progress');
		expect(notificationDestination(n({ type: 'tip', actionUrl: '/lesson/abc' }))).toBe('/lesson/abc');
		expect(notificationDestination(n({ type: 'tip', actionUrl: '/community' }))).toBe('/community/feed');
		for (const p of ['/speak', '/premium', '/leaderboard']) expect(notificationDestination(n({ type: 'system', actionUrl: p }))).toBe(p);
	});
	it('nothing happens for no action, an unknown path or an external link', () => {
		expect(notificationDestination(n({ type: 'system' }))).toBeNull();
		expect(notificationDestination(n({ type: 'system', actionUrl: '/admin' }))).toBeNull();
		expect(notificationDestination(n({ type: 'system', actionUrl: 'https://evil.example/premium' }))).toBe('/premium'); // only the path is used, never the host
	});
	it('a podcast link opens the episode lesson', () => {
		expect(notificationDestination(n({ type: 'tip', actionUrl: 'fluly://podcast/ep', data: { episodeId: 'ep9' } }))).toBe('/lesson/ep9');
		expect(notificationDestination(n({ type: 'tip', actionUrl: 'fluly://podcast/ep' }))).toBeNull();
	});
	it('ids are encoded', () => {
		expect(notificationDestination(n({ type: 'newFollower', data: { senderId: 'a/b?c' } }))).toBe('/profile-details/a%2Fb%3Fc');
	});
});
