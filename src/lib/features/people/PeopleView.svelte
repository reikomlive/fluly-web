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
	import Icon from '$lib/ui/Icon.svelte';
	import { languageFlag } from '$lib/domain/flags';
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
	let broken = $state<Record<string, boolean>>({});
	const initials = (name: string) =>
		(name.trim() || '?')
			.split(/\s+/)
			.slice(0, 2)
			.map((w) => [...w][0] ?? '')
			.join('')
			.toUpperCase();
	const hueOf = (name: string) => [...name].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261) % 360;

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
	<header class="head">
		<h1 id="pp-h">{t('People')}</h1>
	</header>
	{#if session.status === 'guest'}
		<div class="empty">
			<span class="empty-icon"><Icon name="chat" size={26} /></span>
			<h2>{t('Sign in to view people')}</h2>
			<p class="muted" data-testid="pp-guest">{t('Community profiles, nearby learners, and follow actions require an account.')}</p>
			<Button variant="primary" onclick={() => (signIn = true)}>{t('Sign In')}</Button>
		</div>
	{:else if session.status !== 'signed-in'}
		{@render skeleton()}
	{:else}
		<div class="chips" role="group" aria-label={t('Filter')}>
			<label class="chip select-chip">
				<span class="flag" aria-hidden="true">{languageFlag(languageCode)}</span>
				<span class="sr">{t('Language')}</span>
				<select bind:value={languageCode} onchange={() => (pages = 1)} data-testid="pp-language">
					{#each AVAILABLE_LANGUAGES as [code, name] (code)}<option value={code}>{name}</option>{/each}
				</select>
				<span class="caret" aria-hidden="true">▾</span>
			</label>
			<button type="button" class="chip" class:on={nearby} aria-pressed={nearby} onclick={toggleNearby} data-testid="pp-nearby"><span class="dot-icon" aria-hidden="true">➤</span>{t('Nearby')}</button>
			<label class="chip select-chip" class:on={topic !== ''}>
				<span aria-hidden="true">#</span>
				<span class="sr">{t('Topic')}</span>
				<select bind:value={topic} onchange={() => (pages = 1)} data-testid="pp-topic">
					<option value="">{t('Topic')}: {t('Any')}</option>
					{#each topics as x (x)}<option value={x}>{x}</option>{/each}
				</select>
				<span class="caret" aria-hidden="true">▾</span>
			</label>
			<label class="chip toggle" class:on={hasReviews}><input type="checkbox" bind:checked={hasReviews} onchange={() => (pages = 1)} data-testid="pp-reviews" /><span aria-hidden="true">★</span>{t('Has reviews')}</label>
			<label class="chip toggle" class:on={onlineOnly}><input type="checkbox" bind:checked={onlineOnly} onchange={() => (pages = 1)} data-testid="pp-online" /><span class="live" aria-hidden="true"></span>{t('Online only')}</label>
		</div>
		{#if nearby && !center && !myCountryCode}<p class="notice" data-testid="pp-nearby-setup">{t('Add your country or approximate location to your profile to see people nearby.')} <a href="/edit_profile">{t('Edit profile')}</a></p>{/if}
		{#if genderPref !== 'any'}<p class="notice" data-testid="pp-pref"><span>{t('These preferences only filter who appears in your Community suggestions.')}</span> <Button variant="quiet" class="sm" onclick={broaden} data-testid="pp-broaden">{t('Show more people')}</Button></p>{/if}

		{#if !loaded || (nearby && !nearbyLoaded)}
			{@render skeleton()}
		{:else if visible.length === 0}
			<div class="empty"><span class="empty-icon"><Icon name="search" size={24} /></span><p class="muted" data-testid="pp-empty">{t('No people to show right now.')}</p></div>
		{:else}
			<ul class="grid" data-testid="pp-list">
				{#each shown as p (p.id)}
					{@const isFollowing = following.includes(p.id)}
					<li class="card" data-testid="pp-card">
						<a class="photo" href={`/profile-details/${encodeURIComponent(p.id)}`} tabindex="-1" aria-hidden="true">
							{#if p.photoUrl && !broken[p.id]}<img src={p.photoUrl} alt="" loading="lazy" referrerpolicy="no-referrer" onerror={() => (broken = { ...broken, [p.id]: true })} />{:else}<span class="initials" style:--h={hueOf(p.displayName)}>{initials(p.displayName)}</span>{/if}
							{#if p.isOnline}<span class="online" title={t('Online')}></span>{/if}
							{#if p.isPremium || p.streakDays > 0}<span class="fire" title={p.streakDays > 0 ? `${p.streakDays}` : ''}>🔥</span>{/if}
						</a>
						<div class="body">
							<div class="name-row">
								<a class="name" href={`/profile-details/${encodeURIComponent(p.id)}`} data-testid="pp-name">{p.displayName || t('User')}</a>
								{#if p.isOnline}<span class="sr">{t('Online')}</span>{/if}
								{#if p.isNew}<span class="new">{t('New')}</span>{/if}
							</div>
							{#if p.bio}
								<p class="bio">{p.bio}</p>
							{:else if p.topics.length}
								<p class="tags">{#each p.topics.slice(0, 4) as x (x)}<span>#{x}</span>{/each}</p>
							{/if}
							<div class="langs">
								{#if p.nativeLanguage}<span class="lang" title={[p.nativeLanguage, ...p.additionalNativeLanguages].map(nameOf).join(', ')}><small>{t('Native Speaker')}</small><span class="flag">{languageFlag(p.nativeLanguage)}</span>{#if p.additionalNativeLanguages.length}<b>+{p.additionalNativeLanguages.length}</b>{/if}</span>{/if}
								{#if p.targetLanguages.length}<span class="lang" title={p.targetLanguages.map(nameOf).join(', ')}><small>{t('Learning')}</small><span class="flag">{languageFlag(p.targetLanguages[0])}</span>{#if p.targetLanguages.length > 1}<b>+{p.targetLanguages.length - 1}</b>{/if}</span>{/if}
								{#if p.referenceCount > 0}<span class="reviews">★ {t('{count} reviews', { count: p.referenceCount })}</span>{/if}
							</div>
							<div class="actions">
								<button type="button" class="pill" class:following={isFollowing} aria-pressed={isFollowing} onclick={() => toggleFollow(p.id)} data-testid="pp-follow">{#if isFollowing}<Icon name="check" size={15} />{:else}<Icon name="plus" size={15} />{/if}{isFollowing ? t('Following') : t('Follow')}</button>
								<a class="pill ghost" href={`/inbox?with=${encodeURIComponent(p.id)}`} aria-label={t('Message')} title={t('Message')} data-testid="pp-message"><Icon name="chat" size={16} /></a>
							</div>
						</div>
					</li>
				{/each}
			</ul>
			{#if shown.length < visible.length}<div class="more"><Button onclick={() => pages++} data-testid="pp-more">{t('Load more')}</Button></div>{/if}
		{/if}
		{#if error}<p role="alert" class="err" data-testid="pp-error">{error}</p>{/if}
	{/if}
</section>
{#if signIn}<SignInDialog onclose={() => (signIn = false)} />{/if}

{#snippet skeleton()}
	<div class="grid" role="status" aria-busy="true">
		<span class="sr">{t('Loading...')}</span>
		{#each { length: 6 } as _, i (i)}
			<div class="card sk-card" aria-hidden="true" style:--d={`${i * 90}ms`}>
				<span class="sk sk-photo"></span>
				<span class="sk-body"><span class="sk sk-l1"></span><span class="sk sk-l2"></span><span class="sk sk-l3"></span><span class="sk sk-l4"></span></span>
			</div>
		{/each}
	</div>
{/snippet}

<style>
	.pp {
		display: grid;
		gap: var(--space-4);
		max-inline-size: 64rem;
		margin-inline: auto;
		padding: var(--space-6) var(--space-4) var(--space-8);
	}
	h1,
	h2,
	p {
		margin: 0;
	}
	h1 {
		font-size: clamp(1.6rem, 4vw, 2rem);
		letter-spacing: -0.01em;
	}
	.muted {
		color: var(--c-muted);
	}
	.sr {
		position: absolute;
		inline-size: 1px;
		block-size: 1px;
		overflow: hidden;
		clip-path: inset(50%);
	}

	/* filter chips (PeopleScreen's chip row) */
	.chips {
		display: flex;
		gap: 0.6rem;
		padding-block: 0.15rem 0.35rem;
		overflow-x: auto;
		scrollbar-width: none;
	}
	.chip {
		position: relative;
		display: inline-flex;
		flex: none;
		gap: 0.45rem;
		align-items: center;
		min-block-size: 2.6rem;
		padding: 0 1rem;
		font: inherit;
		font-size: 0.875rem;
		font-weight: 700;
		color: var(--c-text);
		white-space: nowrap;
		background: var(--c-surface);
		border: 1px solid var(--c-border-strong);
		border-radius: 999px;
		cursor: pointer;
		transition: background var(--duration-fast) var(--ease-out), color var(--duration-fast) var(--ease-out), border-color var(--duration-fast) var(--ease-out);
	}
	.chip:hover {
		border-color: var(--c-accent);
	}
	.chip.on {
		font-weight: 800;
		color: var(--c-accent-text);
		background: var(--c-accent);
		border-color: transparent;
	}
	.chip:focus-within,
	.chip:focus-visible {
		outline: 2px solid var(--c-focus);
		outline-offset: 2px;
	}
	.select-chip select {
		field-sizing: content;
		max-inline-size: 11rem;
		padding: 0 1.1rem 0 0;
		margin-inline-end: -1.1rem;
		font: inherit;
		color: inherit;
		background: transparent;
		border: 0;
		outline: none;
		appearance: none;
		cursor: pointer;
	}
	.select-chip select option {
		color: var(--c-text);
		background: var(--c-surface);
	}
	.caret {
		pointer-events: none;
		font-size: 0.75rem;
		opacity: 0.6;
	}
	.toggle input {
		position: absolute;
		inset: 0;
		margin: 0;
		opacity: 0;
		cursor: pointer;
	}
	.dot-icon {
		display: inline-block;
		font-size: 0.75rem;
		transform: rotate(-45deg);
		opacity: 0.7;
	}
	.live {
		inline-size: 0.55rem;
		block-size: 0.55rem;
		background: #38c77a;
		border-radius: 50%;
		box-shadow: 0 0 0 2px color-mix(in srgb, #38c77a 30%, transparent);
	}
	.flag {
		font-size: 1.1rem;
		line-height: 1;
	}
	.notice {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		align-items: center;
		padding: var(--space-3) var(--space-4);
		font-size: 0.9rem;
		color: var(--c-muted);
		background: var(--c-accent-soft);
		border-radius: var(--radius);
	}

	/* people cards (PeopleCard) */
	.grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(min(100%, 26rem), 1fr));
		gap: var(--space-3);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.card {
		display: flex;
		gap: var(--space-4);
		padding: 0.8rem 0.9rem;
		background: var(--c-surface);
		border: 1px solid color-mix(in srgb, var(--c-accent) 22%, var(--c-border));
		border-radius: 1.1rem;
		box-shadow: var(--c-shadow);
		animation: card-in 260ms var(--ease-out) both;
		transition: border-color var(--duration-fast) var(--ease-out), box-shadow var(--duration-base) var(--ease-out), transform var(--duration-fast) var(--ease-out);
	}
	.grid > .card:hover {
		border-color: var(--c-accent);
		box-shadow: var(--c-shadow-hover);
		transform: translateY(-1px);
	}
	.photo {
		position: relative;
		flex: none;
		align-self: flex-start;
		inline-size: 7.5rem;
		block-size: 7.5rem;
		overflow: hidden;
		background: var(--c-accent-soft);
		border-radius: 0.8rem;
	}
	.photo img {
		position: absolute;
		inset: 0;
		inline-size: 100%;
		block-size: 100%;
		object-fit: cover;
	}
	.initials {
		position: absolute;
		inset: 0;
		display: grid;
		place-items: center;
		font-size: 2rem;
		font-weight: 800;
		color: #fff;
		background: linear-gradient(135deg, hsl(var(--h) 70% 58%), hsl(calc(var(--h) + 40) 70% 46%));
	}
	.online {
		position: absolute;
		inset-inline-end: 0.35rem;
		inset-block-end: 0.35rem;
		inline-size: 0.9rem;
		block-size: 0.9rem;
		background: #38c77a;
		border: 2.5px solid var(--c-surface);
		border-radius: 50%;
	}
	.fire {
		position: absolute;
		inset-inline-start: 0.35rem;
		inset-block-end: 0.35rem;
		display: grid;
		place-items: center;
		inline-size: 1.4rem;
		block-size: 1.4rem;
		font-size: 0.8rem;
		background: var(--c-accent);
		border-radius: 50%;
	}
	.body {
		display: flex;
		flex: 1;
		flex-direction: column;
		gap: 0.4rem;
		min-inline-size: 0;
	}
	.name-row {
		display: flex;
		gap: 0.4rem;
		align-items: center;
		min-inline-size: 0;
	}
	.name {
		overflow: hidden;
		font-size: 1.05rem;
		font-weight: 900;
		letter-spacing: -0.01em;
		color: inherit;
		text-decoration: none;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.name:hover {
		color: var(--c-accent);
	}
	.name:focus-visible {
		outline: 2px solid var(--c-focus);
		outline-offset: 2px;
	}
	.new {
		flex: none;
		padding: 0.1rem 0.45rem;
		font-size: 0.62rem;
		font-weight: 900;
		letter-spacing: 0.04em;
		text-transform: uppercase;
		color: var(--c-accent);
		background: var(--c-accent-soft);
		border: 1px solid color-mix(in srgb, var(--c-accent) 25%, transparent);
		border-radius: 0.4rem;
	}
	.bio {
		display: -webkit-box;
		overflow: hidden;
		font-size: 0.875rem;
		font-weight: 500;
		line-height: 1.35;
		color: color-mix(in srgb, var(--c-text) 74%, transparent);
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 3;
		line-clamp: 3;
	}
	.tags {
		display: flex;
		flex-wrap: wrap;
		gap: 0.3rem 0.6rem;
		font-size: 0.8rem;
		font-weight: 600;
		color: var(--c-muted);
	}
	.langs {
		display: flex;
		flex-wrap: wrap;
		gap: 0.3rem 0.9rem;
		align-items: center;
		margin-block-start: auto;
	}
	.lang {
		display: inline-flex;
		gap: 0.35rem;
		align-items: center;
	}
	.lang small {
		font-size: 0.62rem;
		font-weight: 900;
		letter-spacing: 0.04em;
		text-transform: uppercase;
		color: var(--c-muted);
	}
	.lang b {
		font-size: 0.7rem;
		color: var(--c-accent);
	}
	.reviews {
		font-size: 0.75rem;
		font-weight: 700;
		color: var(--c-gold, #d97706);
	}
	.actions {
		display: flex;
		gap: 0.4rem;
		align-items: center;
	}
	.pill {
		display: inline-flex;
		gap: 0.3rem;
		align-items: center;
		justify-content: center;
		min-block-size: 2.2rem;
		padding: 0 0.85rem;
		font: inherit;
		font-size: 0.82rem;
		font-weight: 700;
		color: var(--c-accent-text);
		text-decoration: none;
		background: var(--c-accent-grad, var(--c-accent));
		border: 1px solid transparent;
		border-radius: 999px;
		cursor: pointer;
		transition: transform var(--duration-fast) var(--ease-out), background var(--duration-fast) var(--ease-out);
	}
	.pill:active {
		transform: scale(0.97);
	}
	.pill.following {
		color: var(--c-text);
		background: var(--c-surface-subtle);
		border-color: var(--c-border);
	}
	.pill.ghost {
		inline-size: 2.2rem;
		padding: 0;
		color: var(--c-accent);
		background: var(--c-accent-soft);
	}
	.pill:focus-visible {
		outline: 2px solid var(--c-focus);
		outline-offset: 2px;
	}
	.more {
		display: flex;
		justify-content: center;
	}
	.err {
		color: var(--c-error);
	}
	.empty {
		display: grid;
		gap: var(--space-3);
		justify-items: center;
		padding: var(--space-6) var(--space-4);
		text-align: center;
		background: var(--c-surface);
		border: 1px dashed var(--c-border-strong);
		border-radius: var(--radius-lg);
	}
	.empty-icon {
		display: grid;
		place-items: center;
		inline-size: 3.25rem;
		block-size: 3.25rem;
		color: var(--c-accent);
		background: var(--c-accent-soft);
		border-radius: 50%;
	}
	:global(.btn.sm) {
		min-block-size: 2.25rem;
		padding-inline: var(--space-3);
		border-radius: 999px;
	}

	/* loading cards */
	.sk-card {
		border-color: var(--c-border);
		box-shadow: none;
		animation-delay: var(--d);
	}
	.sk-body {
		display: grid;
		flex: 1;
		align-content: start;
		gap: 0.55rem;
		padding-block-start: 0.2rem;
	}
	.sk {
		position: relative;
		display: block;
		overflow: hidden;
		background: var(--c-surface-subtle);
		border-radius: 0.4rem;
	}
	.sk::after {
		content: '';
		position: absolute;
		inset: 0;
		background: linear-gradient(90deg, transparent, color-mix(in srgb, var(--c-surface) 70%, transparent), transparent);
		transform: translateX(-100%);
		animation: sk-shine 1.4s ease-in-out infinite;
		animation-delay: var(--d);
	}
	.sk-photo {
		flex: none;
		inline-size: 7.5rem;
		block-size: 7.5rem;
		border-radius: 0.8rem;
	}
	.sk-l1 {
		inline-size: 45%;
		block-size: 1rem;
	}
	.sk-l2 {
		inline-size: 92%;
		block-size: 0.75rem;
	}
	.sk-l3 {
		inline-size: 70%;
		block-size: 0.75rem;
	}
	.sk-l4 {
		inline-size: 55%;
		block-size: 1.6rem;
		margin-block-start: 0.4rem;
		border-radius: 999px;
	}
	@keyframes sk-shine {
		to {
			transform: translateX(100%);
		}
	}
	@keyframes card-in {
		from {
			opacity: 0;
			transform: translateY(6px);
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.card,
		.sk::after {
			animation: none;
		}
	}
	@media (max-width: 30rem) {
		.pp {
			padding-inline: var(--space-3);
		}
		.photo,
		.sk-photo {
			inline-size: 6rem;
			block-size: 6rem;
		}
		.card {
			gap: var(--space-3);
		}
	}
</style>
