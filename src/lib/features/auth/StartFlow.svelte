<script lang="ts">
	// "Get started" on the landing page: language, level, then a first lesson as a guest (no sign-in). Its own small route so the landing
	// page ships no script. The setup is saved on the same shared Flutter keys as the web onboarding (saveGuestSetup), so Home, the
	// recommendations and a later sign-up pick it up; the native language is whatever the browser says (changeable later in Settings).
	import { goto } from '$app/navigation';
	import { onMount, tick } from 'svelte';
	import { track } from '$lib/analytics/lite';
	import type { LessonCard } from '$lib/domain/card';
	import { START_LEVELS, pickStartLesson, targetDifficultyFor } from '$lib/domain/first-lesson';
	import { languageFlag } from '$lib/domain/flags';
	import { getLangCode } from '$lib/domain/language';
	import { searchLanguages } from '$lib/domain/language-list';
	import { saveGuestSetup } from '$lib/domain/onboarding';
	import { readSignedInHint } from '$lib/state/hint';
	import { i18n } from '$lib/state/i18n.svelte';
	import { preferences } from '$lib/state/preferences.svelte';
	import { session } from '$lib/state/session.svelte';
	import { browserPrefs } from '$lib/storage/prefs';
	import { loadAll } from '../home/catalog-client';

	const t = i18n.t;
	type Step = 'language' | 'level' | 'starting';
	let step = $state<Step>('language');
	let code = $state('');
	let query = $state('');
	let levelHeading = $state<HTMLElement>();
	let languageHeading = $state<HTMLElement>();
	const shown = $derived(searchLanguages(query, preferences.nativeLanguage));
	const name = $derived(searchLanguages('').find(([c]) => c === code)?.[1] ?? code);

	let stepStart = Date.now();
	// Step names must be ones the analytics ledger accepts (the same as the onboarding).
	const stepRow = (e: 'stepViewed' | 'stepCompleted', detail: string) => {
		track(e, e === 'stepCompleted' ? { detail, value: Math.min(3600, Math.round((Date.now() - stepStart) / 1000)) } : { detail });
		if (e === 'stepViewed') stepStart = Date.now();
	};
	onMount(() => {
		// Someone who is signed in has no use for the guest start: the app.
		if (readSignedInHint()) {
			void goto('/home', { replaceState: true });
			return;
		}
		track('onboardingStarted');
		stepRow('stepViewed', 'targetLanguage');
	});

	async function chooseLanguage(c: string) {
		code = c;
		stepRow('stepCompleted', 'targetLanguage');
		track('language', { detail: c });
		step = 'level';
		await tick();
		levelHeading?.focus();
	}
	async function back() {
		step = 'language';
		stepStart = Date.now();
		await tick();
		languageHeading?.focus();
	}
	async function chooseLevel(level: (typeof START_LEVELS)[number]) {
		if (step !== 'level') return;
		step = 'starting';
		track('level', { detail: level.code.toLowerCase() });
		stepRow('stepViewed', 'firstActivity');
		const cards = await Promise.race([loadAll(code), new Promise<LessonCard[]>((r) => setTimeout(() => r([]), 4000))]);
		const lesson = pickStartLesson(cards, code, targetDifficultyFor(level.code), getLangCode);
		saveGuestSetup(browserPrefs(), code, level.code);
		stepRow('stepCompleted', 'firstActivity');
		track('onboardingCompleted');
		// Navigate before the session sees the saved setup (the route guard would otherwise move a guest with a language away from here).
		// No bundled lesson for this language: its home, never a dead end.
		await goto(lesson ? `/lesson/${encodeURIComponent(lesson.id)}` : '/home', { replaceState: true });
		session.touchPreferences();
	}
</script>

<svelte:head>
	<title>Get started | Fluly</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<div class="box" data-testid="start" data-step={step}>
	{#if step === 'language'}
		<h1 id="pick" tabindex="-1" bind:this={languageHeading}>{t('What do you want to learn?')}</h1>
		<label class="search">
			<span class="vh">{t('Search languages...')}</span>
			<!-- svelte-ignore a11y_autofocus -->
			<input type="search" bind:value={query} placeholder={t('Search languages...')} autofocus autocomplete="off" onkeydown={(e) => e.key === 'Enter' && shown.length === 1 && chooseLanguage(shown[0][0])} data-testid="start-search" />
		</label>
		{#if shown.length === 0}
			<p class="none" role="status" data-testid="start-none">{t('No languages found')}</p>
		{:else}
			<ul class="langs" data-testid="start-languages" aria-labelledby="pick">
				{#each shown as [c, n] (c)}
					<li>
						<button type="button" class="lang" onclick={() => chooseLanguage(c)} data-testid={`start-lang-${c}`}>
							<span class="flag" aria-hidden="true">{languageFlag(c)}</span>
							<span class="name">{n}</span>
							<svg class="go" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>
						</button>
					</li>
				{/each}
			</ul>
		{/if}
	{:else if step === 'level'}
		<h1 id="level" tabindex="-1" bind:this={levelHeading}>{t('What is your level in {language} {flag}?', { language: name, flag: languageFlag(code) })}</h1>
		<ul class="levels" aria-labelledby="level" data-testid="start-levels">
			{#each START_LEVELS as l (l.id)}
				<li>
					<button type="button" class="level" onclick={() => chooseLevel(l)} data-testid={`start-level-${l.id}`}>
						<span class="name">{t(l.label)}</span>
						<span class="cefr" dir="ltr">{l.cefr}</span>
					</button>
				</li>
			{/each}
		</ul>
		<button type="button" class="back" onclick={back} data-testid="start-back">{t('Back')}</button>
	{:else}
		<p class="starting" role="status" data-testid="start-starting">{t('Loading...')}</p>
	{/if}
</div>

<style>
	.box {
		display: grid;
		gap: var(--space-4);
		max-inline-size: 32.5rem;
		margin: var(--space-6) auto var(--space-8);
		padding-inline: var(--space-4);
	}
	h1 {
		margin: 0;
		font-size: 1.5rem;
		line-height: 1.25;
		text-wrap: balance;
	}
	h1:focus {
		outline: none;
	}
	.vh {
		position: absolute;
		inline-size: 1px;
		block-size: 1px;
		overflow: hidden;
		clip-path: inset(50%);
	}
	input[type='search'] {
		inline-size: 100%;
		box-sizing: border-box;
		min-block-size: 2.75rem;
		padding-inline: var(--space-3);
		font: inherit;
		color: inherit;
		background: var(--c-surface-subtle);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
	}
	input[type='search']:focus-visible {
		outline: 2px solid var(--c-focus);
		outline-offset: 1px;
	}
	.langs,
	.levels {
		display: grid;
		gap: var(--space-2);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.langs {
		max-block-size: min(30rem, 60dvh);
		overflow-y: auto;
	}
	.lang,
	.level {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		inline-size: 100%;
		box-sizing: border-box;
		min-block-size: 3rem;
		padding: var(--space-2) var(--space-4);
		font: inherit;
		color: inherit;
		text-align: start;
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
		cursor: pointer;
	}
	.lang:hover,
	.level:hover {
		background: var(--c-accent-soft);
	}
	.lang:focus-visible,
	.level:focus-visible,
	.back:focus-visible {
		outline: 2px solid var(--c-focus);
		outline-offset: 2px;
	}
	.name {
		flex: 1;
		font-weight: 600;
	}
	.flag {
		font-size: 1.4rem;
		line-height: 1;
	}
	.go {
		inline-size: 1.1rem;
		fill: none;
		stroke: var(--c-muted);
		stroke-width: 2;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	:global([dir='rtl']) .go {
		transform: scaleX(-1);
	}
	.level {
		min-block-size: 3.75rem;
	}
	.cefr {
		color: var(--c-muted);
		font-size: 0.875rem;
	}
	.back {
		justify-self: start;
		min-block-size: 2.75rem;
		padding-inline: 0;
		font: inherit;
		color: var(--c-muted);
		background: none;
		border: 0;
		cursor: pointer;
		text-decoration: underline;
	}
	.none,
	.starting {
		margin: 0;
		color: var(--c-muted);
		text-align: center;
	}
	.starting {
		padding-block: var(--space-8);
	}
</style>
