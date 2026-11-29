<script lang="ts">
	// /people: community members who speak or learn the chosen language (PeopleScreen). Filters, 15 per page, follow and message entry points.
	// "Nearby" uses the public coarse position (0.2 degree grid, about 20 km) of each person; no position is ever read into the page or shown.
	import { AVAILABLE_LANGUAGES } from '$lib/domain/language-data';
	import { coarseCenter } from '$lib/domain/nearby';
	import { filterPeople, PEOPLE_PAGE_SIZE, type PersonCard } from '$lib/domain/people';
	import { getBackend } from '$lib/firebase/backend';
	import { i18n } from '$lib/state/i18n.svelte';
	import { session } from '$lib/state/session.svelte';
	import Button from '$lib/ui/Button.svelte';
	import SignInDialog from '../auth/SignInDialog.svelte';

	const t = i18n.t;
	let all = $state.raw<PersonCard[]>([]);
	let loaded = $state(false);
	let pages = $state(1);
	let languageCode = $state('');
	let onlineOnly = $state(false);
	let hasReviews = $state(false);
	let topic = $state('');
	let following = $state<string[]>([]);
	let error = $state('');
	let signIn = $state(false);
	let genderPref = $state('any');
	let loadedFor = '';
	let nearby = $state(false);
	let nearbyList = $state.raw<PersonCard[]>([]);
	let nearbyLoaded = $state(false);
	let nearbyBusy = $state(false);

	const me = $derived(session.user?.uid ?? '');
	const doc = $derived(session.profile?.doc ?? {});
	const blocked = $derived(Array.isArray(doc.blockedUsers) ? (doc.blockedUsers as string[]) : []);
	const topics = $derived([...new Set(all.flatMap((p) => p.topics))].sort());
	const center = $derived(coarseCenter(doc));
	const myCountryCode = $derived(typeof doc.countryCode === 'string' && doc.countryCode !== '' ? (doc.countryCode as string).toUpperCase() : null);
	const visible = $derived(filterPeople(nearby ? nearbyList : all, { languageCode, genderPreference: genderPref, onlineOnly, hasReviews, topic: topic || null }));
	const shown = $derived(visible.slice(0, pages * PEOPLE_PAGE_SIZE));
	const nameOf = (c: string) => AVAILABLE_LANGUAGES.find(([k, n]) => k === c.toLowerCase() || n.toLowerCase() === c.toLowerCase())?.[1] ?? c;

	$effect(() => {
		if (session.status !== 'signed-in' || !me || loadedFor === me) return;
		loadedFor = me;
		languageCode = (session.profile?.currentLanguage || 'en').toLowerCase();
		genderPref = typeof doc.practicePartnerGenderPreference === 'string' ? (doc.practicePartnerGenderPreference as string) : 'any';
		following = Array.isArray(doc.following) ? (doc.following as unknown[]).map(String) : [];
		void (async () => {
			all = await (await getBackend()).getCommunityUsers(me, blocked, 100);
			loaded = true;
		})();
	});

	/** PeopleScreen._toggleNearby: switches between the community list and the people near the person's area. */
	async function toggleNearby() {
		nearby = !nearby;
		pages = 1;
		if (!nearby || nearbyLoaded || nearbyBusy) return;
		nearbyBusy = true;
		nearbyList = await (await getBackend()).getNearbyPeople({ me, blocked, center, countryCode: myCountryCode });
		nearbyLoaded = true;
		nearbyBusy = false;
	}

	async function toggleFollow(id: string) {
		const on = !following.includes(id);
		following = on ? [...following, id] : following.filter((x) => x !== id);
		error = '';
		try {
			await (await getBackend()).setFollow(me, id, on);
		} catch {
			following = on ? following.filter((x) => x !== id) : [...following, id];
			error = t('Could not update follow. Please try again.');
		}
	}

	/** _broadenPartnerPreferences: anyone, saved on the profile. */
	async function broaden() {
		genderPref = 'any';
		pages = 1;
		try {
			await (await getBackend()).updateProfile(me, { practicePartnerGenderPreference: 'any', prefersSimilarAgePracticePartners: false });
		} catch {
			// the filter still applies for this visit
		}
	}
</script>

<section class="pp" aria-labelledby="pp-h">
	<h1 id="pp-h">{t('People')}</h1>
	{#if session.status === 'guest'}
		<h2>{t('Sign in to view people')}</h2>
		<p class="muted" data-testid="pp-guest">{t('Community profiles, nearby learners, and follow actions require an account.')}</p>
		<Button variant="primary" onclick={() => (signIn = true)}>{t('Sign In')}</Button>
	{:else if session.status !== 'signed-in'}
		<p class="muted" role="status">{t('Loading...')}</p>
	{:else}
		<div class="filters" role="group" aria-label={t('Filter')}>
			<label>{t('Language')}
				<select bind:value={languageCode} onchange={() => (pages = 1)} data-testid="pp-language">
					{#each AVAILABLE_LANGUAGES as [code, name] (code)}<option value={code}>{name}</option>{/each}
				</select>
			</label>
			<label>{t('Topic')}
				<select bind:value={topic} onchange={() => (pages = 1)} data-testid="pp-topic">
					<option value="">{t('Any')}</option>
					{#each topics as x (x)}<option value={x}>{x}</option>{/each}
				</select>
			</label>
			<label class="check"><input type="checkbox" bind:checked={onlineOnly} onchange={() => (pages = 1)} data-testid="pp-online" /> {t('Online only')}</label>
			<label class="check"><input type="checkbox" bind:checked={hasReviews} onchange={() => (pages = 1)} data-testid="pp-reviews" /> {t('Has reviews')}</label>
		</div>
		<p><Button variant={nearby ? 'primary' : 'quiet'} aria-pressed={nearby} onclick={toggleNearby} data-testid="pp-nearby">{t('Nearby')}</Button></p>
		{#if nearby && !center && !myCountryCode}<p class="muted" data-testid="pp-nearby-setup">{t('Add your country or approximate location to your profile to see people nearby.')} <a href="/edit_profile">{t('Edit profile')}</a></p>{/if}
		{#if genderPref !== 'any'}<p class="muted" data-testid="pp-pref">{t('These preferences only filter who appears in your Community suggestions.')} <Button variant="quiet" onclick={broaden} data-testid="pp-broaden">{t('Show more people')}</Button></p>{/if}

		{#if !loaded || (nearby && !nearbyLoaded)}
			<p class="muted" role="status">{t('Loading...')}</p>
		{:else if visible.length === 0}
			<p class="muted" data-testid="pp-empty">{t('No people to show right now.')}</p>
		{:else}
			<ul class="list" data-testid="pp-list">
				{#each shown as p (p.id)}
					<li class="card" data-testid="pp-card">
						<a class="who" href={`/profile-details/${encodeURIComponent(p.id)}`} data-testid="pp-name">
							<span class="avatar">{#if p.photoUrl}<img src={p.photoUrl} alt="" width="48" height="48" loading="lazy" />{:else}{(p.displayName[0] ?? '?').toUpperCase()}{/if}</span>
							<span><b>{p.displayName}</b>{#if p.isOnline} <span class="online" aria-label={t('Online')}>&#9679;</span>{/if}<br /><span class="muted">{nameOf(p.nativeLanguage)} &rarr; {p.targetLanguages.map(nameOf).join(', ')}</span></span>
						</a>
						{#if p.bio}<p class="bio">{p.bio}</p>{/if}
						{#if p.topics.length}<p class="muted small">{p.topics.slice(0, 5).join(' · ')}</p>{/if}
						{#if p.referenceCount > 0}<p class="muted small">{t('{count} reviews', { count: p.referenceCount })}</p>{/if}
						<div class="row">
							<Button variant={following.includes(p.id) ? 'quiet' : 'primary'} aria-pressed={following.includes(p.id)} onclick={() => toggleFollow(p.id)} data-testid="pp-follow">{following.includes(p.id) ? t('Following') : t('Follow')}</Button>
							<a class="btn" href={`/inbox?with=${encodeURIComponent(p.id)}`} data-testid="pp-message">{t('Message')}</a>
						</div>
					</li>
				{/each}
			</ul>
			{#if shown.length < visible.length}<Button onclick={() => pages++} data-testid="pp-more">{t('Load more')}</Button>{/if}
		{/if}
		{#if error}<p role="alert" class="err" data-testid="pp-error">{error}</p>{/if}
	{/if}
</section>
{#if signIn}<SignInDialog onclose={() => (signIn = false)} />{/if}

<style>
	.pp {
		display: grid;
		gap: var(--space-3);
		max-inline-size: 44rem;
		margin-inline: auto;
		padding: var(--space-4);
	}
	h1,
	h2,
	p {
		margin: 0;
	}
	.muted {
		color: var(--c-muted);
	}
	.small {
		font-size: 0.8125rem;
	}
	.filters,
	.row {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-3);
		align-items: end;
	}
	label {
		display: grid;
		gap: var(--space-1);
	}
	.check {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		min-block-size: 2.75rem;
	}
	select {
		min-block-size: 2.75rem;
		font: inherit;
		color: inherit;
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
	}
	.list {
		display: grid;
		gap: var(--space-3);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.card {
		display: grid;
		gap: var(--space-2);
		padding: var(--space-3);
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
	}
	.who {
		display: flex;
		gap: var(--space-3);
		align-items: center;
		color: inherit;
		text-decoration: none;
	}
	.avatar {
		display: grid;
		place-items: center;
		flex: none;
		inline-size: 3rem;
		block-size: 3rem;
		overflow: hidden;
		font-weight: 800;
		background: var(--c-border);
		border-radius: 50%;
	}
	.avatar img {
		inline-size: 100%;
		block-size: 100%;
		object-fit: cover;
	}
	.online {
		color: #15803d;
	}
	.btn {
		display: inline-flex;
		align-items: center;
		min-block-size: 2.75rem;
		padding: 0 var(--space-4);
		color: inherit;
		text-decoration: none;
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
	}
	.err {
		color: var(--c-error);
	}
</style>
