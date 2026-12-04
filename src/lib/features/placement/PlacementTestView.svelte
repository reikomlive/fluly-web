<script lang="ts">
	// /placement-test?lang=<language>&level=<cefr>: PlacementTestView and PlacementResultView. The inputs Flutter passes as router `extra`
	// (nativeLanguage, targetLanguage, targetLevelToCheck, userId) come from the URL query and the signed-in profile instead.
	// Uses only reviewed (human approved) items; without enough of them the test is unavailable and the person starts at the chosen level.
	import { goto } from '$app/navigation';
	import { onDestroy } from 'svelte';
	import { track } from '$lib/analytics/lite';
	import { getLangCode } from '$lib/domain/language';
	import {
		PlacementEngine, PLACEMENT_DOMAINS, cefrForTheta, confidenceOf, correctAnswers, initialAssessmentDocs, learnerPriorDoc, lowerTheta, normalizedLevel,
		overallConfidence, overallLevel, parsePlacementItem, isMeasurementApproved, thetaForCefr, upperTheta, type PlacementAssessment, type PlacementDomain, type PlacementItem
	} from '$lib/domain/placement';
	import { resolveDisplayLevel } from '$lib/domain/xp';
	import { getBackend } from '$lib/firebase/backend';
	import { i18n } from '$lib/state/i18n.svelte';
	import { session } from '$lib/state/session.svelte';
	import Button from '$lib/ui/Button.svelte';
	import SignInDialog from '../auth/SignInDialog.svelte';
	import type { LessonCard } from '$lib/domain/card';

	const t = i18n.t;
	type Phase = 'loading' | 'assessing' | 'unavailable' | 'result' | 'error';
	const LABEL: Record<PlacementDomain, string> = { vocabulary: 'Vocabulary', grammar: 'Grammar', reading: 'Reading', listening: 'Listening' };

	let phase = $state<Phase>('loading');
	let engine: PlacementEngine | null = null;
	let item = $state.raw<PlacementItem | null>(null);
	let answered = $state(0);
	let maxItems = $state(20);
	let selected = $state<number | null>(null);
	let locked = $state(false);
	let audioLoading = $state(false);
	let audioFailed = $state(false);
	let assessment = $state.raw<PlacementAssessment | null>(null);
	let error = $state('');
	let signIn = $state(false);
	let saving = $state(false);
	/** PlacementTestView._suggestedLesson */
	let suggested = $state.raw<LessonCard | null>(null);
	let startedAt = Date.now();
	let started = false;
	let audio: HTMLAudioElement | null = null;
	let alive = true;

	const params = typeof location === 'undefined' ? new URLSearchParams() : new URLSearchParams(location.search);
	const uid = $derived(session.user?.uid ?? '');
	const targetLanguage = $derived(params.get('lang')?.trim() || session.profile?.currentLanguage || '');
	const code = $derived(getLangCode(targetLanguage).toLowerCase());
	const targetLevel = $derived(params.get('level')?.trim() || session.profile?.languageLevels?.[(session.profile?.currentLanguage ?? '').toLowerCase()] || 'A1');
	const selectedLevel = $derived(cefrForTheta(thetaForCefr(targetLevel)).toLowerCase());

	$effect(() => {
		if (session.status === 'signed-in' && !started && code !== '') {
			started = true;
			void loadBank();
		}
	});
	onDestroy(() => {
		alive = false;
		audio?.pause();
		if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel();
	});

	async function loadBank() {
		phase = 'loading';
		error = '';
		try {
			const backend = await getBackend();
			const docs = await backend.loadPlacementBank(code);
			const approved: PlacementItem[] = [];
			for (const d of docs) {
				try {
					const it = parsePlacementItem(d.id, code, d.data);
					if (isMeasurementApproved(it)) approved.push(it);
				} catch {
					// a malformed document is rejected, as in Flutter
				}
			}
			if (!alive) return;
			const e = new PlacementEngine({ items: approved, language: code, initialLevel: targetLevel });
			if (!e.hasMinimumCoverage) {
				phase = 'unavailable';
				return;
			}
			engine = e;
			maxItems = e.maximumItems;
			phase = 'assessing';
			next();
		} catch (err) {
			if (!alive) return;
			phase = 'error';
			error = String((err as Error)?.message ?? err);
		}
	}

	function next() {
		const it = engine?.nextItem() ?? null;
		item = it;
		selected = null;
		locked = false;
		audioLoading = false;
		audioFailed = false;
		startedAt = Date.now();
		answered = engine?.responses.length ?? 0;
		if (it === null) void complete();
		else if (it.format === 'listeningMultipleChoice') queueMicrotask(() => void play(it));
	}

	async function play(it: PlacementItem) {
		if (!alive || item !== it || audioLoading || locked) return;
		audioLoading = true;
		audioFailed = false;
		const text = it.audioText?.trim() ?? '';
		const url = it.audioUrl?.trim() ?? '';
		try {
			if (/^https?:\/\//i.test(url)) {
				audio ??= new Audio();
				try {
					audio.src = url;
					await Promise.race([new Promise<void>((res, rej) => { audio!.oncanplay = () => res(); audio!.onerror = () => rej(new Error('audio')); }), new Promise<never>((_, rej) => setTimeout(() => rej(new Error('timeout')), 12_000))]);
					if (!alive || item !== it) return;
					await audio.play();
					return;
				} catch {
					if (text === '') throw new Error('audio');
				}
			}
			if (!alive || item !== it) return;
			if (text === '') throw new Error('Listening audio unavailable');
			const { Tts } = await import('$lib/features/playback/tts');
			if (!(await new Tts().speak(text, code))) throw new Error('tts');
		} catch {
			if (alive && item === it) audioFailed = true;
		} finally {
			if (alive && item === it) audioLoading = false;
		}
	}

	function answer(index: number) {
		if (!engine || !item || locked || audioLoading || audioFailed) return;
		engine.answer({ item, selectedIndex: index, responseTimeMs: Date.now() - startedAt });
		selected = index;
		locked = true;
		setTimeout(() => alive && next(), 650);
	}

	async function complete() {
		if (!engine || engine.responses.length === 0) return;
		const a = engine.result();
		assessment = a;
		phase = 'result';
		const backend = await getBackend();
		void suggestLesson(a, backend); // unawaited and before the save, as in the app
		await backend.savePlacementAssessment(uid, a.language.toLowerCase(), initialAssessmentDocs(a));
		// PlacementTestView._recordMasteryEvidence: one piece of evidence per domain, from the calibrated estimate
		const ability = { vocabulary: 'recognitionVocabulary', grammar: 'grammarPatterns', reading: 'readingComprehension', listening: 'listeningComprehension' } as const;
		const sourceId = `reviewed_placement_${a.completedAt.getTime()}`;
		const { recordEvidence } = await import('$lib/features/mastery/evidence');
		for (const d of PLACEMENT_DOMAINS) {
			const e = a.estimates[d];
			await recordEvidence({
				userId: uid, language: a.language, ability: ability[d], score: 1 / (1 + Math.exp(-e.theta)), reliability: Math.min(0.95, Math.max(0.2, confidenceOf(e))), source: 'reviewed_placement_bank', sourceId,
				description: `${LABEL[d]} placement: ${cefrForTheta(e.theta)} (${cefrForTheta(lowerTheta(e))}–${cefrForTheta(upperTheta(e))})`,
				metadata: { theta: e.theta, standardError: e.standardError, responses: e.responses, bankVersion: a.bankVersion }
			});
		}
	}

	async function suggestLesson(a: PlacementAssessment, backend: Awaited<ReturnType<typeof getBackend>>) {
		try {
			const { suggestFirstLesson } = await import('./first-lesson');
			const card = await suggestFirstLesson({ backend, uid, language: code, level: normalizedLevel(a), overall: overallLevel(a), topics: session.profile?.topics ?? [] });
			if (alive) suggested = card;
		} catch {
			// no suggestion: the result screen shows without the card
		}
	}

	async function startSuggested() {
		if (!assessment || !suggested) return;
		saving = true;
		await setLevel(normalizedLevel(assessment)); // onStartLesson: AuthLanguageLevelChanged, then the lesson
		await goto(`/lesson/${encodeURIComponent(suggested.id)}`);
	}

	/** AuthLanguageLevelChanged: languageLevels[currentLanguage.toLowerCase()] = level, lower-casing existing keys. */
	async function setLevel(level: string) {
		const profile = session.profile;
		if (!profile) return;
		const langKey = profile.currentLanguage.toLowerCase();
		const levels: Record<string, string> = {};
		for (const [k, v] of Object.entries(profile.languageLevels)) levels[k.toLowerCase()] = v;
		levels[langKey] = level;
		track('level', { detail: level });
		session.mergeProfileDoc({ languageLevels: levels });
		if (session.profile) session.profile = { ...session.profile, languageLevels: levels };
		try {
			await (await getBackend()).updateProfile(uid, { languageLevels: levels });
		} catch {
			// Flutter queues a retry; the next profile edit rewrites the map
		}
	}

	async function finishWithLevel(level: string) {
		saving = true;
		await setLevel(level);
		await goto('/home');
	}

	async function startAtSelected() {
		saving = true;
		await (await getBackend()).savePlacementPrior(uid, code, learnerPriorDoc(code, selectedLevel));
		await finishWithLevel(selectedLevel);
	}

	const pct = (n: number) => Math.round(n * 100);
	const progress = $derived(Math.min(1, answered / maxItems));
</script>

<section class="pt" aria-labelledby="pt-h">
	{#if session.status === 'guest'}
		<h1 id="pt-h">{t('Placement test')}</h1>
		<p class="muted" data-testid="pt-guest">{t('Sign in to take the placement test.')}</p>
		<Button variant="primary" onclick={() => (signIn = true)}>{t('Sign in')}</Button>
	{:else if session.status !== 'signed-in' || phase === 'loading'}
		<h1 id="pt-h">{t('Placement test')}</h1>
		<p role="status" data-testid="pt-loading">{t('Loading reviewed assessment items...')}</p>
		<p class="muted">{t('AI-generated questions are never used to decide your level.')}</p>
	{:else if phase === 'assessing' && item}
		<h1 id="pt-h">{t('Calibrated placement')}</h1>
		<progress max="1" value={progress} aria-label={t('Progress')}></progress>
		<p class="meta"><span class="chip" data-testid="pt-domain">{t(LABEL[item.domain])}</span> <span class="muted">{t('Question {n} (adaptive)', { n: answered + 1 })}</span></p>
		{#if item.passage?.trim()}<blockquote class="passage" data-testid="pt-passage">{item.passage}</blockquote>{/if}
		{#if item.format === 'listeningMultipleChoice'}
			<div>
				<Button onclick={() => item && play(item)} disabled={audioLoading || locked} data-testid="pt-play">{t('Play audio again')}</Button>
				{#if audioFailed}<p role="alert" data-testid="pt-audio-failed">{t('Audio unavailable. Try playing it again.')}</p>{/if}
			</div>
		{/if}
		<p class="prompt" data-testid="pt-prompt">{item.prompt}</p>
		<ul class="options">
			{#each item.options as option, i (i)}
				{@const correct = item.correctIndex === i}
				<li>
					<button
						type="button"
						class="opt"
						class:ok={locked && correct}
						class:bad={locked && selected === i && !correct}
						disabled={locked || audioLoading || audioFailed}
						onclick={() => answer(i)}
						data-testid="pt-option"
					>{option}{#if locked && correct} <span aria-hidden="true">&#10003;</span><span class="sr">{t('Correct answer')}</span>{/if}</button>
				</li>
			{/each}
		</ul>
		<p class="muted small">{t('Questions adapt to your answers.')}</p>
	{:else if phase === 'unavailable'}
		<h1 id="pt-h">{t('Placement test')}</h1>
		<p class="title" data-testid="pt-unavailable">{t('Reviewed placement is not available for this language yet')}</p>
		<p>{t('Fluly will not guess your level using AI-generated questions. You can start at your selected level, and the app will quietly refine its skill estimates from real lessons, listening, and reviews.')}</p>
		<Button variant="primary" onclick={startAtSelected} disabled={saving} data-testid="pt-start-selected">{t('Start at {level}', { level: selectedLevel.toUpperCase() })}</Button>
	{:else if phase === 'error'}
		<h1 id="pt-h">{t('Placement test')}</h1>
		<p class="title" role="alert" data-testid="pt-error">{t('Could not load the reviewed item bank.')}</p>
		{#if error}<p class="muted">{error}</p>{/if}
		<Button onclick={loadBank} data-testid="pt-retry">{t('Try again')}</Button>
	{:else if phase === 'result' && assessment}
		<h1 id="pt-h">{t('Level Calibrated!')}</h1>
		<p class="level" data-testid="pt-level">{resolveDisplayLevel(normalizedLevel(assessment))}</p>
		<dl class="stats">
			<div><dt>{t('Correct')}</dt><dd data-testid="pt-correct">{correctAnswers(assessment)}</dd></div>
			<div><dt>{t('Accuracy')}</dt><dd data-testid="pt-accuracy">{assessment.responses.length ? Math.trunc((correctAnswers(assessment) / assessment.responses.length) * 100) : 0}%</dd></div>
		</dl>
		<h2>{t('Skill estimates')} <span class="muted" data-testid="pt-confidence">{t('{percent}% confidence', { percent: pct(overallConfidence(assessment)) })}</span></h2>
		<ul class="skills">
			{#each PLACEMENT_DOMAINS as d (d)}
				{@const e = assessment.estimates[d]}
				<li data-testid="pt-skill"><b>{t(LABEL[d])}</b> {cefrForTheta(e.theta)} <span class="muted">({cefrForTheta(lowerTheta(e))} to {cefrForTheta(upperTheta(e))}, {pct(confidenceOf(e))}%)</span></li>
			{/each}
		</ul>
		<p class="muted small">{assessment.isProvisional ? t('This is an initial range. Fluly will narrow it quietly as you learn.') : t('Fluly will keep refining these estimates from real learning activity.')} ({overallLevel(assessment)})</p>
		{#if suggested}
			{@const l = suggested}
			<section class="first" aria-labelledby="pt-first-h" data-testid="pt-first-lesson">
				<h2 id="pt-first-h" class="eyebrow">{t('Perfect first lesson for you')}</h2>
				<button type="button" class="lesson" onclick={startSuggested} disabled={saving} data-testid="pt-first-start">
					<span class="row">
						<span class="chip">{l.mediaKind === 'video' ? t('Video') : l.mediaKind === 'none' ? t('Reading') : t('Audio')}</span>
						{#if l.difficulty}<span class="chip">{l.difficulty}</span>{/if}
					</span>
					<span class="title">{l.title}</span>
					<span class="muted small">{t('Based on your {level} placement, this lesson will help you bridge any gaps.', { level: normalizedLevel(assessment) })}</span>
					<span class="go">{t('Start Reading')} <span aria-hidden="true">&rarr;</span></span>
				</button>
			</section>
		{/if}
		<Button variant="primary" onclick={() => assessment && finishWithLevel(normalizedLevel(assessment))} disabled={saving} data-testid="pt-finish">{t('Go to home')}</Button>
	{/if}
</section>
{#if signIn}<SignInDialog onclose={() => (signIn = false)} />{/if}

<style>
	.pt {
		display: grid;
		gap: var(--space-4);
		max-inline-size: 40rem;
		margin-inline: auto;
		padding: var(--space-4);
	}
	h1,
	h2,
	p,
	dl {
		margin: 0;
	}
	progress {
		inline-size: 100%;
	}
	.muted {
		color: var(--c-muted);
	}
	.eyebrow {
		font-size: 0.6875rem;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: var(--c-muted);
	}
	.first {
		display: grid;
		gap: var(--space-3);
	}
	.lesson {
		display: grid;
		gap: var(--space-2);
		justify-items: start;
		text-align: start;
		padding: var(--space-4);
		font: inherit;
		color: inherit;
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius-lg);
		cursor: pointer;
	}
	.lesson:hover {
		border-color: var(--c-accent);
	}
	.lesson .row {
		display: flex;
		gap: var(--space-2);
	}
	.title {
		font-size: 1.125rem;
		font-weight: 700;
	}
	.go {
		color: var(--c-link);
		font-weight: 700;
	}
	.small {
		font-size: 0.8125rem;
	}
	.meta {
		display: flex;
		justify-content: space-between;
		align-items: center;
	}
	.chip {
		padding: var(--space-1) var(--space-3);
		border: 1px solid var(--c-border);
		border-radius: 999px;
	}
	.passage {
		margin: 0;
		padding: var(--space-4);
		font-size: 1.125rem;
		line-height: 1.5;
		background: var(--c-surface);
		border-radius: var(--radius);
	}
	.prompt,
	.title {
		font-size: 1.5rem;
		font-weight: 800;
		line-height: 1.3;
	}
	.options {
		display: grid;
		gap: var(--space-3);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.opt {
		inline-size: 100%;
		min-block-size: 3rem;
		padding: var(--space-3) var(--space-4);
		font: inherit;
		font-weight: 700;
		text-align: start;
		color: inherit;
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
		cursor: pointer;
	}
	.opt.ok {
		border: 2px solid var(--c-success, #15803d);
	}
	.opt.bad {
		border: 2px solid var(--c-error);
	}
	.level {
		font-size: 1.5rem;
		font-weight: 800;
	}
	.stats {
		display: flex;
		gap: var(--space-6);
	}
	dt {
		color: var(--c-muted);
		font-size: 0.8125rem;
	}
	dd {
		margin: 0;
		font-size: 1.5rem;
		font-weight: 800;
	}
	.skills {
		display: grid;
		gap: var(--space-2);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.sr {
		position: absolute;
		inline-size: 1px;
		block-size: 1px;
		overflow: hidden;
		clip-path: inset(50%);
	}
</style>
