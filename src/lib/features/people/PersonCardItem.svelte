<script lang="ts">
	// One community member (PeopleCard): photo, name, bio or topics, languages, Follow and Message. Used by /people and the inbox suggestions.
	import { AVAILABLE_LANGUAGES } from '$lib/domain/language-data';
	import { languageFlag } from '$lib/domain/flags';
	import type { PersonCard } from '$lib/domain/people';
	import { i18n } from '$lib/state/i18n.svelte';
	import Icon from '$lib/ui/Icon.svelte';

	const t = i18n.t;
	let { p, following, ontoggle }: { p: PersonCard; following: boolean; ontoggle: (id: string) => void } = $props();
	let broken = $state(false);
	const initials = (name: string) =>
		(name.trim() || '?')
			.split(/\s+/)
			.slice(0, 2)
			.map((w) => [...w][0] ?? '')
			.join('')
			.toUpperCase();
	const hueOf = (name: string) => [...name].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261) % 360;
	const nameOf = (c: string) => AVAILABLE_LANGUAGES.find(([k, n]) => k === c.toLowerCase() || n.toLowerCase() === c.toLowerCase())?.[1] ?? c;
</script>

<li class="card" data-testid="pp-card">
		<a class="photo" href={`/profile-details/${encodeURIComponent(p.id)}`} tabindex="-1" aria-hidden="true">
			{#if p.photoUrl && !broken}<img src={p.photoUrl} alt="" loading="lazy" referrerpolicy="no-referrer" onerror={() => (broken = true)} />{:else}<span class="initials" style:--h={hueOf(p.displayName)}>{initials(p.displayName)}</span>{/if}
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
				<button type="button" class="pill" class:following={following} aria-pressed={following} onclick={() => ontoggle(p.id)} data-testid="pp-follow">{#if following}<Icon name="check" size={15} />{:else}<Icon name="plus" size={15} />{/if}{following ? t('Following') : t('Follow')}</button>
				<a class="pill ghost" href={`/inbox?with=${encodeURIComponent(p.id)}`} aria-label={t('Message')} title={t('Message')} data-testid="pp-message"><Icon name="chat" size={16} /></a>
			</div>
		</div>
	</li>

<style>
	.sr {
		position: absolute;
		inline-size: 1px;
		block-size: 1px;
		overflow: hidden;
		clip-path: inset(50%);
	}
	p {
		margin: 0;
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
	.card:hover {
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
	@media (prefers-reduced-motion: reduce) {
		.card {
			animation: none;
		}
	}
	@media (max-width: 30rem) {
		.photo {
			inline-size: 6rem;
			block-size: 6rem;
		}
		.card {
			gap: var(--space-3);
		}
	}
</style>
