<script lang="ts">
	// InboxRecommendedPartnersSection: up to 5 practice partners below the conversations, plus the "Complete your profile" card.
	// Loaded lazily by InboxView. The community list (40 people) is cached for 5 minutes per person, as in the app.
	import { profileIncomplete, recommendPartners, type PartnerSeeker, type PersonCard } from '$lib/domain/people';
	import { getBackend } from '$lib/firebase/backend';
	import { i18n } from '$lib/state/i18n.svelte';
	import PersonCardItem from '../people/PersonCardItem.svelte';

	const COMMUNITY = 40;
	const TTL = 5 * 60_000;
	let cache: { uid: string; at: number; users: PersonCard[] } | null = null;

	const t = i18n.t;
	let { seeker, doc, chatUserIds }: { seeker: PartnerSeeker; doc: Record<string, unknown>; chatUserIds: ReadonlySet<string> } = $props();
	let community = $state.raw<PersonCard[] | null>(null);
	let following = $state<string[]>([]);
	const incomplete = $derived(profileIncomplete(doc));
	const users = $derived(community ? recommendPartners(seeker, community, chatUserIds) : []);

	$effect(() => {
		const uid = seeker.uid;
		following = Array.isArray(doc.following) ? (doc.following as unknown[]).map(String) : [];
		if (cache && cache.uid === uid && Date.now() - cache.at < TTL) {
			community = cache.users;
			return;
		}
		community = null;
		let off = false;
		void getBackend()
			.then((b) => b.getCommunityUsers(uid, [...seeker.blockedUsers], COMMUNITY))
			.catch(() => [] as PersonCard[])
			.then((list) => {
				if (off) return;
				cache = { uid, at: Date.now(), users: list };
				community = list;
			});
		return () => (off = true);
	});

	async function toggleFollow(id: string) {
		const on = !following.includes(id);
		following = on ? [...following, id] : following.filter((x) => x !== id);
		try {
			await (await getBackend()).setFollow(seeker.uid, id, on);
		} catch {
			following = on ? following.filter((x) => x !== id) : [...following, id];
		}
	}
</script>

{#if incomplete || community === null || users.length > 0}
	<div class="rec" data-testid="ib-rec">
		{#if incomplete}
			<a class="complete" href="/edit_profile" data-testid="ib-complete">
				<span class="ci" aria-hidden="true"><svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10" /><circle cx="12" cy="10" r="3" /><path d="M6.2 18.5a7 7 0 0 1 11.6 0" /></svg></span>
				<span class="ct"><b>{t('Complete your profile')}</b><span>{t('Add a photo and bio so partners can get to know you')}</span></span>
				<span class="edit">{t('Edit')}</span>
			</a>
		{/if}
		{#if community === null || users.length > 0}
			<div class="head">
				<h2 id="ib-rec-h">{t('Find Practice Partners')}</h2>
				<a class="all" href="/people" data-testid="ib-rec-all">{t('See all')}<span aria-hidden="true"> ›</span></a>
			</div>
			{#if community === null}
				<div role="status" aria-busy="true"><span class="sr">{t('Loading...')}</span><span class="sk" aria-hidden="true"></span><span class="sk" aria-hidden="true"></span></div>
			{:else}
				<ul class="list" aria-labelledby="ib-rec-h" data-testid="ib-rec-list">
					{#each users as p (p.id)}
						<PersonCardItem {p} following={following.includes(p.id)} ontoggle={toggleFollow} />
					{/each}
				</ul>
				<a class="explore" href="/people" data-testid="ib-rec-explore">{t('Explore more practice partners')}</a>
			{/if}
		{/if}
	</div>
{/if}

<style>
	.rec {
		display: grid;
		gap: var(--space-3);
		padding: var(--space-3) var(--space-4) var(--space-4);
	}
	.sr {
		position: absolute;
		inline-size: 1px;
		block-size: 1px;
		overflow: hidden;
		clip-path: inset(50%);
	}
	.complete {
		display: flex;
		gap: var(--space-3);
		align-items: center;
		padding: 0.8rem 0.9rem;
		color: var(--c-text);
		text-decoration: none;
		background: var(--c-surface);
		border: 1px solid color-mix(in srgb, var(--c-accent) 22%, var(--c-border));
		border-radius: 1.1rem;
	}
	.complete:hover {
		border-color: var(--c-accent);
	}
	.complete:focus-visible,
	.all:focus-visible,
	.explore:focus-visible {
		outline: 2px solid var(--c-focus);
		outline-offset: 2px;
	}
	.ci {
		display: grid;
		flex: none;
		place-items: center;
		inline-size: 2.75rem;
		block-size: 2.75rem;
		color: var(--c-accent);
		background: var(--c-accent-soft);
		border-radius: 50%;
	}
	.ct {
		display: grid;
		flex: 1;
		gap: 0.15rem;
		min-inline-size: 0;
		font-size: 0.78rem;
		color: var(--c-muted);
	}
	.ct b {
		font-size: 0.95rem;
		font-weight: 800;
		color: var(--c-text);
	}
	.edit {
		flex: none;
		padding: 0.45rem 0.9rem;
		font-size: 0.82rem;
		font-weight: 800;
		color: var(--c-accent-text);
		background: var(--c-accent);
		border-radius: 0.75rem;
	}
	.head {
		display: flex;
		gap: var(--space-3);
		align-items: center;
		justify-content: space-between;
		padding-block-start: var(--space-2);
	}
	h2 {
		margin: 0;
		font-size: 1.1rem;
		font-weight: 900;
		letter-spacing: -0.02em;
	}
	.all {
		font-size: 0.82rem;
		font-weight: 700;
		color: var(--c-accent);
		text-decoration: none;
	}
	.list {
		display: grid;
		gap: var(--space-3);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.explore {
		display: block;
		padding: 0.75rem 1rem;
		font-size: 0.82rem;
		font-weight: 800;
		color: var(--c-text);
		text-align: center;
		text-decoration: none;
		border: 1px solid var(--c-border-strong);
		border-radius: 0.9rem;
	}
	.explore:hover {
		border-color: var(--c-accent);
	}
	.sk {
		display: block;
		block-size: 6.5rem;
		margin-block-end: var(--space-3);
		background: var(--c-surface-subtle);
		border-radius: 1.1rem;
	}
</style>
