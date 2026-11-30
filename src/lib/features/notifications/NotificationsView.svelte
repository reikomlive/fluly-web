<script lang="ts">
	// ActivityNotificationsScreen and SystemNotificationsScreen: the last 50 notifications of the group, newest first. Activity marks what is
	// shown as read; System marks one when it is tapped. A tap opens what the notification describes (notificationDestination).
	import { goto } from '$app/navigation';
	import {
		ACTIVITY_TYPES,
		NOTIFICATION_LIMIT,
		SYSTEM_TYPES,
		notificationDestination,
		parseNotification,
		safeImage,
		senderNameOf,
		senderPhotoOf,
		thumbnailOf,
		timeAgo,
		unreadIds,
		type AppNotification
	} from '$lib/domain/notifications';
	import { getBackend } from '$lib/firebase/backend';
	import { i18n } from '$lib/state/i18n.svelte';
	import { session } from '$lib/state/session.svelte';
	import Button from '$lib/ui/Button.svelte';
	import SignInDialog from '../auth/SignInDialog.svelte';

	let { kind }: { kind: 'activity' | 'system' } = $props();
	const t = i18n.t;
	const types = $derived<string[]>(kind === 'activity' ? [...ACTIVITY_TYPES] : [...SYSTEM_TYPES]);
	const me = $derived(session.status === 'signed-in' ? (session.user?.uid ?? '') : '');

	let items = $state.raw<AppNotification[]>([]);
	let status = $state<'loading' | 'ready' | 'error'>('loading');
	let readError = $state(false);
	let signIn = $state(false);
	const pending = new Set<string>();

	$effect(() => {
		const uid = me;
		const watched = types;
		if (!uid) return;
		status = 'loading';
		let stop = () => {};
		let off = false;
		void getBackend().then((b) => {
			if (off) return;
			stop = b.watchNotifications(
				uid,
				watched,
				NOTIFICATION_LIMIT,
				(docs) => {
					items = docs.map((d) => parseNotification(d.id, d.data));
					status = 'ready';
					if (kind === 'activity') void markViewed(uid, items);
				},
				() => (status = 'error')
			);
		});
		return () => {
			off = true;
			stop();
		};
	});

	/** _markViewedAsRead: everything unread on screen, once, in one batch; a failure offers Retry. */
	async function markViewed(uid: string, list: AppNotification[]) {
		const ids = unreadIds(list, pending);
		if (ids.length === 0) return;
		for (const id of ids) pending.add(id);
		readError = false;
		try {
			await (await getBackend()).markNotificationsRead(uid, ids);
		} catch {
			readError = true;
		} finally {
			for (const id of ids) pending.delete(id);
		}
	}

	async function open(n: AppNotification) {
		if (!n.isRead && me) {
			try {
				await (await getBackend()).markNotificationsRead(me, [n.id]);
			} catch {
				// the destination still opens, as in Flutter
			}
		}
	}
	const go = (n: AppNotification) => {
		void open(n);
		const to = notificationDestination(n);
		if (to) void goto(to);
	};

	const when = (n: AppNotification) => {
		const a = timeAgo(n.timestamp);
		if (a.kind === 'now') return t('Just now');
		if (a.kind === 'date') return a.date.toLocaleDateString(undefined, { day: 'numeric', month: 'numeric' });
		if (a.kind === 'minutes') return t('{count}m ago', { count: a.count });
		if (a.kind === 'hours') return t('{count}h ago', { count: a.count });
		return t('{count}d ago', { count: a.count });
	};
	// The icon of a system notification (SystemNotificationTile) and the small type badge of an activity (_ActivityTile).
	const ICONS = {
		podcast: 'M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zm7 8a7 7 0 0 1-14 0m7 7v3',
		milestone: 'M8 21h8m-4-4v4M7 4h10v5a5 5 0 0 1-10 0zM7 6H4v1a3 3 0 0 0 3 3m10-4h3v1a3 3 0 0 1-3 3',
		earning: 'M12 3v18m4-14H10a3 3 0 0 0 0 6h4a3 3 0 0 1 0 6H8',
		tip: 'M9 18h6m-5 3h4M12 3a6 6 0 0 0-4 10.5c.7.7 1 1.5 1 2.5h6c0-1 .3-1.8 1-2.5A6 6 0 0 0 12 3z',
		progress: 'M3 17l6-6 4 4 8-8M15 7h6v6',
		info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zm0-10v5m0-8.5v.01',
		liked: 'M12 21s-7-4.4-9.3-9A5.4 5.4 0 0 1 12 6a5.4 5.4 0 0 1 9.3 6c-2.3 4.6-9.3 9-9.3 9z',
		commented: 'M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z',
		newFollower: 'M15 19a5 5 0 0 0-10 0m5-7a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zm9 0v6m3-3h-6',
		mentioned: 'M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0zm0 0v1.5a2.5 2.5 0 0 0 5 0V12a9 9 0 1 0-3.5 7.1',
		correction: 'M4 20h4L19 9l-4-4L4 16z'
	} as const;
	const systemIcon = (n: AppNotification): keyof typeof ICONS => (n.data.contentType === 'podcast' ? 'podcast' : n.type === 'milestone' ? 'milestone' : n.type === 'earning' ? 'earning' : n.type === 'tip' ? 'tip' : n.type === 'progress' ? 'progress' : 'info');
	const activityIcon = (n: AppNotification): keyof typeof ICONS => (n.type === 'liked' || n.type === 'commented' || n.type === 'newFollower' || n.type === 'mentioned' || n.type === 'correction' ? n.type : 'info');
	const title = $derived(kind === 'activity' ? t('Activity') : t('Learning & app updates'));
</script>

<section class="nv" aria-labelledby="nv-h">
	<header>
		<a class="back" href="/inbox" data-testid="notif-back"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 6-6 6 6 6" /></svg>{t('Inbox')}</a>
		<h1 id="nv-h" data-testid="notif-title">{title}</h1>
	</header>
	{#if session.status === 'guest'}
		<p class="muted" data-testid="notif-guest">{t('Sign in to see your notifications.')}</p>
		<div><Button variant="primary" onclick={() => (signIn = true)}>{t('Sign in')}</Button></div>
	{:else if !me || status === 'loading'}
		<p class="muted" role="status">{t('Loading...')}</p>
	{:else if status === 'error'}
		<p class="muted" role="alert" data-testid="notif-error">{kind === 'activity' ? t('Could not load activity.') : t('Could not load updates.')}</p>
	{:else}
		{#if readError}
			<p class="warn" role="alert" data-testid="notif-read-error">
				<span>{t('Could not mark activity as read.')}</span>
				<Button variant="quiet" onclick={() => markViewed(me, items)} data-testid="notif-retry">{t('Retry')}</Button>
			</p>
		{/if}
		{#if items.length === 0}
			<p class="empty" data-testid="notif-empty">{kind === 'activity' ? t('Activity from people will show up here.') : t('No system updates yet.')}</p>
		{:else}
			<ul class="list" data-testid="notif-list">
				{#each items as n (n.id)}
					{@const to = notificationDestination(n)}
					{@const thumb = safeImage(thumbnailOf(n))}
					{@const photo = safeImage(senderPhotoOf(n))}
					{@const icon = kind === 'activity' ? activityIcon(n) : systemIcon(n)}
					<li>
						{#if to}
							<a class="row" class:unread={!n.isRead} href={to} onclick={() => void open(n)} data-testid="notif-item" data-unread={!n.isRead} data-type={n.type}>
								{@render content(n, icon, photo, thumb)}
							</a>
						{:else}
							<button type="button" class="row" class:unread={!n.isRead} onclick={() => go(n)} data-testid="notif-item" data-unread={!n.isRead} data-type={n.type}>
								{@render content(n, icon, photo, thumb)}
							</button>
						{/if}
					</li>
				{/each}
			</ul>
		{/if}
	{/if}
</section>
{#if signIn}<SignInDialog onclose={() => (signIn = false)} />{/if}

{#snippet content(n: AppNotification, icon: keyof typeof ICONS, photo: string | null, thumb: string | null)}
	{#if kind === 'activity'}
		<span class="avatar">
			{#if photo}<img src={photo} alt="" width="48" height="48" loading="lazy" referrerpolicy="no-referrer" />{:else}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm-8 9a8 8 0 0 1 16 0" /></svg>{/if}
			<span class="kind k-{n.type}" aria-hidden="true"><svg viewBox="0 0 24 24"><path d={ICONS[icon]} /></svg></span>
		</span>
		<span class="text">
			<span class="line"><b>{senderNameOf(n) ?? t('Someone')}</b> {n.message}</span>
			<time datetime={n.timestamp.toISOString()}>{when(n)}</time>
		</span>
	{:else}
		<span class="sys k-{n.type}" aria-hidden="true"><svg viewBox="0 0 24 24"><path d={ICONS[icon]} /></svg></span>
		<span class="text">
			<b class="ttl">{n.title !== '' ? n.title : t('System Update')}</b>
			{#if n.message !== ''}<span class="line muted">{n.message}</span>{/if}
			<time datetime={n.timestamp.toISOString()}>{when(n)}</time>
		</span>
	{/if}
	{#if thumb}<img class="thumb" src={thumb} alt="" width="48" height="48" loading="lazy" referrerpolicy="no-referrer" />{/if}
	{#if !n.isRead}<span class="dot" data-testid="notif-dot"><span class="sr">{t('Unread')}</span></span>{/if}
{/snippet}

<style>
	.nv {
		display: grid;
		align-content: start;
		gap: var(--space-4);
		max-inline-size: 40rem;
		margin-inline: auto;
		padding: var(--space-4);
	}
	header {
		display: grid;
		gap: var(--space-2);
	}
	h1,
	p {
		margin: 0;
	}
	.back {
		display: inline-flex;
		align-items: center;
		gap: var(--space-1);
		inline-size: fit-content;
		min-block-size: 2.75rem;
		color: var(--c-link);
		font-weight: 600;
		text-decoration: none;
	}
	.back:hover {
		text-decoration: underline;
	}
	svg {
		inline-size: 1.25rem;
		block-size: 1.25rem;
		flex: none;
		fill: none;
		stroke: currentColor;
		stroke-width: 2;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	:dir(rtl) .back svg {
		transform: scaleX(-1);
	}
	.muted {
		color: var(--c-muted);
	}
	.empty {
		padding: var(--space-8) var(--space-4);
		color: var(--c-muted);
		text-align: center;
		background: var(--c-surface);
		border: 1px dashed var(--c-border-strong);
		border-radius: var(--radius-lg);
	}
	.warn {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2);
		padding: var(--space-2) var(--space-3);
		background: var(--c-gold-soft);
		border-radius: var(--radius);
	}
	.list {
		display: grid;
		gap: var(--space-2);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.row {
		position: relative;
		display: flex;
		align-items: center;
		gap: var(--space-3);
		inline-size: 100%;
		box-sizing: border-box;
		min-block-size: 4rem;
		padding: var(--space-3);
		font: inherit;
		color: inherit;
		text-align: start;
		text-decoration: none;
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
		box-shadow: var(--c-shadow);
		cursor: pointer;
		transition:
			box-shadow var(--duration-base) var(--ease-out),
			border-color var(--duration-fast) var(--ease-out),
			transform var(--duration-fast) var(--ease-out);
	}
	.row:hover {
		border-color: var(--c-border-strong);
		box-shadow: var(--c-shadow-hover);
		transform: translateY(-1px);
	}
	.row:focus-visible {
		outline: 2px solid var(--c-focus);
		outline-offset: 2px;
	}
	.row.unread {
		background: var(--c-accent-soft);
		border-color: var(--c-border-strong);
	}
	.avatar {
		position: relative;
		display: grid;
		place-items: center;
		flex: none;
		inline-size: 3rem;
		block-size: 3rem;
		color: var(--c-muted);
		background: var(--c-border);
		border-radius: 50%;
	}
	.avatar > img {
		inline-size: 100%;
		block-size: 100%;
		object-fit: cover;
		border-radius: 50%;
	}
	.kind {
		position: absolute;
		inset-block-end: -0.2rem;
		inset-inline-end: -0.2rem;
		display: grid;
		place-items: center;
		inline-size: 1.25rem;
		block-size: 1.25rem;
		color: #fff;
		background: #4b5563;
		border: 2px solid var(--c-surface);
		border-radius: 50%;
	}
	.kind svg {
		inline-size: 0.6rem;
		block-size: 0.6rem;
		stroke-width: 2.6;
	}
	.k-liked {
		background: #be185d;
	}
	.k-commented {
		background: #1d4ed8;
	}
	.k-newFollower {
		background: #15803d;
	}
	.k-mentioned {
		background: #b45309;
	}
	.sys {
		display: grid;
		place-items: center;
		flex: none;
		inline-size: 2.75rem;
		block-size: 2.75rem;
		border-radius: 50%;
		color: #fff;
		background: #4b5563;
	}
	.sys.k-milestone {
		background: #b45309;
	}
	.sys.k-earning {
		background: #15803d;
	}
	.sys.k-tip {
		background: #7e22ce;
	}
	.sys.k-progress {
		background: #1d4ed8;
	}
	.text {
		display: grid;
		flex: 1;
		gap: 0.15rem;
		min-inline-size: 0;
	}
	.line {
		overflow-wrap: anywhere;
		display: -webkit-box;
		-webkit-line-clamp: 3;
		line-clamp: 3;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}
	.unread .ttl {
		font-weight: 800;
	}
	time {
		color: var(--c-muted);
		font-size: 0.8125rem;
	}
	.thumb {
		flex: none;
		inline-size: 3rem;
		block-size: 3rem;
		object-fit: cover;
		border-radius: var(--radius-sm);
	}
	.dot {
		flex: none;
		inline-size: 0.6rem;
		block-size: 0.6rem;
		background: var(--c-accent);
		border-radius: 50%;
	}
	.sr {
		position: absolute;
		inline-size: 1px;
		block-size: 1px;
		overflow: hidden;
		clip-path: inset(50%);
	}
	@media (prefers-reduced-motion: reduce) {
		.row {
			transition: none;
		}
		.row:hover {
			transform: none;
		}
	}
</style>
