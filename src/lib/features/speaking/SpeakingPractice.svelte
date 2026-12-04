<script lang="ts">
	// Port of ContentSpeakingPracticeScreen: five tasks (retell, opinion, role-play, repeat, shadow) over the lesson, one at a time. Speech is
	// recognized by the browser, the coach's feedback comes from the web-tools function (local feedback when it is not configured or fails).
	import { onDestroy } from 'svelte';
	import type { LessonView } from '$lib/domain/lesson-view';
	import { readDate } from '$lib/domain/streak-sync';
	import {
		attemptDoc, buildSpeakingPlan, correctionStyleLabel, feedbackRequest, imitativeFeedback, isImitative, localFeedback, nextSpeakingCounters, noSpeechFeedback,
		normalizeCorrectionStyle, parseServerFeedback, singleExercisePlan, speakingEvidence, type SpeakingFeedback
	} from '$lib/domain/speaking';
	import type { VocabularyItem } from '$lib/domain/vocabulary';
	import { getBackend } from '$lib/firebase/backend';
	import { i18n } from '$lib/state/i18n.svelte';
	import { session } from '$lib/state/session.svelte';
	import Button from '$lib/ui/Button.svelte';
	import Icon from '$lib/ui/Icon.svelte';
	import Modal from '$lib/ui/Modal.svelte';
	import { webTools } from '../web-tools/web-tools';
	import { Listener, recognitionAvailable } from '../games/squash/speech';
	import { Tts } from '../playback/tts';

	let { view, vocabulary, single = false, onclose }: { view: LessonView; vocabulary: Iterable<VocabularyItem>; single?: boolean; onclose: () => void } = $props();
	const t = i18n.t;
	let modal: Modal;
	const close = () => modal.close();

	// svelte-ignore state_referenced_locally
	const built = buildSpeakingPlan(
		{ id: view.id, title: view.title, language: view.language, type: view.type, chunks: view.chunks, starts: view.starts, ends: view.ends, mediaUrl: view.mediaUrl },
		vocabulary
	);
	// svelte-ignore state_referenced_locally
	const plan = single ? singleExercisePlan(built) : built;
	const openedBy = session.user?.uid ?? null;
	const style = normalizeCorrectionStyle(session.profile?.doc?.correctionStyle);
	const sessionStartedAt = new Date();
	const sessionZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'local';
	const supported = recognitionAvailable();

	let index = $state(0);
	let completed = $state(0);
	let attemptNumber = 0;
	let transcript = $state('');
	let recording = $state(false);
	let evaluating = $state(false);
	let playingPrompt = $state(false);
	let feedback = $state<SpeakingFeedback | null>(null);
	let problem = $state<'denied' | 'silent' | null>(null);
	const done = $derived(index >= plan.tasks.length);
	const task = $derived(plan.tasks[Math.min(index, plan.tasks.length - 1)]);
	const imitative = $derived(isImitative(task));
	const last = $derived(index + 1 === plan.tasks.length);

	// ---- recording ----
	let listener: Listener | null = null;
	let finals: string[] = [];
	let interim = '';
	let silenceTimer: ReturnType<typeof setTimeout> | null = null;
	let limitTimer: ReturnType<typeof setTimeout> | null = null;

	function clearTimers(): void {
		if (silenceTimer) clearTimeout(silenceTimer);
		if (limitTimer) clearTimeout(limitTimer);
		silenceTimer = limitTimer = null;
	}
	function stopListening(): void {
		clearTimers();
		listener?.stop();
		listener = null;
	}
	/** The recognizer stops on its own after a pause (2 s for repeat and shadow, 5 s otherwise) or at 15 s / 45 s, as the Flutter listen options. */
	function armSilence(): void {
		if (silenceTimer) clearTimeout(silenceTimer);
		silenceTimer = setTimeout(() => void finish(), imitative ? 2000 : 5000);
	}
	async function toggle(): Promise<void> {
		if (recording) return finish();
		stopSpeaking();
		transcript = '';
		feedback = null;
		problem = null;
		finals = [];
		interim = '';
		recording = true;
		listener = new Listener(
			view.lang,
			(text, isFinal) => {
				if (!recording) return;
				if (isFinal) {
					finals.push(text);
					interim = '';
				} else interim = text;
				transcript = [...finals, interim].filter(Boolean).join(' ');
				armSilence();
			},
			(kind) => {
				stopListening();
				recording = false;
				if (kind === 'denied') problem = 'denied';
			}
		);
		listener.start();
		limitTimer = setTimeout(() => void finish(), imitative ? 15_000 : 45_000);
	}
	async function finish(): Promise<void> {
		if (!recording) return;
		stopListening();
		recording = false;
		if (transcript.trim() === '') {
			problem = 'silent';
			return;
		}
		await evaluate();
	}

	// ---- the model line ----
	let audio: HTMLAudioElement | null = null;
	let tts: Tts | null = null;
	let run = 0;
	function stopSpeaking(): void {
		run++;
		if (audio) {
			audio.pause();
			audio.removeAttribute('src');
			audio.load();
			audio = null;
		}
		tts?.stop();
		playingPrompt = false;
	}
	async function speakTarget(text: string, mine: number): Promise<void> {
		if (!Tts.supported()) return;
		tts ??= new Tts();
		await tts.speak(text, view.lang, 1);
		if (mine === run) playingPrompt = false;
	}
	function playModel(): void {
		const target = task.targetText;
		if (!target || target.trim() === '') return;
		stopSpeaking();
		const mine = run;
		playingPrompt = true;
		if (!task.audioUrl) return void speakTarget(target, mine);
		const a = new Audio();
		audio = a;
		const start = task.audioStart ?? 0;
		const seconds = task.audioEnd !== null && task.audioEnd > start ? Math.min(15, Math.max(0.5, task.audioEnd - start)) : null;
		let stop: ReturnType<typeof setTimeout> | null = null;
		const fallback = () => {
			if (mine !== run) return;
			if (stop) clearTimeout(stop);
			stopSpeaking();
			const again = run;
			playingPrompt = true;
			void speakTarget(target, again);
		};
		a.addEventListener('error', fallback, { once: true });
		a.addEventListener('ended', () => mine === run && stopSpeaking(), { once: true });
		a.addEventListener('loadedmetadata', () => {
			if (mine !== run) return;
			a.currentTime = start;
			a.play().then(() => {
				if (seconds !== null) stop = setTimeout(() => mine === run && stopSpeaking(), seconds * 1000);
			}, fallback);
		}, { once: true });
		a.src = task.audioUrl;
	}

	// ---- evaluation and what it writes ----
	async function evaluate(): Promise<void> {
		if (evaluating || transcript.trim() === '') return;
		evaluating = true;
		const heard = transcript;
		const current = task;
		let result: SpeakingFeedback;
		if (isImitative(current) && current.targetText) result = imitativeFeedback(current, heard, style);
		else {
			let ai: SpeakingFeedback | null = null;
			try {
				ai = parseServerFeedback(await webTools('speaking-feedback', feedbackRequest({ plan, task: current, transcript: heard, style, language: view.lang })));
			} catch {
				// not signed in, offline, a limit or a failure: the local feedback, as Flutter falls back
			}
			result = ai ?? localFeedback(current, heard);
		}
		attemptNumber++;
		const uid = session.user?.uid ?? null;
		if (uid && uid === openedBy && session.status === 'signed-in') void persist(uid, current, heard, result, attemptNumber);
		feedback = result;
		evaluating = false;
	}

	async function persist(uid: string, current: typeof task, heard: string, result: SpeakingFeedback, attempt: number): Promise<void> {
		try {
			const backend = await getBackend();
			const doc = session.profile?.doc ?? {};
			const now = new Date();
			const counters = nextSpeakingCounters(
				{ todaySpeakingPracticesCompleted: typeof doc.todaySpeakingPracticesCompleted === 'number' ? Math.trunc(doc.todaySpeakingPracticesCompleted) : 0, lastSpeakingPracticeDate: readDate(doc.lastSpeakingPracticeDate) },
				now
			);
			session.mergeProfileDoc({ todaySpeakingPracticesCompleted: counters.todaySpeakingPracticesCompleted, lastSpeakingPracticeDate: { seconds: Math.floor(now.getTime() / 1000), nanoseconds: 0 } });
			await backend.setSpeakingCounters(uid, counters).catch(() => undefined);
			await backend.addContentSpeakingAttempt(uid, attemptDoc({ plan, task: current, transcript: heard, style, feedback: result, attemptNumber: attempt }));
			const m = await import('../mastery/evidence');
			await m.recordEvidence(speakingEvidence({ userId: uid, plan, task: current, feedback: result }));
		} catch {
			// Flutter logs a failed write and moves on
		}
	}

	async function recordStreak(): Promise<void> {
		if (!openedBy || session.status !== 'signed-in') return;
		try {
			const m = await import('../streak');
			const user = m.currentStreakUser();
			if (user) await m.getStreakTracker().record(user, 'pronunciationPractice', { sessionStartedAt, sessionTimeZoneId: sessionZone, completedLesson: true });
		} catch {
			// streaks must not break the practice
		}
	}

	function next(): void {
		stopSpeaking();
		completed++;
		if (last) {
			index = plan.tasks.length;
			void recordStreak();
			return;
		}
		index++;
		transcript = '';
		feedback = null;
		problem = null;
		recording = false;
		evaluating = false;
	}

	onDestroy(() => {
		stopListening();
		stopSpeaking();
	});

	const label = (type: string): string => ({ retell: t('Retell'), opinion: t('Opinion'), rolePlay: t('Role-play'), repeat: t('Repeat'), shadow: t('Shadow') })[type] ?? type;
	const percent = (n: number) => Math.round(n * 100);
</script>

<Modal bind:this={modal} title={done ? t('Speaking practice complete') : view.podcast ? t('Speak from this episode') : t('Speak from this lesson')} {onclose} testid="speaking-practice" wide>
	{#if done}
		<div class="complete" data-testid="sp-complete">
			<p>{t('You turned “{title}” into active speaking practice.', { title: plan.sourceTitle })}</p>
			<div class="actions"><Button variant="primary" onclick={close} data-testid="sp-done">{t('Done')}</Button></div>
		</div>
	{:else}
		<progress class="bar" max={plan.tasks.length} value={completed} aria-label={t('{current}/{total}', { current: completed, total: plan.tasks.length })}></progress>
		<p class="meta">
			<span class="chip" data-testid="sp-type">{label(task.type)}</span>
			<span data-testid="sp-count">{t('{current}/{total}', { current: index + 1, total: plan.tasks.length })}</span>
		</p>
		<h3 data-testid="sp-title">{t(task.title)}</h3>
		<p class="instruction" data-testid="sp-instruction">{t(task.instructionKey, task.instructionParams)}</p>
		{#if !imitative}<p class="style" data-testid="sp-style">{t('Corrections: {style}', { style: t(correctionStyleLabel(style)) })}</p>{/if}
		{#if task.targetText}
			<blockquote class="model" data-testid="sp-model" lang={view.lang} dir={view.dir}>{task.targetText}</blockquote>
			<Button onclick={playModel} disabled={playingPrompt} data-testid="sp-hear"><Icon name="volume" /><span>{playingPrompt ? t('Playing...') : t('Hear the model')}</span></Button>
		{/if}
		{#if task.targetVocabulary.length > 0}
			<h4 class="small">{t('Try to use')}</h4>
			<ul class="words" data-testid="sp-words">{#each task.targetVocabulary as word (word)}<li>{word}</li>{/each}</ul>
		{/if}

		<div class="rec" class:live={recording}>
			<p class="transcript" data-testid="sp-transcript">{transcript === '' ? (recording ? t('Listening... start speaking') : t('Your speech will appear here')) : `“${transcript}”`}</p>
			{#if !supported}
				<p class="problem" role="alert" data-testid="sp-unsupported">{t('Speech recognition is not available in this browser. Try Chrome, Edge or Safari.')}</p>
			{:else}
				<Button variant="primary" onclick={toggle} disabled={evaluating} aria-pressed={recording} data-testid="sp-record">
					<Icon name={recording ? 'stop' : 'mic'} />
					<span>{evaluating ? t('Checking...') : recording ? t('Stop and review') : t('Start speaking')}</span>
				</Button>
			{/if}
			{#if problem === 'denied'}<p class="problem" role="alert" data-testid="sp-denied">{t('Microphone access was blocked. Allow it in the browser settings and try again.')}</p>{/if}
			{#if problem === 'silent'}<p class="problem" role="alert" data-testid="sp-silent">{t('No speech was recognized. Try once more in a quieter place.')}</p>{/if}
		</div>

		<div role="status" aria-live="polite" data-testid="sp-status">
			{#if feedback}
				<section class="feedback" data-testid="sp-feedback" aria-label={t('Your feedback')}>
					<p class="head"><strong>{t('Your feedback')}</strong> <span data-testid="sp-score">{t(feedback.scoreLabel)}: {percent(feedback.score)}%</span></p>
					<p data-testid="sp-summary">{feedback.generatedByAi ? feedback.summary : t(feedback.summary)}</p>
					{#if feedback.corrections.length > 0}
						<ul data-testid="sp-corrections">{#each feedback.corrections as c (c)}<li>{feedback.generatedByAi ? c : t(c)}</li>{/each}</ul>
					{/if}
					{#if feedback.correctedVersion.trim() !== ''}
						<p class="small">{t('A natural version')}</p>
						<p data-testid="sp-corrected" lang={view.lang} dir={view.dir}>{feedback.correctedVersion}</p>
					{/if}
				</section>
			{/if}
		</div>
		<div class="actions">
			<Button variant="quiet" onclick={close} data-testid="sp-close">{t('Close')}</Button>
			{#if feedback}<Button variant="primary" onclick={next} data-testid="sp-next">{last ? t('Finish practice') : t('Next activity')}</Button>{/if}
		</div>
	{/if}
</Modal>

<style>
	.bar {
		inline-size: 100%;
		block-size: 0.5rem;
		accent-color: var(--c-accent);
	}
	.meta {
		display: flex;
		justify-content: space-between;
		align-items: center;
		margin: var(--space-3) 0 0;
		color: var(--c-muted);
	}
	.chip {
		padding: 0.125rem 0.625rem;
		border-radius: 999px;
		background: var(--c-accent-soft);
		color: var(--c-text);
		font-weight: 600;
	}
	h3 {
		margin: var(--space-2) 0;
		font-size: 1.5rem;
	}
	.instruction {
		margin: 0 0 var(--space-2);
		line-height: 1.45;
	}
	.style,
	.small {
		margin: var(--space-2) 0 var(--space-1);
		color: var(--c-muted);
		font-size: 0.8125rem;
	}
	h4.small {
		font-weight: 800;
		text-transform: uppercase;
	}
	.model {
		margin: var(--space-3) 0;
		padding: var(--space-4);
		border-radius: var(--radius-lg);
		background: var(--c-surface-elevated);
		font-size: 1.25rem;
		text-align: center;
	}
	.words {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.words li {
		padding: 0.125rem 0.625rem;
		border: 1px solid var(--c-border-strong);
		border-radius: 999px;
	}
	.rec {
		display: grid;
		gap: var(--space-3);
		justify-items: center;
		margin-block: var(--space-4);
		padding: var(--space-4);
		border: 1px solid var(--c-border-strong);
		border-radius: var(--radius-lg);
	}
	.rec.live {
		border-color: var(--c-error);
	}
	.transcript {
		margin: 0;
		text-align: center;
		line-height: 1.4;
	}
	.problem {
		margin: 0;
		color: var(--c-error);
	}
	.feedback {
		padding: var(--space-4);
		border: 1px solid var(--c-border-strong);
		border-radius: var(--radius-lg);
	}
	.feedback p {
		margin: var(--space-1) 0;
	}
	.head {
		display: flex;
		justify-content: space-between;
		gap: var(--space-2);
	}
	.actions {
		display: flex;
		gap: var(--space-2);
		justify-content: flex-end;
		margin-block-start: var(--space-4);
	}
</style>
