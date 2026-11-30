<script lang="ts">
	// The home header (CommonAppBar): the language circle, the level button with the count towards the next vocabulary milestone,
	// search and the menu. Guests see "Start learning" and a Sign in chip instead of the counter.
	import { AVAILABLE_LANGUAGES } from '$lib/domain/language-data';
	import { levelButtonParts, levelDetails } from '$lib/domain/home-header';
	import { i18n } from '$lib/state/i18n.svelte';
	import { session } from '$lib/state/session.svelte';
	import { changeLanguage, changeLevel } from './home-actions';
	import HomeMenu from './HomeMenu.svelte';
	import LanguageDialog from './LanguageDialog.svelte';
	import LevelSheet from './LevelSheet.svelte';
	import type { Learner } from './learner.svelte';

	let { learner, known, searching = false, onsearch, onsignin }: { learner: Learner; known: number | null; searching?: boolean; onsearch: () => void; onsignin: () => void } = $props();
	const t = i18n.t;
	const languageName = $derived(AVAILABLE_LANGUAGES.find(([c]) => c === learner.language)?.[1] ?? learner.language);
	const parts = $derived(levelButtonParts(learner.level));
	const goal = $derived(levelDetails(known ?? 0).nextGoal);
	const nativeName = $derived.by(() => {
		const code = session.profile?.nativeLanguage ?? '';
		return AVAILABLE_LANGUAGES.find(([c]) => c === code.toLowerCase())?.[1] ?? code;
	});
	let languageOpen = $state(false);
	let levelOpen = $state(false);

	async function pick(code: string) {
		languageOpen = false;
		if (code !== learner.language) await changeLanguage(code);
	}
</script>

<header class="bar" data-testid="home-header">
	<button type="button" class="circle" onclick={() => (languageOpen = true)} aria-label={t('Change language')} title={t('Change language')} data-testid="change-language">
		<span data-testid="language-code">{learner.language.toUpperCase()}</span>
	</button>
	<button type="button" class="level" onclick={() => (levelOpen = true)} aria-label={t('Change Your Level')} data-testid="level-button">
		<span class="top" data-testid="learning-language">
			<span class="vh">{languageName}: </span><strong>{parts.code}</strong><span class="name">&middot; {parts.name}</span>
			<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
		</span>
		<span class="sub" data-testid="words-goal">
			{#if !learner.signedIn}{t('Start learning')}
			{:else if known !== null}{t('{count} / {goal} words', { count: known, goal })}
			{:else}&nbsp;{/if}
		</span>
	</button>
	<span class="grow"></span>
	{#if !learner.signedIn}
		<button type="button" class="signin" onclick={onsignin} data-testid="header-signin">{t('Sign in')}</button>
	{/if}
	<button type="button" class="icon" class:on={searching} onclick={onsearch} aria-pressed={searching} aria-label={t('Search library')} title={t('Search library')} data-testid="home-search">
		<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zm10 2-4.3-4.3" /></svg>
	</button>
	<HomeMenu premium={session.profile?.isPremium === true} />
</header>

{#if languageOpen}
	<LanguageDialog
		current={learner.language}
		exclude={learner.signedIn ? (session.profile?.nativeLanguage ?? null) : null}
		subtitle={learner.signedIn ? t('We will translate content to {language}', { language: nativeName }) : t('Pick a language you want to practice')}
		onpick={pick}
		onclose={() => (languageOpen = false)}
	/>
{/if}
{#if levelOpen}
	<LevelSheet level={learner.level} language={learner.language} signedIn={learner.signedIn} onchange={(l) => void changeLevel(l)} onsignin={onsignin} onclose={() => (levelOpen = false)} />
{/if}

<style>
	.bar {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		min-block-size: 3.5rem;
	}
	.grow {
		flex: 1;
	}
	.level {
		min-inline-size: 0;
	}
	.vh {
		position: absolute;
		inline-size: 1px;
		block-size: 1px;
		overflow: hidden;
		clip-path: inset(50%);
	}
	.circle,
	.icon {
		display: grid;
		place-items: center;
		flex: none;
		color: var(--c-text);
		background: var(--c-surface);
		border: 1.5px solid var(--c-border-strong);
		border-radius: 999px;
		cursor: pointer;
		transition:
			background var(--duration-fast) var(--ease-out),
			border-color var(--duration-fast) var(--ease-out),
			transform var(--duration-fast) var(--ease-out),
			box-shadow var(--duration-fast) var(--ease-out);
	}
	.circle {
		inline-size: 2.75rem;
		block-size: 2.75rem;
		font: inherit;
		font-size: 0.8125rem;
		font-weight: 700;
		color: var(--c-accent);
		box-shadow: var(--c-shadow);
	}
	.icon {
		inline-size: 2.75rem;
		block-size: 2.75rem;
		color: var(--c-muted);
		border-color: var(--c-border);
	}
	.circle:hover,
	.icon:hover,
	.icon.on {
		background: var(--c-accent-soft);
		border-color: var(--c-accent);
		color: var(--c-accent);
	}
	.circle:active {
		transform: scale(0.95);
	}
	.level {
		display: grid;
		gap: 0.1rem;
		min-inline-size: 0;
		padding: var(--space-1) var(--space-3);
		font: inherit;
		color: var(--c-text);
		text-align: start;
		background: transparent;
		border: 0;
		border-radius: var(--radius);
		cursor: pointer;
		transition: background var(--duration-fast) var(--ease-out);
	}
	.level:hover {
		background: var(--c-accent-soft);
	}
	.top {
		display: flex;
		align-items: center;
		gap: 0.1rem;
		font-size: 1rem;
		white-space: nowrap;
	}
	.top strong {
		font-weight: 800;
	}
	.name {
		margin-inline-start: 0.35em;
	}
	.top svg {
		inline-size: 1.15rem;
		fill: none;
		stroke: currentColor;
		stroke-width: 2.2;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	.sub {
		overflow: hidden;
		color: var(--c-muted);
		font-size: 0.875rem;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.icon svg {
		inline-size: 1.25rem;
		fill: none;
		stroke: currentColor;
		stroke-width: 2;
		stroke-linecap: round;
	}
	.signin {
		min-block-size: 2.5rem;
		padding-inline: var(--space-4);
		font: inherit;
		font-weight: 700;
		font-size: 0.9rem;
		color: var(--c-accent-text);
		background: var(--c-accent-grad);
		border: 0;
		border-radius: 999px;
		box-shadow: var(--c-glow);
		cursor: pointer;
		transition:
			filter var(--duration-fast) var(--ease-out),
			transform var(--duration-fast) var(--ease-out);
	}
	.signin:hover {
		filter: brightness(1.08);
	}
	.signin:active {
		transform: scale(0.97);
	}
	.circle:focus-visible,
	.icon:focus-visible,
	.level:focus-visible,
	.signin:focus-visible {
		outline: 2px solid var(--c-focus);
		outline-offset: 2px;
	}
	/* Phones: the guest banner below already has Sign in, and the level name gives way before anything overflows. */
	@media (max-width: 40rem) {
		.signin {
			display: none;
		}
		.bar {
			gap: var(--space-2);
		}
	}
	@media (max-width: 22.5rem) {
		.name {
			display: none;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.circle,
		.icon,
		.level,
		.signin {
			transition: none;
		}
	}
</style>
