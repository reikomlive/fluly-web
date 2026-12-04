<script lang="ts">
	// PeoplePreviewSection: the "People" row of the Speak feed. The community list (40 people, as the app reads it), scored with the same
	// RecommendationEngine as the inbox suggestions, best first: the top 5 as cards. Signed-in people only.
	import { blockedIds } from '$lib/domain/safety';
	import { recommendPartners, type PersonCard } from '$lib/domain/people';
	import { getBackend } from '$lib/firebase/backend';
	import { i18n } from '$lib/state/i18n.svelte';
	import { session } from '$lib/state/session.svelte';
	import PersonCardItem from '../people/PersonCardItem.svelte';

	const t = i18n.t;
	let people = $state.raw<PersonCard[] | null>(null);
	let following = $state<string[]>([]);
	let started = '';

	$effect(() => {
		const uid = session.user?.uid;
		if (session.status !== 'signed-in' || !uid || started === uid) return;
		started = uid;
		const doc = session.profile?.doc ?? {};
		const blocked = blockedIds(doc);
		following = Array.isArray(doc.following) ? (doc.following as unknown[]).map(String) : [];
		const seeker = { uid, currentLanguage: session.profile?.currentLanguage ?? '', topics: session.profile?.topics ?? [], blockedUsers: blocked };
		void getBackend()
			.then((b) => b.getCommunityUsers(uid, blocked, 40))
			.catch(() => [] as PersonCard[])
			.then((list) => (people = recommendPartners(seeker, list, new Set())));
	});

	async function toggleFollow(id: string) {
		const uid = session.user?.uid;
		if (!uid) return;
		const on = !following.includes(id);
		following = on ? [...following, id] : following.filter((x) => x !== id);
		try {
			await (await getBackend()).setFollow(uid, id, on);
		} catch {
			following = on ? following.filter((x) => x !== id) : [...following, id];
		}
	}
</script>

<section class="sec" aria-labelledby="pe-h" data-testid="people-row">
	<h2 id="pe-h"><a href="/people" data-testid="pe-all">{t('People')} ›</a></h2>
	{#if people === null}
		<div class="row" role="status" aria-busy="true"><span class="sr">{t('Loading...')}</span><span class="sk" aria-hidden="true"></span><span class="sk" aria-hidden="true"></span></div>
	{:else if people.length === 0}
		<p class="muted" data-testid="pe-empty">{t('No people to show right now.')}</p>
	{:else}
		<ul class="row" data-testid="pe-list">
			{#each people as p (p.id)}
				<PersonCardItem {p} following={following.includes(p.id)} ontoggle={toggleFollow} />
			{/each}
		</ul>
	{/if}
</section>

<style>
	.sec {
		display: grid;
		gap: var(--space-2);
	}
	h2,
	p {
		margin: 0;
	}
	h2 {
		font-size: 1.15rem;
	}
	h2 a {
		color: inherit;
		text-decoration: none;
	}
	.muted {
		color: var(--c-muted);
	}
	.row {
		display: grid;
		grid-auto-flow: column;
		grid-auto-columns: min(21rem, 85%);
		gap: var(--space-2);
		margin: 0;
		padding: 0 0 var(--space-1);
		overflow-x: auto;
		list-style: none;
	}
	.sr {
		position: absolute;
		inline-size: 1px;
		block-size: 1px;
		overflow: hidden;
		clip-path: inset(50%);
	}
	.sk {
		display: block;
		block-size: 8rem;
		background: var(--c-surface-subtle);
		border-radius: var(--radius);
	}
</style>
