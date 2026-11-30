// Notifications (screens/nofication/*, NotificationService): which types belong to Activity and System, how a document is read, the
// previews and badges, and where a tap leads (notification_navigation.dart). Pure, so it is tested without a backend.

/** activityNotificationTypes: social activity. Chats track their own reads. */
export const ACTIVITY_TYPES = ['newFollower', 'liked', 'mentioned', 'commented', 'correction'] as const;
/** The System screen and its tile: learning milestones and useful updates. */
export const SYSTEM_TYPES = ['progress', 'milestone', 'tip', 'earning', 'system'] as const;
export const NOTIFICATION_LIMIT = 50;

export type NotificationType = (typeof ACTIVITY_TYPES)[number] | (typeof SYSTEM_TYPES)[number] | 'message' | 'unknown';
const KNOWN = new Set<string>([...ACTIVITY_TYPES, ...SYSTEM_TYPES, 'message']);

export interface AppNotification {
	id: string;
	type: NotificationType;
	title: string;
	message: string;
	imageUrl: string | null;
	timestamp: Date;
	isRead: boolean;
	actionUrl: string | null;
	data: Record<string, unknown>;
}

const text = (v: unknown): string => (v === undefined || v === null ? '' : String(v));
const opt = (v: unknown): string | null => (v === undefined || v === null ? null : String(v));

/** AppNotification.fromMap: a Timestamp ({seconds}) or an ISO string; anything else is "now". `data` falls back to `metadata`. */
export function parseNotification(id: string, m: Record<string, unknown>, now = Date.now()): AppNotification {
	const ts = m.timestamp as { seconds?: unknown } | string | undefined;
	let time = now;
	if (ts && typeof ts === 'object' && typeof ts.seconds === 'number') time = ts.seconds * 1000;
	else if (typeof ts === 'string' && !Number.isNaN(Date.parse(ts))) time = Date.parse(ts);
	const raw = m.data ?? m.metadata;
	return {
		id,
		type: KNOWN.has(text(m.type)) ? (text(m.type) as NotificationType) : 'unknown',
		title: text(m.title),
		message: text(m.message),
		imageUrl: opt(m.imageUrl),
		timestamp: new Date(time),
		isRead: m.isRead === true,
		actionUrl: opt(m.actionUrl),
		data: raw && typeof raw === 'object' && !Array.isArray(raw) ? { ...(raw as Record<string, unknown>) } : {}
	};
}

const dataText = (n: AppNotification, key: string): string | null => {
	const v = n.data[key];
	return v === undefined || v === null || String(v) === '' ? null : String(v);
};
export const senderNameOf = (n: AppNotification): string | null => dataText(n, 'senderName');
export const senderPhotoOf = (n: AppNotification): string | null => dataText(n, 'senderAvatar');
export const thumbnailOf = (n: AppNotification): string | null => dataText(n, 'thumbnailUrl');

/** Only https images are drawn (a document is written by other people). */
export const safeImage = (url: string | null): string | null => (url && url.startsWith('https://') ? url : null);

/** The unread badge: 99+ above 99. */
export const badgeText = (count: number): string => (count > 99 ? '99+' : String(count));

/** The Activity tile's preview: "sender message", or the title when there is no message. Trimmed like Dart's `trim` on the sender. */
export function activityPreview(n: AppNotification): string {
	const sender = (senderNameOf(n) ?? '').trim();
	return [sender, n.message !== '' ? n.message : n.title].filter((p) => p !== '').join(' ');
}

/** The unread documents of a list that are not already being written (_markViewedAsRead). */
export const unreadIds = (items: AppNotification[], pending: ReadonlySet<string> = new Set()): string[] => items.filter((n) => !n.isRead && !pending.has(n.id)).map((n) => n.id);

export type TimeAgo = { kind: 'now' } | { kind: 'minutes' | 'hours' | 'days'; count: number } | { kind: 'date'; date: Date };

/** The Activity screen's _formatTime: just now, Nm, Nh, Nd up to a week, then a date. */
export function timeAgo(time: Date, now = Date.now()): TimeAgo {
	const ms = Math.max(0, now - time.getTime());
	const days = Math.floor(ms / 86_400_000);
	if (days > 7) return { kind: 'date', date: time };
	if (days >= 1) return { kind: 'days', count: days };
	const hours = Math.floor(ms / 3_600_000);
	if (hours >= 1) return { kind: 'hours', count: hours };
	const minutes = Math.floor(ms / 60_000);
	return minutes >= 1 ? { kind: 'minutes', count: minutes } : { kind: 'now' };
}

/**
 * openNotificationDestination: where a tap goes in the web app, or null when there is nowhere to go. Never guesses from the type
 * alone: a chat needs its chatId, a person their senderId, a post its id.
 */
export function notificationDestination(n: AppNotification): string | null {
	let path = '';
	let scheme = '';
	let host = '';
	if (n.actionUrl) {
		try {
			const u = new URL(n.actionUrl, 'https://fluly.invalid');
			scheme = u.protocol.replace(':', '');
			host = u.host;
			path = u.pathname;
		} catch {
			path = '';
		}
	}
	if (scheme === 'fluly' && host === 'podcast') {
		const episode = dataText(n, 'episodeId');
		return episode ? `/lesson/${encodeURIComponent(episode)}` : null;
	}
	if (n.type === 'message') {
		const chat = dataText(n, 'chatId');
		return chat ? `/inbox?chat=${encodeURIComponent(chat)}` : null;
	}
	if (n.type === 'newFollower') {
		const sender = dataText(n, 'senderId');
		return sender ? `/profile-details/${encodeURIComponent(sender)}` : null;
	}
	if (n.type === 'liked' || n.type === 'commented' || n.type === 'mentioned' || n.type === 'correction') {
		const post = dataText(n, 'postId') ?? dataText(n, 'contentId') ?? (path.startsWith('/post/') && path.length > 6 ? path.slice(6) : null);
		return post ? `/community/feed?post=${encodeURIComponent(post)}` : null;
	}
	if (path.startsWith('/profile/') && path !== '/profile/achievements') {
		const id = path.slice('/profile/'.length);
		return id ? `/profile-details/${encodeURIComponent(id)}` : null;
	}
	if (path === '/profile/achievements' || path.startsWith('/learn/') || path === '/progress') return '/progress';
	if (path.startsWith('/lesson/') || ['/community', '/speak', '/premium', '/leaderboard'].includes(path)) return path === '/community' ? '/community/feed' : path;
	return null;
}
