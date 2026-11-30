<script lang="ts">
	// InboxNotificationTiles: the Activity and System entries at the top of the Inbox list, each with its unread badge. Activity previews the
	// latest activity (read ones too, so the preview stays after viewing it); System says how many updates are new.
	import { ACTIVITY_TYPES, SYSTEM_TYPES, activityPreview, badgeText, parseNotification } from '$lib/domain/notifications';
	import { getBackend } from '$lib/firebase/backend';
	import { i18n } from '$lib/state/i18n.svelte';

	let { uid }: { uid: string } = $props();
	const t = i18n.t;
	let activityUnread = $state(0);
	let systemUnread = $state(0);
	let latest = $state<string | null>(null);
	let activity = $state<'loading' | 'ready' | 'error'>('loading');

	$effect(() => {
		const me = uid;
		let off = false;
		const stops: Array<() => void> = [];
		activity = 'loading';
		latest = null;
		activityUnread = 0;
		systemUnread = 0;
		void getBackend().then((b) => {
			if (off) return;
			stops.push(
				b.watchUnreadNotificationCount(me, [...ACTIVITY_TYPES], (n) => (activityUnread = n)),
				b.watchUnreadNotificationCount(me, [...SYSTEM_TYPES], (n) => (systemUnread = n)),
				b.watchNotifications(
					me,
					[...ACTIVITY_TYPES],
					1,
					(docs) => {
						latest = docs[0] ? activityPreview(parseNotification(docs[0].id, docs[0].data)) : null;
						activity = 'ready';
					},
					() => (activity = 'error')
				)
			);
		});
		return () => {
			off = true;
			for (const stop of stops) stop();
		};
	});

	const activityText = $derived(activity === 'error' ? t('Could not load activity.') : activity === 'loading' ? t('Loading activity...') : (latest ?? t('No activity yet')));
	const systemText = $derived(systemUnread === 0 ? t('No new updates') : systemUnread === 1 ? t('{count} new update', { count: 1 }) : t('{count} new updates', { count: systemUnread >= 100 ? '99+' : systemUnread }));
</script>

<ul class="tiles" data-testid="notif-tiles">
	<li>
		<a class="tile" class:unread={activityUnread > 0} href="/notifications/activity" data-testid="notif-activity">
			<span class="icon blue" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M4 20V10m6 10V4m6 16v-7m4 7H2" /></svg></span>
			<span class="meta"><b>{t('Activity')}</b><span class="sub" data-testid="notif-activity-preview">{activityText}</span></span>
			{#if activityUnread > 0}<span class="badge blue" data-testid="notif-activity-badge"><span class="sr">{t('Unread')}: </span>{badgeText(activityUnread)}</span>{:else}<svg class="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>{/if}
		</a>
	</li>
	<li>
		<a class="tile" class:unread={systemUnread > 0} href="/notifications/system" data-testid="notif-system">
			<span class="icon pink" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M6 8a6 6 0 1 1 12 0c0 7 3 8 3 8H3s3-1 3-8m5 12a2 2 0 0 0 2 0" /></svg></span>
			<span class="meta"><b>{t('System Notifications')}</b><span class="sub" data-testid="notif-system-preview">{systemText}</span></span>
			{#if systemUnread > 0}<span class="badge pink" data-testid="notif-system-badge"><span class="sr">{t('Unread')}: </span>{badgeText(systemUnread)}</span>{:else}<svg class="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>{/if}
		</a>
	</li>
</ul>

<style>
	.tiles {
		display: grid;
		gap: var(--space-2);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.tile {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		min-block-size: 3.75rem;
		padding: var(--space-2) var(--space-3);
		color: inherit;
		text-decoration: none;
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
		box-shadow: var(--c-shadow);
		transition:
			box-shadow var(--duration-base) var(--ease-out),
			border-color var(--duration-fast) var(--ease-out),
			transform var(--duration-fast) var(--ease-out);
	}
	.tile:hover {
		border-color: var(--c-border-strong);
		box-shadow: var(--c-shadow-hover);
		transform: translateY(-1px);
	}
	.tile:focus-visible {
		outline: 2px solid var(--c-focus);
		outline-offset: 2px;
	}
	.icon {
		display: grid;
		place-items: center;
		flex: none;
		inline-size: 2.75rem;
		block-size: 2.75rem;
		color: #fff;
		border-radius: 50%;
	}
	.icon.blue {
		background: linear-gradient(135deg, #2563eb, #3b82f6);
	}
	.icon.pink {
		background: linear-gradient(135deg, #be185d, #ec4899);
	}
	svg {
		inline-size: 1.375rem;
		block-size: 1.375rem;
		fill: none;
		stroke: currentColor;
		stroke-width: 2;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	.chev {
		flex: none;
		color: var(--c-muted);
	}
	:dir(rtl) .chev {
		transform: scaleX(-1);
	}
	.meta {
		display: grid;
		flex: 1;
		min-inline-size: 0;
	}
	.meta b,
	.sub {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.sub {
		color: var(--c-muted);
		font-size: 0.875rem;
	}
	.unread .sub {
		color: var(--c-link);
		font-weight: 600;
	}
	.badge {
		flex: none;
		min-inline-size: 1.5rem;
		padding: 0.15rem 0.45rem;
		font-size: 0.75rem;
		font-weight: 800;
		line-height: 1.3;
		text-align: center;
		color: #fff;
		border-radius: 999px;
	}
	.badge.blue {
		background: #1d4ed8;
	}
	.badge.pink {
		background: #be185d;
	}
	.sr {
		position: absolute;
		inline-size: 1px;
		block-size: 1px;
		overflow: hidden;
		clip-path: inset(50%);
	}
	@media (prefers-reduced-motion: reduce) {
		.tile {
			transition: none;
		}
		.tile:hover {
			transform: none;
		}
	}
</style>
