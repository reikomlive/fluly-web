<script lang="ts">
	// Global now-playing bar: audio that kept playing after the person left its lesson.
	import { onMount } from 'svelte';
	import { i18n } from '$lib/state/i18n.svelte';
	import { nowPlaying } from '$lib/state/now-playing.svelte';
	import Button from '$lib/ui/Button.svelte';
	import Icon from '$lib/ui/Icon.svelte';

	const t = i18n.t;
	const c = $derived(nowPlaying.controller);
	const view = $derived(nowPlaying.view);
	const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

	onMount(() => {
		const save = () => nowPlaying.persist();
		addEventListener('pagehide', save);
		return () => removeEventListener('pagehide', save);
	});
</script>

{#if c && view}
	<section class="np" aria-label={t('Now playing')} data-testid="now-playing">
		<Button variant="primary" onclick={() => nowPlaying.toggle()} aria-label={c.playing ? t('Pause') : t('Play')} data-testid="np-toggle">
			<Icon name={c.playing ? 'pause' : 'play'} />
		</Button>
		<a class="title" href={`/lesson/${encodeURIComponent(view.id)}`} data-testid="np-title">{view.title}</a>
		<span class="time" aria-hidden="true">{fmt(c.time)}{#if c.duration > 0} / {fmt(c.duration)}{/if}</span>
		<Button variant="quiet" onclick={() => nowPlaying.close()} aria-label={t('Close')} data-testid="np-close"><Icon name="close" /></Button>
	</section>
{/if}

<style>
	.np {
		position: fixed;
		inset-inline: 0;
		inset-block-end: 0;
		z-index: 25;
		display: flex;
		align-items: center;
		gap: var(--space-3);
		padding: var(--space-2) var(--space-4);
		padding-block-end: calc(var(--space-2) + env(safe-area-inset-bottom, 0px));
		background: color-mix(in srgb, var(--c-surface-elevated) 88%, transparent);
		backdrop-filter: blur(14px);
		border-block-start: 1px solid var(--c-border-strong);
		box-shadow: 0 -4px 20px rgba(10, 8, 30, 0.14);
	}
	.title {
		flex: 1;
		min-inline-size: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		color: var(--c-text);
		font-weight: 600;
	}
	.time {
		color: var(--c-muted);
		font-variant-numeric: tabular-nums;
	}
</style>
