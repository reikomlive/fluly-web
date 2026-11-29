<script lang="ts">
	// HomeTutorialButton: step 1 of 2 of the first-time guide. Shown only while the shared Flutter flags say the flow is active
	// (it is started by Settings > Restart Tutorial, or by the mobile onboarding on that device), and leads into a real lesson.
	import { goto } from '$app/navigation';
	import type { LessonCard } from '$lib/domain/card';
	import { completeHomeTutorial, findTutorialLesson, shouldShowHomeTutorial, skipFirstTimeTutorial } from '$lib/domain/tutorial';
	import { i18n } from '$lib/state/i18n.svelte';
	import { browserPrefs } from '$lib/storage/prefs';

	let { guided, all }: { guided: readonly LessonCard[]; all: readonly LessonCard[] } = $props();
	const t = i18n.t;
	let active = $state(shouldShowHomeTutorial(browserPrefs()));
	const lesson = $derived(findTutorialLesson(guided, all));

	function start() {
		if (!lesson) return;
		completeHomeTutorial(browserPrefs());
		active = false;
		void goto(`/lesson/${encodeURIComponent(lesson.id)}`);
	}
	function skip() {
		skipFirstTimeTutorial(browserPrefs());
		active = false;
	}
</script>

{#if active && lesson}
	<section class="guide" aria-labelledby="guide-h" data-testid="home-guide">
		<p class="kicker">{t('FIRST-TIME GUIDE · 1 OF 2')}</p>
		<h2 id="guide-h">{t('Start with a lesson')}</h2>
		<p>{t('Every lesson card opens the Reader. Let’s use this one to learn the basics.')}</p>
		<button type="button" class="lesson" onclick={start} data-testid="guide-start">
			<span>{lesson.title.trim() === '' ? t('Your first lesson') : lesson.title}</span>
			<span aria-hidden="true">→</span>
		</button>
		<button type="button" class="skip" onclick={skip} data-testid="guide-skip">{t('Skip tutorial')}</button>
	</section>
{/if}

<style>
	.guide {
		display: grid;
		gap: var(--space-2);
		padding: var(--space-5, var(--space-4));
		color: #fff;
		background: var(--c-accent-grad, linear-gradient(135deg, #5b52f0, #7c6fff));
		border-radius: var(--radius-xl);
		box-shadow: var(--c-shadow-hover);
	}
	.guide :global(h2),
	.guide p {
		margin: 0;
	}
	.kicker {
		font-size: 0.6875rem;
		font-weight: 700;
		letter-spacing: 0.04em;
		opacity: 0.8;
	}
	.lesson {
		display: flex;
		justify-content: space-between;
		gap: var(--space-3);
		min-block-size: 2.75rem;
		padding: var(--space-3);
		font: inherit;
		font-weight: 700;
		color: #24213b;
		text-align: start;
		background: rgb(255 255 255 / 0.96);
		border: 0;
		border-radius: 0.875rem;
		cursor: pointer;
	}
	.skip {
		justify-self: end;
		min-block-size: 2.75rem;
		padding-inline: var(--space-2);
		font: inherit;
		color: rgb(255 255 255 / 0.85);
		background: none;
		border: 0;
		cursor: pointer;
	}
</style>
