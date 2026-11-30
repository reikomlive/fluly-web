<script lang="ts">
	// HomeLanguageDialogs.showLevelSelector: "Change Your Level" with the CEFR list, the progress bar, See Progress and Placement Test.
	// A1 applies directly; any other level asks "Change Level?" first. Guests see the list read-only with a sign-in prompt
	// (Flutter does nothing for them).
	import { goto } from '$app/navigation';
	import { PROFICIENCY_LEVELS, currentLevelIndex } from '$lib/domain/home-header';
	import { resolveLevelCode } from '$lib/domain/onboarding';
	import { i18n } from '$lib/state/i18n.svelte';
	import Button from '$lib/ui/Button.svelte';
	import Modal from '$lib/ui/Modal.svelte';

	let { level, language, signedIn, onchange, onsignin, onclose }: { level: string | null; language: string; signedIn: boolean; onchange: (level: string) => void; onsignin: () => void; onclose: () => void } = $props();
	const t = i18n.t;
	const code = $derived(resolveLevelCode(level));
	const index = $derived(currentLevelIndex(level));
	const total = PROFICIENCY_LEVELS.length;
	let confirm = $state<string | null>(null);

	const pick = (l: string) => {
		if (resolveLevelCode(l) === code) return;
		if (l.includes('A1')) {
			onchange('a1');
			onclose();
		} else confirm = l;
	};
	const test = (target: string) => void goto(`/placement-test?lang=${encodeURIComponent(language)}&level=${encodeURIComponent(target)}`);
</script>

{#if confirm}
	{@const target = confirm}
	<Modal title={t('Change Level?')} onclose={() => (confirm = null)} testid="level-confirm">
		<p class="msg">{t('You selected {level}. We recommend taking a quick placement test.', { level: target })}</p>
		<div class="row end">
			<Button variant="quiet" onclick={() => { onchange(resolveLevelCode(target)); onclose(); }} data-testid="level-switch">{t('Just switch')}</Button>
			<Button variant="primary" onclick={() => test(resolveLevelCode(target))} data-testid="level-test">{t('Take Test')}</Button>
		</div>
	</Modal>
{:else}
	<Modal title={t('Change Your Level')} {onclose} testid="level-sheet" sheet>
		<div class="progress" data-testid="level-progress">
			<div class="labels"><span>{t('Current Progress')}</span><strong>{t('{current} / {total}', { current: index + 1, total })}</strong></div>
			<div class="bar" role="progressbar" aria-label={t('Current Progress')} aria-valuemin="1" aria-valuemax={total} aria-valuenow={index + 1}><span style:inline-size="{((index + 1) / total) * 100}%"></span></div>
		</div>
		<div class="row">
			<a class="chip" href="/progress" onclick={onclose} data-testid="level-see-progress">
				<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 17l6-6 4 4 8-8M15 7h6v6" /></svg>{t('See Progress')}
			</a>
			{#if signedIn}
				<a class="chip" href={`/placement-test?lang=${encodeURIComponent(language)}&level=B2`} onclick={onclose} data-testid="level-placement">
					<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 11l3 3 8-8M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h9" /></svg>{t('Placement Test')}
				</a>
			{/if}
		</div>
		{#if !signedIn}
			<p class="guest" data-testid="level-guest">
				<span>{t('Sign in to change your level and keep it on every device.')}</span>
				<Button variant="primary" onclick={() => { onclose(); onsignin(); }} data-testid="level-signin">{t('Sign in')}</Button>
			</p>
		{/if}
		<ul class="levels" data-testid="level-list">
			{#each PROFICIENCY_LEVELS as l, i (l)}
				{@const on = resolveLevelCode(l) === code}
				<li>
					{#if signedIn}
						<button type="button" class="level" class:on aria-current={on ? 'true' : undefined} onclick={() => pick(l)} data-testid={`level-opt-${i}`}>
							<svg viewBox="0 0 24 24" aria-hidden="true">{#if on}<circle cx="12" cy="12" r="9" class="fill" /><path d="m8 12.5 3 3 5-6" class="mark" />{:else}<circle cx="12" cy="12" r="9" />{/if}</svg>
							<span>{l}</span>
						</button>
					{:else}
						<span class="level static" class:on aria-current={on ? 'true' : undefined}>
							<svg viewBox="0 0 24 24" aria-hidden="true">{#if on}<circle cx="12" cy="12" r="9" class="fill" /><path d="m8 12.5 3 3 5-6" class="mark" />{:else}<circle cx="12" cy="12" r="9" />{/if}</svg>
							<span>{l}</span>
						</span>
					{/if}
				</li>
			{/each}
		</ul>
	</Modal>
{/if}

<style>
	.msg {
		margin: 0 0 var(--space-4);
	}
	.row {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		margin-block-end: var(--space-3);
	}
	.row.end {
		justify-content: flex-end;
		margin: 0;
	}
	.progress {
		margin-block-end: var(--space-3);
	}
	.labels {
		display: flex;
		justify-content: space-between;
		margin-block-end: var(--space-2);
		color: var(--c-muted);
		font-size: 0.8rem;
	}
	.bar {
		block-size: 0.5rem;
		overflow: hidden;
		background: var(--c-surface-subtle);
		border-radius: 999px;
	}
	.bar span {
		display: block;
		block-size: 100%;
		background: var(--c-accent-grad);
		border-radius: 999px;
		transition: inline-size var(--duration-base) var(--ease-out);
	}
	.chip {
		display: inline-flex;
		align-items: center;
		gap: var(--space-2);
		min-block-size: 2.5rem;
		padding-inline: var(--space-3);
		color: var(--c-link);
		font-weight: 600;
		font-size: 0.9rem;
		text-decoration: none;
		background: var(--c-accent-soft);
		border-radius: 999px;
		transition: filter var(--duration-fast) var(--ease-out);
	}
	.chip:hover {
		filter: brightness(1.08);
		text-decoration: underline;
	}
	.chip:focus-visible,
	.level:focus-visible {
		outline: 2px solid var(--c-focus);
		outline-offset: 2px;
	}
	svg {
		inline-size: 1.15rem;
		flex: none;
		fill: none;
		stroke: currentColor;
		stroke-width: 2;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	.guest {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-3);
		align-items: center;
		justify-content: space-between;
		margin: 0 0 var(--space-3);
		padding: var(--space-3);
		font-size: 0.9rem;
		background: var(--c-gold-soft);
		border-radius: var(--radius);
	}
	.levels {
		display: grid;
		gap: var(--space-1);
		margin: 0;
		padding: var(--space-2) 0 0;
		list-style: none;
		border-block-start: 1px solid var(--c-border);
	}
	.level {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		inline-size: 100%;
		min-block-size: 2.75rem;
		padding: 0 var(--space-3);
		box-sizing: border-box;
		font: inherit;
		color: inherit;
		text-align: start;
		background: transparent;
		border: 0;
		border-radius: var(--radius);
	}
	button.level {
		cursor: pointer;
		transition: background var(--duration-fast) var(--ease-out);
	}
	button.level:hover {
		background: var(--c-accent-soft);
	}
	.level svg {
		stroke: var(--c-muted);
	}
	.level.on {
		font-weight: 700;
	}
	.level.on svg {
		stroke: var(--c-accent);
	}
	.level .fill {
		fill: var(--c-accent);
		stroke: var(--c-accent);
	}
	.level .mark {
		stroke: var(--c-accent-text);
	}
	@media (prefers-reduced-motion: reduce) {
		.bar span,
		button.level,
		.chip {
			transition: none;
		}
	}
</style>
