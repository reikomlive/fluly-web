<script lang="ts">
	// Port of WebLanguageOnboardingScreen (apps/fluly/lib/web_language_onboarding_screen.dart) with its mini-lesson step
	// (StepMiniLesson: level, first phrase, quiz; StepFirstActivity: the guided lesson for B1 and above or for languages
	// without a starter phrase) and the birth-date age gate (StepBirthday + age_gate.dart).
	// Guests store the choice in the shared Flutter preference keys; signed-in people update users/{uid} exactly like
	// AuthTargetLanguageChanged / AuthLanguageLevelChanged. Like Flutter, the birthday is only checked, never saved.
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { onMount } from 'svelte';
	import { track } from '$lib/analytics/lite';
	import { MINIMUM_AGE, ageOn, birthDateStatus, mustDeleteBlockedAccount } from '$lib/domain/age-gate';
	import type { LessonCard, Section } from '$lib/domain/card';
	import { difficultyRank, pickFirstLesson, targetDifficultyFor } from '$lib/domain/first-lesson';
	import { AVAILABLE_LANGUAGES } from '$lib/domain/language-data';
	import { getLangCode } from '$lib/domain/language';
	import { AGE_GATE_BLOCKED_KEY, isAgeGateBlocked, markComplete, resolveLevelCode, saveGuestSetup } from '$lib/domain/onboarding';
	import { tabLocation } from '$lib/domain/routing';
	import { i18n } from '$lib/state/i18n.svelte';
	import { preferences } from '$lib/state/preferences.svelte';
	import { session } from '$lib/state/session.svelte';
	import { browserPrefs } from '$lib/storage/prefs';
	import Button from '$lib/ui/Button.svelte';
	import { loadHead } from '../home/catalog-client';
	import { LEVEL_OPTIONS, findMiniLesson, hasStarterPath } from './mini-lesson';

	const t = i18n.t;
	// Flutter Web passes an empty {flag} (flag emoji do not render everywhere): drop the doubled space it leaves and the space before a full stop.
	const noFlag = (text: string) => text.replace(/ {2,}/g, ' ').replace(/ ([.!])/g, '$1').trim();
	type Step = 'language' | 'birthday' | 'level' | 'phrase' | 'quiz' | 'guided';
	let step = $state<Step>('language');
	let blocked = $state(isAgeGateBlocked(browserPrefs()));
	let language = $state<string | null>(null);
	let level = $state('A1');
	let query = $state('');
	let saving = $state(false);
	let error = $state('');
	// birthday (kept only in this component: never saved)
	let birth = $state('');
	let birthError = $state('');
	// quiz
	let picked = $state<number | null>(null);
	let spoken = $state(false);
	let spokenWord = $state<number | null>(null);
	// guided first lesson
	let guided = $state<LessonCard | null>(null);
	let guidedLoading = $state(false);

	// stepCompleted rows carry the seconds spent on the step (the backend requires an integer 0..3600).
	let stepStart = Date.now();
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
	const nameOf = (code: string) => AVAILABLE_LANGUAGES.find(([c]) => c === code)?.[1] ?? code;
	const destination = $derived(tabLocation(page.url.search, '/home'));
	const lesson = $derived(language ? findMiniLesson(language) : null);
	const existingBirth = $derived(session.status === 'signed-in' ? (session.profile?.birthDate ?? null) : null);
	const today = new Date();
	const pad = (n: number) => String(n).padStart(2, '0');
	const maxDate = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;
	const parts = (v: string) => {
		const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
		return m ? { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) } : null;
	};
	const birthParts = $derived(parts(birth));
	const status = $derived(birthParts ? birthDateStatus(birthParts, new Date()) : 'invalid');
	const age = $derived(birthParts && status !== 'invalid' ? ageOn(birthParts, new Date()) : null);
	// The progress bar of the mini lesson: level, phrase, quiz (Flutter Web shows n/3).
	const subStep = $derived(step === 'level' ? 1 : step === 'phrase' ? 2 : step === 'quiz' ? 3 : 0);

	async function blockUnderAge() {
		browserPrefs().setBool(AGE_GATE_BLOCKED_KEY, true);
		blocked = true;
		// "I have an account" can create a new account before this check. Remove it, but never an established account
		// because of a mistyped date (AuthDeleteAccount only when the profile has no language level yet).
		if (session.status === 'signed-in' && mustDeleteBlockedAccount(session.profile?.languageLevels ?? {})) {
			try {
				const backend = await session.start();
				await backend.deleteAccount();
			} catch {
				// The blocked screen offers "Sign out".
			}
		}
	}

	async function chooseLanguage(code: string) {
		language = code;
		trackStep('stepCompleted', 'targetLanguage');
		track('language', { detail: code.toLowerCase() });
		if (existingBirth) {
			// Flutter prefills the step with the stored date and checks it as well.
			const d = new Date(existingBirth);
			if (birthDateStatus({ year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() }, new Date()) === 'under') {
				await blockUnderAge();
				return;
			}
		}
		if (!existingBirth) {
			step = 'birthday';
			trackStep('stepViewed', 'ageCheck');
		} else {
			step = 'level';
			trackStep('stepViewed', 'miniLesson');
		}
	}

	async function submitBirthday(e: SubmitEvent) {
		e.preventDefault();
		birthError = '';
		if (status === 'invalid') {
			birthError = t('Please enter a valid date.');
			return;
		}
		if (status === 'under') {
			// Remembered so someone cannot simply go back and pick an earlier year.
			await blockUnderAge();
			return;
		}
		trackStep('stepCompleted', 'ageCheck');
		step = 'level';
		trackStep('stepViewed', 'miniLesson');
	}

	function afterLevel() {
		if (language && hasStarterPath(language, level)) {
			track('miniStarted');
			step = 'phrase';
		} else {
			step = 'guided';
			void loadGuided();
		}
	}

	/** StepFirstActivity._loadLesson with earlyStarter: only the bundled catalog, the learner's language, the learner's own level. */
	async function loadGuided() {
		if (!language) return;
		const code = getLangCode(language);
		const target = targetDifficultyFor(level);
		guided = null;
		guidedLoading = true;
		const sources: Section[] = ['guided', 'audio', 'stories'];
		for (const section of sources) {
			const cards = await Promise.race([loadHead(code, section), new Promise<LessonCard[]>((r) => setTimeout(() => r([]), 4000))]);
			const match = pickFirstLesson(
				cards.filter((c) => getLangCode(c.language) === code && difficultyRank(c.difficulty) === difficultyRank(target)),
				target
			);
			if (match) {
				guided = match;
				break;
			}
		}
		guidedLoading = false;
	}

	async function speak(text: string) {
		if (spoken) return;
		const { Tts } = await import('$lib/features/playback/tts');
		spoken = true;
		try {
			await new Tts().speak(text, language ?? 'en');
		} catch {
			// Audio fails gracefully when there is no speech engine.
		}
		spoken = false;
	}

	function tapWord(i: number, word: string) {
		spokenWord = i;
		void speak(word);
	}

	function answer(i: number) {
		if (picked !== null && picked === lesson?.correctIndex) return;
		picked = i;
		if (i === lesson?.correctIndex) track('miniCompleted');
	}

	/** Saves the setup, then goes to the app or, for "Start Guided Lesson", straight into the lesson. */
	async function save(openLesson?: string) {
		if (!language || saving) return;
		saving = true;
		error = '';
		const code = language.toLowerCase();
		const lvl = resolveLevelCode(level);
		try {
			const prefs = browserPrefs();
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
				await session.refreshProfile();
			} else {
				saveGuestSetup(prefs, code, lvl);
			}
			track('level', { detail: lvl.toLowerCase() });
			trackStep('stepCompleted', 'miniLesson');
			track('onboardingCompleted');
			if (openLesson) {
				// Navigate first: once the completion flag is visible the route guard would send us to the app instead.
				await goto(`/lesson/${encodeURIComponent(openLesson)}`, { replaceState: true });
				session.touchPreferences();
			} else {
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

{#snippet progress()}
	{#if subStep > 0}
		<div class="progress">
			<progress max="3" value={subStep} aria-label={t('{current}/{total}', { current: subStep, total: 3 })}></progress>
			<span class="sub">{t('{current}/{total}', { current: subStep, total: 3 })}</span>
		</div>
	{/if}
{/snippet}

{#if blocked}
	<section class="box" data-testid="age-blocked">
		<h1>{t("We can't create your account")}</h1>
		<p>{t('You need to be at least {age} to use Fluly.', { age: MINIMUM_AGE })}</p>
		<p><a href="/about" data-sveltekit-reload>{t('Entered the wrong date? Contact us')}</a></p>
		{#if session.status === 'signed-in'}<Button onclick={() => session.signOut()}>{t('Sign out')}</Button>{/if}
	</section>
{:else if step === 'language'}
	<section class="box" aria-labelledby="pick">
		<h1 id="pick">{t('What do you want to learn?')}</h1>
		<label class="search">{t('Search')}<input type="search" bind:value={query} data-testid="lang-search" /></label>
		<ul class="langs" data-testid="languages">
			{#each shown as [code, name] (code)}
				<li>
					<button type="button" class="lang" onclick={() => chooseLanguage(code)} data-testid={`lang-${code}`}>
						{name}<span class="sub">{findMiniLesson(code) ? t('Starter lesson available') : t('Starter lesson unavailable')}</span>
					</button>
				</li>
			{/each}
		</ul>
	</section>
{:else if step === 'birthday'}
	<section class="box" aria-labelledby="bd-h">
		<h1 id="bd-h">{t("When's your birthday?")}</h1>
		<p class="sub">{t("We ask to confirm you're old enough to use Fluly. Your birthday isn't saved to your profile.")}</p>
		<form onsubmit={submitBirthday}>
			<label>
				{t('Birthday')}
				<input type="date" bind:value={birth} min="1900-01-01" max={maxDate} required data-testid="b-date" />
			</label>
			{#if age !== null}
				<p class="sub" data-testid="b-age">{t('{age} years old', { age })}</p>
				<div><Button variant="quiet" onclick={() => ((birth = ''), (birthError = ''))} data-testid="b-clear">{t('Clear date')}</Button></div>
			{/if}
			{#if birthError}<p role="alert" class="err">{birthError}</p>{/if}
			<div class="actions">
				<Button variant="quiet" onclick={() => ((step = 'language'), (language = null))}>{t('Back')}</Button>
				<Button type="submit" variant="primary" disabled={age === null} data-testid="b-next">{t('Continue')}</Button>
			</div>
		</form>
	</section>
{:else if step === 'level' && language}
	<section class="box" aria-labelledby="lvl">
		{@render progress()}
		<h1 id="lvl">{noFlag(t('What is your level in {language} {flag}?', { language: nameOf(language), flag: '' }))}</h1>
		<p class="sub">{t("Be honest – we'll adapt every video and lesson to you")}</p>
		<div class="levels" role="radiogroup" aria-labelledby="lvl">
			{#each LEVEL_OPTIONS as [code, name, desc] (code)}
				<label class:on={level === code}>
					<input type="radio" name="level" value={code} bind:group={level} data-testid={`level-${code}`} />
					<span><strong>{code}</strong> {t(name)}<span class="sub">{t(desc)}</span></span>
				</label>
			{/each}
		</div>
		<div class="actions">
			<Button variant="quiet" onclick={() => (step = existingBirth ? 'language' : 'birthday')}>{t('Back')}</Button>
			<Button variant="primary" onclick={afterLevel} disabled={saving} data-testid="start">{t('Save Level & Continue')}</Button>
		</div>
		{#if error}<p role="alert" class="err">{error}</p>{/if}
	</section>
{:else if step === 'phrase' && language && lesson}
	<section class="box" aria-labelledby="ph">
		{@render progress()}
		<h1 id="ph">{noFlag(t('Learn your first phrase in {language} {flag}', { language: nameOf(language), flag: '' }))}</h1>
		<p class="sub">{t('Tap words to hear their pronunciation')}</p>
		<div class="card">
			<p class="phrase" lang={language} data-testid="mini-phrase">{lesson.phrase}</p>
			<p class="pron">{lesson.pronunciation}</p>
			<Button onclick={() => speak(lesson.phrase)} disabled={spoken} data-testid="mini-speak">{t('Play')}</Button>
			<p>{lesson.translation}</p>
			<ul class="words">
				{#each lesson.words as [word, meaning], i (word)}
					<li>
						<button type="button" class="word" class:on={spokenWord === i} lang={language} onclick={() => tapWord(i, word)} data-testid={`mini-word-${i}`}>{word}</button>
						<span class="sub">{meaning}</span>
					</li>
				{/each}
			</ul>
		</div>
		<div class="actions">
			<Button variant="quiet" onclick={() => (step = 'level')}>{t('Back')}</Button>
			<Button variant="primary" onclick={() => (step = 'quiz')} data-testid="mini-next">{t('Check My Understanding')}</Button>
		</div>
	</section>
{:else if step === 'quiz' && language && lesson}
	<section class="box" aria-labelledby="qz">
		{@render progress()}
		<p class="sub">{t('Quick check')}</p>
		<p class="sub">{noFlag(t('Check what you just learned in {language} {flag}', { language: nameOf(language), flag: '' }))}</p>
		<h1 id="qz">{lesson.quizQuestion}</h1>
		<div><Button onclick={() => speak(lesson.phrase)} disabled={spoken}>{t('Play')}</Button></div>
		<div class="opts" role="group" aria-labelledby="qz">
			{#each lesson.options as opt, i (opt)}
				<button type="button" class="lang" class:right={picked === i && i === lesson.correctIndex} class:wrong={picked === i && i !== lesson.correctIndex} aria-pressed={picked === i} onclick={() => answer(i)} data-testid={`quiz-${i}`}>{opt}</button>
			{/each}
		</div>
		<p role="status" data-testid="quiz-result">{picked === null ? '' : picked === lesson.correctIndex ? t('Correct!') : t('Try again')}</p>
		<div class="actions">
			<Button variant="quiet" onclick={() => (step = 'phrase')}>{t('Back')}</Button>
			<!-- Like Flutter, Continue is not gated on a correct answer. -->
			<Button variant="primary" onclick={() => save()} disabled={saving} data-testid="quiz-finish">{t('Continue')}</Button>
		</div>
		{#if error}<p role="alert" class="err">{error}</p>{/if}
	</section>
{:else if step === 'guided' && language}
	<section class="box" aria-labelledby="gd">
		<div class="actions between">
			<Button variant="quiet" onclick={() => (step = 'level')}>{t('Back')}</Button>
			<Button variant="quiet" onclick={() => save()} disabled={saving} data-testid="guided-skip">{t('Skip')}</Button>
		</div>
		<h1 id="gd">{t('Your First Guided Lesson 🎬')}</h1>
		<p class="sub">{noFlag(t('Step into your first lesson in {language} {flag}. We’ll guide you through tapping any word to see an instant translation, listening to native dialogue, and building your vocabulary.', { language: nameOf(language), flag: '' }))}</p>
		{#if guidedLoading}
			<p role="status" class="sub">…</p>
		{:else if guided}
			<button type="button" class="card guided" onclick={() => save(guided?.id)} disabled={saving} data-testid="guided-card">
				{#if guided.imageUrl}<img src={guided.imageUrl} alt="" loading="lazy" />{/if}
				<strong>{guided.title}</strong>
				<span class="sub">{guided.difficulty}</span>
				<span class="sub">{t('Ready to play • Tap to start')}</span>
			</button>
		{:else}
			<p data-testid="guided-none">{t('No guided lesson is available at this level yet.')}</p>
		{/if}
		<ul class="powers">
			<li><strong>{t('Interactive Tap to Translate')}</strong><span class="sub">{t('We’ll show you how to tap any word in the video to hear and translate it instantly.')}</span></li>
			<li><strong>{t('Real Native Dialogue')}</strong><span class="sub">{t('Learn how native speakers really talk with synchronized video and audio.')}</span></li>
			<li><strong>{t('Smart Spaced-Repetition Deck')}</strong><span class="sub">{t('Save new words to your deck to help you remember them over time.')}</span></li>
		</ul>
		<div class="actions">
			<Button variant="primary" onclick={() => save(guided?.id)} disabled={guidedLoading || saving} data-testid="guided-start">{guided ? t('Start Guided Lesson') : t('Continue')}</Button>
		</div>
		{#if error}<p role="alert" class="err">{error}</p>{/if}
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
	.search,
	form label {
		display: grid;
		gap: var(--space-1);
	}
	form {
		display: grid;
		gap: var(--space-3);
	}
	input[type='search'],
	select {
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
	.levels,
	.opts {
		display: grid;
		gap: var(--space-2);
	}
	.levels label {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		min-block-size: 2.75rem;
		padding: var(--space-2) var(--space-4);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
		background: var(--c-surface);
	}
	.levels label.on {
		border-color: var(--c-accent);
		outline: 2px solid var(--c-accent);
	}
	.phrase {
		font-size: 1.75rem;
		font-weight: 700;
		margin: 0;
	}
	.words,
	.powers {
		margin: 0;
		padding-inline-start: 1.25rem;
		display: grid;
		gap: var(--space-2);
	}
	.card {
		display: grid;
		gap: var(--space-2);
		padding: var(--space-4);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
		background: var(--c-surface);
	}
	.guided {
		text-align: start;
		font: inherit;
		color: inherit;
		cursor: pointer;
	}
	.guided img {
		inline-size: 100%;
		max-block-size: 12rem;
		object-fit: cover;
		border-radius: var(--radius);
	}
	.pron {
		margin: 0;
		color: var(--c-accent);
		font-weight: 600;
	}
	.word {
		font: inherit;
		font-weight: 700;
		color: inherit;
		background: none;
		border: 0;
		border-block-end: 2px dotted var(--c-border);
		cursor: pointer;
		min-block-size: 2rem;
	}
	.word.on {
		border-block-end-color: var(--c-accent);
	}
	.progress {
		display: flex;
		align-items: center;
		gap: var(--space-3);
	}
	.progress progress {
		flex: 1;
	}
	.between {
		justify-content: space-between;
	}
	.right {
		border-color: var(--c-accent);
		outline: 2px solid var(--c-accent);
	}
	.wrong {
		border-color: var(--c-error);
	}
	.actions {
		display: flex;
		gap: var(--space-2);
		justify-content: flex-end;
	}
	.err {
		color: var(--c-error);
	}
</style>
