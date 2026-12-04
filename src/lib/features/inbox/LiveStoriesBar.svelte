<script lang="ts">
	// LiveStoriesBar: "Go live to talk", then the active rooms of people I follow (starred) and then the others, without my own rooms and blocked hosts.
	// Opening a room goes through the room page, which does the ban, password and capacity checks (Flutter's _joinRoom does them inline).
	import { parseRoom, type ChatRoom } from '$lib/domain/rooms';
	import { getBackend } from '$lib/firebase/backend';
	import { i18n } from '$lib/state/i18n.svelte';
	import { session } from '$lib/state/session.svelte';

	const t = i18n.t;
	let rooms = $state.raw<ChatRoom[]>([]);
	const me = $derived(session.user?.uid ?? '');
	const doc = $derived(session.profile?.doc ?? {});
	const following = $derived(Array.isArray(doc.following) ? (doc.following as unknown[]).map(String) : []);
	const blocked = $derived(Array.isArray(doc.blockedUsers) ? (doc.blockedUsers as unknown[]).map(String) : []);
	const valid = $derived(rooms.filter((r) => r.isActive && r.hostId !== me && !blocked.includes(r.hostId)));
	const sorted = $derived([...valid.filter((r) => following.includes(r.hostId)), ...valid.filter((r) => !following.includes(r.hostId))]);

	$effect(() => {
		if (!me) return;
		let stop = () => {};
		let off = false;
		void getBackend().then((b) => {
			if (off) return;
			stop = b.watchRooms((docs) => (rooms = docs.map((d) => parseRoom(d.id, d.data))), () => (rooms = []));
		});
		return () => {
			off = true;
			stop();
		};
	});
	const initial = (n: string | null) => ((n ?? 'U')[0] ?? 'U').toUpperCase();
</script>

<ul class="bar" aria-label={t('Live rooms')} data-testid="live-bar">
	<li>
		<a class="story" href="/speak?create=1" data-testid="live-go">
			<span class="av me">{#if session.user?.photoUrl}<img src={session.user.photoUrl} alt="" width="48" height="48" loading="lazy" referrerpolicy="no-referrer" onerror={(e) => ((e.currentTarget as HTMLImageElement).style.display = 'none')} />{:else}+{/if}</span>
			<span class="nm">{t('Go live to talk')}</span>
		</a>
	</li>
	{#each sorted as r (r.id)}
		<li>
			<a class="story" href={`/r/${encodeURIComponent(r.id)}`} data-testid="live-room">
				<span class="av live">{#if r.hostAvatarUrl}<img src={r.hostAvatarUrl} alt="" width="48" height="48" loading="lazy" referrerpolicy="no-referrer" onerror={(e) => ((e.currentTarget as HTMLImageElement).style.display = 'none')} />{:else}{initial(r.hostName)}{/if}{#if following.includes(r.hostId)}<span class="star" aria-label={t('Following')}>&#9733;</span>{/if}</span>
				<span class="nm">{r.hostName ?? t('User')}</span>
			</a>
		</li>
	{/each}
</ul>

<style>
	.bar {
		display: flex;
		gap: var(--space-3);
		margin: 0;
		padding: var(--space-2) 0;
		overflow-x: auto;
		list-style: none;
	}
	.story {
		display: grid;
		justify-items: center;
		gap: var(--space-1);
		inline-size: 4.5rem;
		color: inherit;
		text-decoration: none;
	}
	.av {
		position: relative;
		display: grid;
		place-items: center;
		inline-size: 3.25rem;
		block-size: 3.25rem;
		font-weight: 800;
		background: var(--c-surface);
		border: 2px solid var(--c-border);
		border-radius: 50%;
	}
	.av img {
		inline-size: 100%;
		block-size: 100%;
		object-fit: cover;
		border-radius: 50%;
	}
	.live {
		border-color: var(--c-error);
	}
	.star {
		position: absolute;
		inset-inline-end: -0.25rem;
		inset-block-end: -0.25rem;
		color: #2563eb;
		font-size: 0.75rem;
	}
	.nm {
		max-inline-size: 100%;
		overflow: hidden;
		font-size: 0.75rem;
		text-align: center;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
</style>
