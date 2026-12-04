<script lang="ts">
	// The Library's active downloads card (active_downloads_card.dart): hidden when nothing is queued, downloading or paused; a summary with
	// an overall bar that opens into one row per download. It reads the service, so it is loaded only on the Library.
	import { isActive, overallProgress, formatBytes, progressOf, stateLabel } from '$lib/domain/downloads';
	import { i18n } from '$lib/state/i18n.svelte';
	import Progress from './Progress.svelte';
	import { offlineAudio } from './service.svelte';

	const t = i18n.t;
	let expanded = $state(false);
	$effect(() => void offlineAudio.initialize());

	const tasks = $derived(offlineAudio.snapshots.filter(isActive));
	const overall = $derived(overallProgress(tasks));
	const n = (state: string) => tasks.filter((s) => s.state === state).length;
	const summary = $derived(
		[
			n('downloading') > 0 ? t('{count} downloading', { count: n('downloading') }) : '',
			n('queued') > 0 ? t('{count} queued', { count: n('queued') }) : '',
			n('paused') + n('waitingForWifi') > 0 ? t('{count} paused', { count: n('paused') + n('waitingForWifi') }) : ''
		]
			.filter(Boolean)
			.join(' · ')
	);
</script>

{#if tasks.length > 0}
	<section class="card" aria-label={t('Downloads')} data-testid="active-downloads">
		<button type="button" class="head" aria-expanded={expanded} aria-controls="active-dl-list" onclick={() => (expanded = !expanded)} data-testid="active-downloads-toggle">
			<span class="ico" class:pulse={n('downloading') > 0} aria-hidden="true">
				<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11m0 0-4-4m4 4 4-4M5 20h14" /></svg>
			</span>
			<span class="info">
				<strong data-testid="active-downloads-count">{t('{count} downloads active', { count: tasks.length })}</strong>
				<span class="sub">{summary || t('Preparing…')}</span>
				{#if overall.ratio !== null}
					<Progress ratio={overall.ratio} label={t('Downloads')} thin testid="active-downloads-progress" />
					<span class="nums"><span>{Math.round(overall.ratio * 100)}%</span><span>{formatBytes(overall.received)} / {formatBytes(overall.total)}</span></span>
				{/if}
			</span>
			<svg class="chev" class:open={expanded} width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6" /></svg>
		</button>
		{#if expanded}
			<ul id="active-dl-list" class="list">
				{#each tasks as s (s.id)}
					{@const ratio = progressOf(s)}
					<li data-testid="active-download" data-state={s.state}>
						<div class="row">
							<span class="ttl">{s.title}</span>
							{#if s.state === 'downloading' || s.state === 'queued'}
								<button type="button" onclick={() => offlineAudio.pause(s.id)} aria-label={t('Pause')} title={t('Pause')}><svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" /></svg></button>
							{:else}
								<button type="button" onclick={() => offlineAudio.resume(s.id)} aria-label={t('Resume')} title={t('Resume')}><svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><path d="M8 5v14l11-7z" /></svg></button>
							{/if}
							<button type="button" onclick={() => offlineAudio.cancel(s.id)} aria-label={t('Cancel')} title={t('Cancel')}><svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18" /></svg></button>
						</div>
						<span class="sub">{t(stateLabel(s.state))}{s.totalBytes > 0 ? ` · ${formatBytes(s.receivedBytes)} / ${formatBytes(s.totalBytes)}` : s.receivedBytes > 0 ? ` · ${formatBytes(s.receivedBytes)}` : ''}</span>
						{#if ratio !== null}<Progress {ratio} label={s.title} thin />{/if}
					</li>
				{/each}
			</ul>
		{/if}
	</section>
{/if}

<style>
	.card {
		background: var(--c-accent-soft);
		border: 1px solid color-mix(in srgb, var(--c-accent) 25%, transparent);
		border-radius: var(--radius-lg);
		overflow: hidden;
	}
	.head {
		display: flex;
		gap: var(--space-3);
		align-items: center;
		inline-size: 100%;
		padding: var(--space-3) var(--space-4);
		font: inherit;
		color: var(--c-text);
		text-align: start;
		background: transparent;
		border: 0;
		cursor: pointer;
	}
	.head:focus-visible,
	.list button:focus-visible {
		outline: 3px solid var(--c-focus);
		outline-offset: -3px;
	}
	.ico {
		display: grid;
		flex: none;
		place-items: center;
		inline-size: 2.6rem;
		block-size: 2.6rem;
		color: var(--c-accent);
		background: var(--c-accent-soft);
		border-radius: 50%;
	}
	.pulse {
		animation: pulse 1.2s ease-in-out infinite alternate;
	}
	@keyframes pulse {
		to {
			opacity: 0.6;
			transform: scale(1.1);
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.pulse {
			animation: none;
		}
	}
	.info {
		display: grid;
		flex: 1;
		gap: var(--space-1);
		min-inline-size: 0;
	}
	.sub,
	.nums {
		color: var(--c-muted);
		font-size: 0.75rem;
	}
	.nums {
		display: flex;
		justify-content: space-between;
	}
	.chev {
		flex: none;
		color: var(--c-muted);
		transition: transform var(--duration-fast) var(--ease-out);
	}
	.chev.open {
		transform: rotate(180deg);
	}
	.list {
		display: grid;
		margin: 0;
		padding: var(--space-1) var(--space-4);
		list-style: none;
		border-block-start: 1px solid var(--c-border);
	}
	.list li {
		display: grid;
		gap: var(--space-1);
		padding-block: var(--space-2);
	}
	.row {
		display: flex;
		align-items: center;
		gap: var(--space-1);
	}
	.ttl {
		flex: 1;
		min-inline-size: 0;
		overflow: hidden;
		font-weight: 700;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.list button {
		display: grid;
		place-items: center;
		inline-size: 2.5rem;
		block-size: 2.5rem;
		padding: 0;
		color: var(--c-text);
		background: transparent;
		border: 0;
		border-radius: 50%;
		cursor: pointer;
	}
	.list button:hover {
		background: var(--c-accent-soft);
	}
</style>
