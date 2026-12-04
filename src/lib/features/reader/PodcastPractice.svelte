<script lang="ts">
	// Port of PodcastPracticeButton's dialog: one check at a time, answers locked until its clip has played to the end.
	// The clip plays on its own audio element (Flutter's own just_audio player), apart from the episode.
	import { onDestroy } from 'svelte';
	import { offlineSrc } from '../downloads/offline-src';
	import type { LessonView } from '$lib/domain/lesson-view';
	import { getLangCode } from '$lib/domain/language';
	import { clipRange, evidenceFor, fallbackDurationSeconds, practiceLabel, type PodcastCheck } from '$lib/domain/podcast-study';
	import { track } from '$lib/analytics/lite';
	import { i18n } from '$lib/state/i18n.svelte';
	import { session } from '$lib/state/session.svelte';
	import Button from '$lib/ui/Button.svelte';
	import Icon from '$lib/ui/Icon.svelte';
	import Modal from '$lib/ui/Modal.svelte';

	let { view, checks, onclose }: { view: LessonView; checks: PodcastCheck[]; onclose: () => void } = $props();
	const t = i18n.t;

	const openedBy = session.user?.uid ?? null;
	let index = $state(0);
	let selected = $state<string | null>(null);
	let playing = $state(false);
	let loadingClip = $state(false);
	let heard = $state(false);
	let audioFailed = $state(false);
	const check = $derived(checks[index]);
	const last = $derived(index + 1 === checks.length);
	const answered = $derived(selected !== null);
	const correct = $derived(selected === check.answer);

	let audio: HTMLAudioElement | null = null;
	let run = 0;

	function dispose(): void {
		run++;
		if (audio) {
			audio.pause();
			audio.removeAttribute('src');
			audio.load();
			audio = null;
		}
	}
	onDestroy(dispose);

	function playClip(): void {
		if (playing) {
			audio?.pause();
			playing = false;
			return;
		}
		dispose();
		const mine = run;
		const c = check;
		playing = true;
		loadingClip = true;
		audioFailed = false;
		const known = fallbackDurationSeconds(view.podcast?.duration, view.starts && view.ends ? view.chunks.map((text, i) => ({ text, start: view.starts![i], end: view.ends![i] })) : []);
		const { start, end } = clipRange(c, known);
		const a = new Audio();
		audio = a;
		a.preload = 'auto';
		const fail = () => {
			if (mine !== run) return;
			audioFailed = true;
			playing = false;
			loadingClip = false;
		};
		const done = () => {
			if (mine !== run) return;
			a.pause();
			playing = false;
			heard = true;
		};
		const timer = setTimeout(fail, 15000);
		a.addEventListener('error', () => {
			clearTimeout(timer);
			fail();
		});
		a.addEventListener('timeupdate', () => {
			if (mine === run && !loadingClip && a.currentTime >= end) done();
		});
		a.addEventListener('ended', done);
		a.addEventListener('loadedmetadata', () => {
			if (mine !== run) return;
			clearTimeout(timer);
			a.currentTime = start;
			loadingClip = false;
			a.play().catch(fail);
		}, { once: true });
		void offlineSrc(view.id, view.mediaUrl ?? '').then((src) => {
			if (mine === run) a.src = src;
		});
	}

	function answer(option: string): void {
		if (!heard || selected !== null) return;
		selected = option;
		const ok = option === check.answer;
		track('practiceCompleted');
		const uid = session.user?.uid ?? null;
		if (!uid || uid !== openedBy) return;
		const evidence = evidenceFor(check, ok, { id: view.id, title: view.title }, uid, getLangCode(view.language));
		if (!evidence) return;
		void import('$lib/features/mastery/evidence').then((m) => m.recordEvidence(evidence, { firstAttemptOnly: true })).catch(() => {});
	}

	function next(): void {
		dispose();
		playing = false;
		if (last) {
			onclose();
			return;
		}
		index++;
		heard = false;
		selected = null;
		audioFailed = false;
	}
</script>

<Modal title={t(practiceLabel(check))} {onclose} testid="podcast-practice" wide>
	{#if checks.length > 1}<p class="count" data-testid="pp-count">{t('{current}/{total}', { current: index + 1, total: checks.length })}</p>{/if}
	<p class="prompt" data-testid="pp-prompt">{check.prompt}</p>
	<Button onclick={playClip} disabled={loadingClip} aria-label={playing ? t('Pause') : t('Play')} data-testid="pp-play">
		<Icon name={playing ? 'pause' : 'play'} />
		<span>{playing ? t('Pause') : t('Play')}</span>
	</Button>
	{#if audioFailed}<p class="err" role="alert">{t('Could not play this clip. Try again.')}</p>{/if}
	<div class="options" role="group" aria-label={t(practiceLabel(check))}>
		{#each check.options as option (option)}
			<Button onclick={() => answer(option)} disabled={!heard || answered} aria-pressed={selected === option} data-testid="pp-option">{option}</Button>
		{/each}
	</div>
	<div class="feedback" role="status" aria-live="polite">
		{#if answered}
			<p data-testid="pp-verdict" class:ok={correct}>{correct ? t('Correct!') : t('Correct answer: {answer}', { answer: check.answer })}</p>
			{#if check.explanation}<p data-testid="pp-explanation">{check.explanation}</p>{/if}
		{/if}
	</div>
	<div class="actions">
		<Button variant="quiet" onclick={onclose} data-testid="pp-close">{t('Close')}</Button>
		{#if answered}<Button variant="primary" onclick={next} disabled={playing} data-testid="pp-next">{last ? t('Done') : t('Next')}</Button>{/if}
	</div>
</Modal>

<style>
	.count {
		margin: 0 0 var(--space-2);
		color: var(--c-muted);
	}
	.prompt {
		margin: 0 0 var(--space-3);
		font-size: 1.125rem;
		font-weight: 600;
	}
	.options {
		display: grid;
		gap: var(--space-2);
		margin-block: var(--space-3);
	}
	.err {
		color: var(--c-error);
		margin: var(--space-2) 0 0;
	}
	.feedback p {
		margin: var(--space-1) 0;
	}
	.ok {
		font-weight: 600;
	}
	.actions {
		display: flex;
		gap: var(--space-2);
		justify-content: flex-end;
		margin-block-start: var(--space-4);
	}
</style>
