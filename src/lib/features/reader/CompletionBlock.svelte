<script lang="ts">
	// CompletionInfoView: the end of the lesson. A success header, the numbers (words learned, day streak, XP), the vocabulary nudge (Master Explorer,
	// Lesson Cleared when the words were explored by auto-mark, or Earn More XP) with its progress bar, and the actions.
	import { i18n } from '$lib/state/i18n.svelte';
	import Button from '$lib/ui/Button.svelte';
	import type { ReaderController } from './reader.svelte';

	let { reader, title, signedIn, next = null, onsignup, hidden = false, onfinish, onspeak }: { reader: ReaderController; title: string; signedIn: boolean; next?: { href: string; title: string } | null; onsignup?: () => void; hidden?: boolean; onfinish: () => void; onspeak: () => void } = $props();
	const t = i18n.t;
	/** `isManualMastery`: the manual taps reach the number of words that were unknown when the lesson opened. */
	const mastery = $derived(reader.tappedCount >= reader.unknownCount);
	const progress = $derived(reader.unknownCount > 0 ? Math.min(1, reader.tappedUnknownCount / reader.unknownCount) : 0);
	const streak = $derived(signedIn && reader.streakNow !== null ? reader.streakNow : null);
</script>

<section class="finish" {hidden} aria-labelledby="finish-h" data-testid="finish" data-complete={reader.completed}>
	<span class="badge" aria-hidden="true"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" /><path d="m8 12.5 3 3 5-6" /></svg></span>
	<h2 id="finish-h">{t('Lesson Complete!')}</h2>
	<p class="lesson-title">{title}</p>
	<dl class="stats">
		<div><dt>{t('Learned')}</dt><dd data-testid="finish-words">{reader.learnedCount}</dd></div>
		{#if streak !== null}<div><dt>{t('Day Streak')}</dt><dd data-testid="finish-streak">{streak}</dd></div>{/if}
		<div><dt>{t('XP Gained')}</dt><dd data-testid="finish-xp">{reader.xpTotal}</dd></div>
	</dl>
	{#if streak !== null}<p class="streak-note" data-testid="finish-streak-note">{t('You started a {count}-day streak today!', { count: streak })}</p>{/if}
	<div class="nudge" class:done={reader.explored} data-testid="finish-nudge">
		<p class="head"><strong>{mastery ? t('Master Explorer!') : reader.explored ? t('Lesson Cleared') : t('Earn More XP')}</strong></p>
		<p class="body">
			{mastery
				? t('You almost know every word in this lesson. Maximum XP awarded!')
				: reader.explored
					? t("You've finished the lesson using Auto-Mark. To earn full exploration XP, try tapping words manually next time!")
					: t("Tap all unknown words and set status to 'Learning' or 'Known' to unlock max XP for this lesson.")}
		</p>
		<div class="bar" role="progressbar" aria-label={t('Progress')} aria-valuemin="0" aria-valuemax="100" aria-valuenow={Math.round(progress * 100)}><i style:inline-size={`${Math.round(progress * 100)}%`}></i></div>
	</div>
	{#if reader.completed}<Button onclick={onspeak} data-testid="finish-speak">{t('Speak about this lesson')}</Button>{/if}
	{#if next}
		<a class="btn primary next" href={next.href} data-testid="finish-next"><span>{t('Next lesson')}</span><span class="next-title">{next.title}</span></a>
	{/if}
	<Button variant={next ? 'default' : 'primary'} class={reader.explored && !next ? 'green' : ''} onclick={onfinish} data-testid="finish-btn">{reader.explored ? t('Finish Lesson') : t('Finish Anyway')}</Button>
	<a class="btn explore" href="/home" data-testid="finish-explore">{t('Explore lessons')}</a>
	{#if onsignup}
		<p class="signup" data-testid="finish-signup">
			<span>{t('Sign up to save your progress & learn a language for free')}</span>
			<Button variant="quiet" onclick={onsignup} data-testid="finish-signup-btn">{t('Sign up')}</Button>
		</p>
	{/if}
</section>

<style>
	.finish {
		display: grid;
		gap: var(--space-3);
		justify-items: stretch;
		/* Never wider than the reader column (it is narrower than the window beside the playlist panel). */
		max-inline-size: min(40rem, calc(var(--reader-w, 100vw) - 2 * var(--space-4)));
		margin: var(--space-6) auto calc(var(--lesson-bar-h, 4.5rem) + var(--space-4));
		padding: var(--space-6);
		background: linear-gradient(135deg, var(--c-surface), var(--c-surface-elevated));
		border: 1px solid var(--c-border-strong);
		border-radius: var(--radius-lg);
		box-shadow: var(--c-shadow);
		text-align: center;
	}
	.finish[hidden] {
		display: none;
	}
	.badge {
		justify-self: center;
		display: grid;
		place-items: center;
		inline-size: 5rem;
		block-size: 5rem;
		background: color-mix(in srgb, #4caf50 14%, transparent);
		border-radius: 50%;
	}
	.badge svg {
		inline-size: 3.25rem;
		block-size: 3.25rem;
		fill: none;
		stroke: #2e7d32;
		stroke-width: 1.8;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	h2 {
		margin: 0;
		font-size: 1.5rem;
	}
	.lesson-title {
		margin: 0;
		color: var(--c-muted);
	}
	.stats {
		display: flex;
		justify-content: space-around;
		gap: var(--space-4);
		margin: var(--space-2) 0 0;
		padding: var(--space-4);
		background: var(--c-surface-subtle);
		border-radius: 24px;
	}
	.stats div {
		display: grid;
		gap: 0.125rem;
	}
	.stats dt {
		order: 2;
		color: var(--c-muted);
		font-size: 0.75rem;
	}
	.stats dd {
		order: 1;
		margin: 0;
		font-size: 1.375rem;
		font-weight: 800;
	}
	.streak-note {
		margin: 0;
		color: #b34700;
		font-size: 0.875rem;
		font-weight: 800;
	}
	.nudge {
		display: grid;
		gap: var(--space-2);
		padding: var(--space-4);
		text-align: start;
		background: color-mix(in srgb, #ffc107 7%, transparent);
		border: 1px solid color-mix(in srgb, #ffc107 40%, transparent);
		border-radius: 16px;
	}
	.nudge.done {
		background: color-mix(in srgb, #4caf50 7%, transparent);
		border-color: color-mix(in srgb, #4caf50 55%, transparent);
	}
	.nudge p {
		margin: 0;
	}
	.nudge .body {
		color: var(--c-muted);
		font-size: 0.8125rem;
	}
	.bar {
		block-size: 0.25rem;
		overflow: hidden;
		background: var(--c-surface);
		border-radius: 10px;
	}
	.bar i {
		display: block;
		block-size: 100%;
		background: #ffb300;
	}
	.done .bar i {
		background: #43a047;
	}
	.next {
		flex-direction: column;
		gap: 0.125rem;
		text-decoration: none;
	}
	.next-title {
		max-inline-size: 100%;
		overflow: hidden;
		font-size: 0.8125rem;
		font-weight: 400;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.signup {
		display: grid;
		gap: var(--space-1);
		margin: 0;
		color: var(--c-muted);
		font-size: 0.875rem;
	}
	.finish :global(.btn) {
		justify-content: center;
		min-block-size: 3rem;
		border-radius: 16px;
	}
	.finish :global(.btn.green) {
		background: #2e7d32;
		border-color: #2e7d32;
		color: #ffffff;
	}
</style>
