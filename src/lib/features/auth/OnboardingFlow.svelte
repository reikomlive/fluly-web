<script lang="ts">
	// Web onboarding (product decision, 2026-11-29, differs from Flutter mobile): pick a language and go straight into a
	// first lesson. There is no birth-date question and no level, phrase, quiz or guided-lesson screen.
	// Guests store the choice in the shared Flutter preference keys; signed-in people update users/{uid} exactly like
	// AuthTargetLanguageChanged / AuthLanguageLevelChanged.
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { onMount } from 'svelte';
	import { track } from '$lib/analytics/lite';
	import type { LessonCard, Section } from '$lib/domain/card';
	import { difficultyRank, pickFirstLesson, targetDifficultyFor } from '$lib/domain/first-lesson';
	import { AVAILABLE_LANGUAGES } from '$lib/domain/language-data';
	import { getLangCode } from '$lib/domain/language';
	import { markComplete, resolveLevelCode, saveGuestSetup } from '$lib/domain/onboarding';
	import { tabLocation } from '$lib/domain/routing';
	import { i18n } from '$lib/state/i18n.svelte';
	import { preferences } from '$lib/state/preferences.svelte';
	import { session } from '$lib/state/session.svelte';
	import { browserPrefs } from '$lib/storage/prefs';
	import Button from '$lib/ui/Button.svelte';
	import { loadHead } from '../home/catalog-client';

	const t = i18n.t;
	type Step = 'language' | 'starting';
	let step = $state<Step>('language');
	let language = $state<string | null>(null);
	let level = $state('A1');
	let query = $state('');
	let saving = $state(false);
	let error = $state('');
	let guided = $state<LessonCard | null>(null);

	// stepCompleted rows carry the seconds spent on the step (the backend requires an integer 0..3600).
	let stepStart = Date.now();
	// Step names must be ones the analytics ledger accepts (analytics-functions/ledger.mjs `steps`).
	const trackStep = (e: 'stepViewed' | 'stepCompleted', name: string) => {
		track(e, e === 'stepCompleted' ? { detail: name, value: Math.min(3600, Math.round((Date.now() - stepStart) / 1000)) } : { detail: name });
		if (e === 'stepViewed') stepStart = Date.now();
	};
	onMount(() => {
		track('onboardingStarted');
		trackStep('stepViewed', 'targetLanguage');
	});

	const PRIORITY = 13;
	const sorted = [...AVAILABLE_LANGUAGES.slice(0, PRIORITY), ...AVAILABLE_LANGUAGES.slice(PRIORITY).sort((a, b) => a[1].localeCompare(b[1]))];
	const shown = $derived(
		query.trim() === '' ? sorted : sorted.filter(([code, name]) => name.toLowerCase().includes(query.trim().toLowerCase()) || code === query.trim().toLowerCase())
	);
	const destination = $derived(tabLocation(page.url.search, '/home'));

	async function chooseLanguage(code: string) {
		if (step !== 'language') return;
		language = code;
		trackStep('stepCompleted', 'targetLanguage');
		track('language', { detail: code.toLowerCase() });
		// Picking a language goes straight into a first lesson at the learner's level (the stored one for that language,
		// else A1); with no bundled lesson for it, the setup is saved and the app opens.
		const levels = session.status === 'signed-in' ? (session.profile?.languageLevels ?? {}) : {};
		const stored = Object.entries(levels).find(([k]) => k.toLowerCase() === code.toLowerCase())?.[1];
		level = resolveLevelCode(stored);
		step = 'starting';
		trackStep('stepViewed', 'firstActivity');
		guided = await findFirstLesson(code);
		await save(guided?.id);
	}

	/** StepFirstActivity._loadLesson with earlyStarter: only the bundled catalog, the learner's language, the learner's own level. */
	async function findFirstLesson(lang: string): Promise<LessonCard | null> {
		const code = getLangCode(lang);
		const target = targetDifficultyFor(level);
		const sources: Section[] = ['guided', 'audio', 'stories'];
		for (const section of sources) {
			const cards = await Promise.race([loadHead(code, section), new Promise<LessonCard[]>((r) => setTimeout(() => r([]), 4000))]);
			const match = pickFirstLesson(
				cards.filter((c) => getLangCode(c.language) === code && difficultyRank(c.difficulty) === difficultyRank(target)),
				target
			);
			if (match) return match;
		}
		return null;
	}

	/** Saves the setup, then opens the first lesson, or the app when there is none. */
	async function save(openLesson?: string) {
		if (!language || saving) return;
		saving = true;
		error = '';
		const code = language.toLowerCase();
		const lvl = resolveLevelCode(level);
		try {
			const prefs = browserPrefs();
			let refresh = false;
			if (session.status === 'signed-in' && session.user && session.profile) {
				const backend = await session.start();
				const p = session.profile;
				const targets = p.targetLanguages.includes(code) ? [...p.targetLanguages] : [...p.targetLanguages, code];
				const levels = { ...Object.fromEntries(Object.entries(p.languageLevels).map(([k, v]) => [k.toLowerCase(), v])) };
				const updates: Record<string, unknown> = { currentLanguage: code, targetLanguages: targets };
				levels[code] = lvl;
				updates.languageLevels = levels;
				if (p.nativeLanguage.trim() === '') updates.nativeLanguage = preferences.uiLocale;
				await backend.updateProfile(session.user.uid, updates);
				markComplete(prefs, session.user.uid);
				refresh = true;
			} else {
				saveGuestSetup(prefs, code, lvl);
			}
			track('level', { detail: lvl.toLowerCase() });
			trackStep('stepCompleted', 'firstActivity');
			track('onboardingCompleted');
			if (openLesson) {
				// Navigate before the session sees the saved setup: once it does, the route guard sends /onboarding to the app.
				await goto(`/lesson/${encodeURIComponent(openLesson)}`, { replaceState: true });
				if (refresh) await session.refreshProfile().catch(() => {});
				session.touchPreferences();
			} else {
				if (refresh) await session.refreshProfile();
				session.touchPreferences();
				await goto(destination, { replaceState: true });
			}
		} catch {
			error = t('We could not save your setup. Please try again.');
			saving = false;
		}
	}
</script>

<svelte:head>
	<title>Get started | Fluly</title>
	<meta name="robots" content="noindex" />
</svelte:head>

{#if step === 'language'}
	<section class="box" aria-labelledby="pick">
		<h1 id="pick">{t('What do you want to learn?')}</h1>
		<label class="search">{t('Search')}<input type="search" bind:value={query} data-testid="lang-search" /></label>
		<ul class="langs" data-testid="languages">
			{#each shown as [code, name] (code)}
				<li>
					<button type="button" class="lang" onclick={() => chooseLanguage(code)} data-testid={`lang-${code}`}>{name}</button>
				</li>
			{/each}
		</ul>
	</section>
{:else}
	<section class="box" data-testid="onboarding-starting">
		<p role="status" class="sub">…</p>
		{#if error}<p role="alert" class="err">{error}</p><Button variant="primary" onclick={() => save(guided?.id)} disabled={saving}>{t('Continue')}</Button>{/if}
	</section>
{/if}

<style>
	.box {
		display: grid;
		gap: var(--space-4);
		max-inline-size: 32.5rem;
		margin: var(--space-8) auto;
		padding-inline: var(--space-4);
	}
	h1 {
		margin: 0;
	}
	.search {
		display: grid;
		gap: var(--space-1);
	}
	input[type='search'] {
		min-block-size: 2.75rem;
		padding-inline: var(--space-3);
		font: inherit;
		color: inherit;
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
	}
	.langs {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		gap: var(--space-2);
		max-block-size: 28rem;
		overflow-y: auto;
	}
	.lang {
		display: grid;
		inline-size: 100%;
		min-block-size: 2.75rem;
		padding-inline: var(--space-4);
		text-align: start;
		font: inherit;
		color: inherit;
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
		cursor: pointer;
	}
	.sub {
		display: block;
		color: var(--c-muted);
		font-size: 0.875rem;
	}
	.err {
		color: var(--c-error);
	}
</style>
