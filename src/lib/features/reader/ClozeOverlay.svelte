<script lang="ts">
	// ClozeOverlay: a full-screen practice over the lesson's sentences, one at a time, as a dialog. The sentence is heard (the lesson audio from the
	// sentence start, or the browser voice for a text lesson), then one of: Continue (passive), one blank with four chips, blanks filled from a bank,
	// or the whole sentence built from chips. Feedback and Continue sit at the bottom; the sentences done stay above, faded.
	import { onMount, tick } from 'svelte';
	import { correctAnswerText, isPunctuation } from '$lib/domain/cloze';
	import { i18n } from '$lib/state/i18n.svelte';
	import Icon from '$lib/ui/Icon.svelte';
	import type { ClozeSession } from './cloze.svelte';

	let { session, lang, dir, signedIn, onplay, onnext, onclose }: { session: ClozeSession; lang: string; dir: 'ltr' | 'rtl'; signedIn: boolean; onplay: () => void; onnext: () => void; onclose: () => void } = $props();
	const t = i18n.t;
	let dialog: HTMLDialogElement;
	let feed: HTMLElement;
	onMount(() => dialog.showModal());
	/** Closes the dialog the way Escape does, so focus goes back to what opened it. */
	export function close(): void {
		dialog.close();
	}

	const c = $derived(session.current);
	const feedback = $derived(session.answered && c && !c.passive);
	const percent = $derived(session.total > 0 ? Math.round(((session.index + 1) / session.total) * 100) : 0);
	/** The sentence as one line: a space between tokens, none before punctuation or in languages written without spaces. */
	const sep = (i: number): string => (!c || c.isNoSpaceLang || i >= c.tokens.length - 1 || isPunctuation(c.tokens[i + 1]) ? '' : ' ');

	// A new segment: the story scrolls to it and the replay button takes focus; the answer bar takes focus when it appears.
	$effect(() => {
		void session.current;
		void session.log.length;
		void tick().then(() => {
			feed?.scrollTo({ top: feed.scrollHeight, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
			dialog?.querySelector<HTMLElement>('[data-first]')?.focus({ preventScroll: true });
		});
	});
	$effect(() => {
		if (session.answered || session.passive) void tick().then(() => dialog?.querySelector<HTMLElement>('[data-continue]')?.focus({ preventScroll: true }));
	});
</script>

<dialog bind:this={dialog} class="cloze" aria-labelledby="cloze-title" onclose={onclose} data-testid="cloze">
	<h2 id="cloze-title" class="sr">{t('Cloze')}</h2>
	<header>
		<div class="progress" role="progressbar" aria-label={t('Progress')} aria-valuemin="0" aria-valuemax="100" aria-valuenow={percent}><i style:inline-size={`${percent}%`}></i></div>
		<button type="button" class="x" aria-label={t('Close')} onclick={() => dialog.close()} data-testid="cloze-close"><Icon name="close" size={20} /></button>
	</header>

	<div class="feed" bind:this={feed} {lang} {dir}>
		{#each session.log as text, i (i)}
			<p class="past"><Icon name="volume" size={16} /><span>{text}</span></p>
		{/each}
		{#if session.building}
			<p class="status" role="status">{t('Loading...')}</p>
		{:else if c}
			{#if c.passive}
				<div class="row">
					<button type="button" class="speak" onclick={onplay} aria-label={t('Play audio')} data-first data-testid="cloze-play"><Icon name="volume" size={18} /></button>
					<p class="bubble" data-testid="cloze-passive">{c.fullOriginalText}</p>
				</div>
			{:else if c.type === 'blank'}
				<h3>{t('Tap what you hear')}</h3>
				<div class="row">
					<button type="button" class="speak" onclick={onplay} aria-label={t('Play audio')} data-first data-testid="cloze-play"><Icon name="volume" size={18} /></button>
					<p class="bubble big" data-testid="cloze-sentence">
						{#each c.tokens as token, i (i)}
							{#if i === c.blankIndex}
								<span class="blank" class:ok={session.answered && session.lastAnswerCorrect} class:bad={session.answered && !session.lastAnswerCorrect} data-testid="cloze-blank">{#if session.answered}{token}{:else}<span aria-hidden="true">_________</span><span class="sr">{t('Blank')}</span>{/if}</span>{sep(i)}
							{:else}{token}{sep(i)}{/if}
						{/each}
					</p>
				</div>
				<div class="chips" role="group" aria-label={t('Tap what you hear')}>
					{#each c.options as block (block.id)}
						<button type="button" class="chip" disabled={session.answered} onclick={() => session.answer(block.text)} data-testid="cloze-chip">{block.text}</button>
					{/each}
				</div>
			{:else if c.type === 'fullScramble'}
				<h3>{t('Tap words to build the sentence')}</h3>
				<div class="row">
					<button type="button" class="speak" onclick={onplay} aria-label={t('Play audio')} data-first data-testid="cloze-play"><Icon name="volume" size={18} /></button>
					<div class="drop" data-testid="cloze-drop">
						{#if session.sequence.length === 0}
							<span class="hint">{t('Tap words below to build the sentence...')}</span>
						{:else}
							{#each session.sequence as block (block.id)}
								<button type="button" class="chip active" disabled={session.answered} onclick={() => session.unplace(block)} data-testid="cloze-placed">{block.text}</button>
							{/each}
						{/if}
					</div>
				</div>
				<div class="chips" role="group" aria-label={t('Tap words to build the sentence')}>
					{#each session.bank as block (block.id)}
						<button type="button" class="chip" onclick={() => session.place(block)} data-testid="cloze-chip">{block.text}</button>
					{/each}
				</div>
			{:else}
				<h3>{t('Tap the pairs')}</h3>
				<div class="row">
					<button type="button" class="speak" onclick={onplay} aria-label={t('Play audio')} data-first data-testid="cloze-play"><Icon name="volume" size={18} /></button>
					<p class="bubble inline" data-testid="cloze-sentence">
						{#each c.tokens as token, i (i)}
							{@const slot = c.blankIndices.indexOf(i)}
							{#if slot >= 0}
								{@const placed = session.sequence[slot]}
								{#if placed}
									<button type="button" class="slot filled" disabled={session.answered} onclick={() => session.unplace(placed)} data-testid="cloze-slot">{placed.text}</button>
								{:else}
									<span class="slot" data-testid="cloze-slot"><span aria-hidden="true">__________</span><span class="sr">{t('Blank')}</span></span>
								{/if}
							{:else}<span>{token}</span>{/if}
						{/each}
					</p>
				</div>
				<div class="chips" role="group" aria-label={t('Tap the pairs')}>
					{#each session.bank as block (block.id)}
						<button type="button" class="chip" onclick={() => session.place(block)} data-testid="cloze-chip">{block.text}</button>
					{/each}
				</div>
			{/if}
		{/if}
	</div>

	{#if c && c.passive}
		<div class="foot">
			<button type="button" class="next" onclick={onnext} data-continue data-testid="cloze-continue">{t('Continue')}</button>
		</div>
	{:else if c && feedback}
		<div class="foot result" class:ok={session.lastAnswerCorrect} class:bad={!session.lastAnswerCorrect} role="status" data-testid="cloze-feedback">
			<p class="verdict"><Icon name={session.lastAnswerCorrect ? 'check' : 'close'} size={22} />{session.lastAnswerCorrect ? t('Nice work!') : t('Correct answer:')}</p>
			{#if !session.lastAnswerCorrect}<p class="answer" data-testid="cloze-correct">{correctAnswerText(c)}</p>{/if}
			{#if session.lastAnswerCorrect && session.promptPractice && session.lastQuizzedWord && signedIn}
				<a class="nudge" href="/practice" target="_blank" rel="noopener" data-testid="cloze-nudge">{t("Use '{word}' in a story!", { word: session.lastQuizzedWord })}</a>
			{/if}
			<button type="button" class="next" onclick={onnext} data-continue data-testid="cloze-continue">{t('Continue')}</button>
		</div>
	{/if}
</dialog>

<style>
	.cloze {
		display: flex;
		flex-direction: column;
		inline-size: 100%;
		max-inline-size: none;
		block-size: 100dvh;
		max-block-size: none;
		margin: 0;
		padding: 0;
		color: var(--c-text);
		background: var(--c-surface-elevated);
		border: 0;
	}
	.cloze:not([open]) {
		display: none;
	}
	.cloze::backdrop {
		background: none;
	}
	.sr {
		position: absolute;
		inline-size: 1px;
		block-size: 1px;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
	}
	header {
		display: flex;
		gap: var(--space-2);
		align-items: center;
		padding: var(--space-3) var(--space-4) var(--space-2);
	}
	.progress {
		flex: 1;
		block-size: 0.5rem;
		overflow: hidden;
		background: var(--c-surface-subtle);
		border-radius: 4px;
	}
	.progress i {
		display: block;
		block-size: 100%;
		background: #2f8f00;
		border-radius: 4px;
		transition: inline-size 250ms ease-out;
	}
	.x {
		display: grid;
		place-items: center;
		inline-size: 2.5rem;
		block-size: 2.5rem;
		padding: 0;
		color: var(--c-muted);
		background: none;
		border: 0;
		border-radius: 50%;
		cursor: pointer;
	}
	.x:hover {
		background: var(--c-accent-soft);
	}
	.feed {
		flex: 1;
		inline-size: min(40rem, 100%);
		margin-inline: auto;
		padding: var(--space-2) var(--space-5) 7rem;
		overflow-y: auto;
		font-family: var(--reader-font);
	}
	h3 {
		margin: 0 0 var(--space-3);
		font-size: 1.0625rem;
		font-weight: 800;
	}
	.past {
		display: flex;
		gap: var(--space-2);
		align-items: flex-start;
		margin: 0 0 1.25rem;
		color: var(--c-muted);
		font-size: 1.0625rem;
		line-height: 1.5;
	}
	.past :global(svg) {
		flex: none;
		margin-block-start: 0.25rem;
	}
	.status {
		color: var(--c-muted);
	}
	.row {
		display: flex;
		gap: var(--space-3);
		align-items: flex-start;
	}
	.speak {
		display: grid;
		flex: none;
		place-items: center;
		inline-size: 2.5rem;
		block-size: 2.5rem;
		padding: 0;
		color: #ffffff;
		background: #0b6fa8;
		border: 0;
		border-radius: 50%;
		cursor: pointer;
	}
	.speak:hover {
		background: #095a87;
	}
	.bubble {
		flex: 1;
		margin: 0;
		padding: var(--space-3) var(--space-4);
		font-size: 1.125rem;
		line-height: 1.6;
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: 4px 18px 18px 18px;
	}
	.blank {
		font-weight: 700;
		color: #0b6fa8;
		text-decoration: underline;
	}
	.blank.ok {
		color: #2f8f00;
	}
	.blank.bad {
		color: #c0262d;
	}
	.bubble.inline {
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem 0.4rem;
		align-items: center;
		font-size: 1rem;
	}
	.slot {
		display: inline-block;
		min-inline-size: 5rem;
		padding: 0.2rem 0.5rem;
		color: var(--c-muted);
		font: inherit;
		font-weight: 600;
		text-align: center;
		background: var(--c-surface-subtle);
		border: 1.5px solid var(--c-border-strong);
		border-radius: 6px;
	}
	.slot.filled {
		color: var(--c-text);
		cursor: pointer;
	}
	.drop {
		display: flex;
		flex: 1;
		flex-wrap: wrap;
		gap: 0.5rem;
		align-content: flex-start;
		min-block-size: 4.5rem;
		padding: var(--space-3);
		background: var(--c-surface-subtle);
		border: 2px solid var(--c-border-strong);
		border-radius: 12px;
	}
	.hint {
		align-self: center;
		inline-size: 100%;
		color: var(--c-muted);
		font-size: 0.8125rem;
		font-style: italic;
		text-align: center;
	}
	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: 0.65rem;
		margin-block-start: 1.75rem;
	}
	.chip {
		padding: 0.6rem 1rem;
		color: var(--c-text);
		font: inherit;
		font-size: 0.9375rem;
		font-weight: 600;
		background: var(--c-surface);
		border: 2px solid var(--c-border-strong);
		border-radius: 12px;
		box-shadow: 0 3px 0 var(--c-border-strong);
		cursor: pointer;
	}
	.chip.active {
		border-color: #0b6fa8;
		box-shadow: 0 3px 0 #0b6fa8;
	}
	.chip:disabled {
		cursor: default;
		opacity: 0.7;
	}
	.chip:not(:disabled):hover {
		background: var(--c-accent-soft);
	}
	.cloze :is(button, a):focus-visible {
		outline: 2px solid var(--c-focus);
		outline-offset: 2px;
	}
	.foot {
		display: grid;
		gap: var(--space-2);
		inline-size: 100%;
		padding: var(--space-4) max(var(--space-5), calc((100% - 40rem) / 2)) calc(var(--space-4) + env(safe-area-inset-bottom, 0px));
		background: var(--c-surface-elevated);
		border-block-start: 1px solid var(--c-border);
	}
	.foot.result.ok {
		background: color-mix(in srgb, #58cc02 18%, var(--c-surface-elevated));
		border-block-start: 2px solid #58cc02;
	}
	.foot.result.bad {
		background: color-mix(in srgb, #ff4b4b 14%, var(--c-surface-elevated));
		border-block-start: 2px solid #ff4b4b;
	}
	.verdict {
		display: flex;
		gap: var(--space-2);
		align-items: center;
		margin: 0;
		font-size: 1rem;
		font-weight: 800;
	}
	.ok .verdict {
		color: #2a6b00;
	}
	.bad .verdict,
	.bad .answer {
		color: #a31d24;
	}
	.answer {
		margin: 0;
		font-weight: 500;
	}
	.nudge {
		padding: var(--space-2) var(--space-3);
		color: #6a1b9a;
		font-size: 0.8125rem;
		font-weight: 700;
		text-decoration: none;
		background: color-mix(in srgb, #9c27b0 10%, transparent);
		border: 1px solid color-mix(in srgb, #9c27b0 30%, transparent);
		border-radius: 10px;
	}
	.next {
		padding: 0.9rem;
		color: #ffffff;
		font: inherit;
		font-weight: 800;
		letter-spacing: 0.04em;
		text-transform: uppercase;
		background: #2f8f00;
		border: 0;
		border-radius: 14px;
		box-shadow: 0 3px 0 #1f6200;
		cursor: pointer;
	}
	.bad .next {
		background: #c0262d;
		box-shadow: 0 3px 0 #8e1a20;
	}
	@media (prefers-reduced-motion: reduce) {
		.progress i {
			transition: none;
		}
	}
</style>
