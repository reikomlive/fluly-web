<script lang="ts">
	// ChallengeOverlay's sheet: someone challenged me to a Word Duel. 30 seconds with a countdown ring, then it declines itself.
	import { onMount } from 'svelte';
	import type { GameChallenge } from '$lib/domain/games';
	import { i18n } from '$lib/state/i18n.svelte';
	import Button from '$lib/ui/Button.svelte';
	import Modal from '$lib/ui/Modal.svelte';

	let { challenge, onaccept, ondecline }: { challenge: GameChallenge; onaccept: () => void; ondecline: () => void } = $props();
	const t = i18n.t;
	const TOTAL = 30;
	const R = 22;
	const C = 2 * Math.PI * R;
	let left = $state(TOTAL);
	let accepting = $state(false);
	const urgent = $derived(left / TOTAL < 0.3);

	onMount(() => {
		const timer = setInterval(() => {
			left--;
			if (left <= 0) {
				clearInterval(timer);
				if (!accepting) ondecline();
			}
		}, 1000);
		return () => clearInterval(timer);
	});
	function accept() {
		accepting = true;
		onaccept();
	}
</script>

<Modal title={t('{name} challenged you!', { name: challenge.fromDisplayName })} blocking sheet testid="ch-sheet">
	<div class="who">
		<p class="muted">⚔️ {t('Word Duel')} · {challenge.difficultyLevel}</p>
		<div class="ring" class:urgent role="timer" aria-label={t('{seconds} seconds left', { seconds: String(Math.max(0, left)) })} data-testid="ch-ring">
			<svg viewBox="0 0 52 52" width="52" height="52" aria-hidden="true">
				<circle cx="26" cy="26" r={R} class="track" />
				<circle cx="26" cy="26" r={R} class="bar" stroke-dasharray={C} stroke-dashoffset={C * (1 - Math.max(0, left) / TOTAL)} transform="rotate(-90 26 26)" />
			</svg>
			<span aria-hidden="true" data-testid="ch-left">{Math.max(0, left)}</span>
		</div>
	</div>
	{#if accepting}
		<p class="muted" role="status">{t('Loading...')}</p>
	{:else}
		<div class="row">
			<Button variant="quiet" onclick={ondecline} data-testid="ch-decline">{t('Decline')}</Button>
			<Button variant="primary" onclick={accept} data-testid="ch-accept">⚔️ {t('Accept')}</Button>
		</div>
	{/if}
</Modal>

<style>
	.who {
		display: flex;
		gap: var(--space-3);
		align-items: center;
		justify-content: space-between;
	}
	p {
		margin: 0;
	}
	.muted {
		color: var(--c-muted);
	}
	.ring {
		position: relative;
		display: grid;
		flex: none;
		place-items: center;
		inline-size: 52px;
		block-size: 52px;
		color: var(--c-accent, #2e7d32);
		font-weight: 700;
	}
	.ring.urgent {
		color: var(--c-danger, #b3261e);
	}
	.ring svg {
		position: absolute;
		inset: 0;
	}
	.ring span {
		position: relative;
	}
	.track,
	.bar {
		fill: none;
		stroke: currentColor;
		stroke-width: 4;
	}
	.track {
		opacity: 0.15;
	}
	.row {
		display: flex;
		gap: var(--space-2);
		justify-content: flex-end;
		margin-block-start: var(--space-4);
	}
</style>
