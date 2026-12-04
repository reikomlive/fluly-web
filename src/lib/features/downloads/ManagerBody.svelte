<script lang="ts">
	// The download manager (offline_download_manager_sheet.dart): storage used and limit, every task with its controls, and the rules
	// (automatic cleanup, storage limit, concurrent downloads). "Wi-Fi only" is a phone setting: browsers do not report the connection kind.
	import { GB, formatBytes, parseSettings, progressOf, stateLabel } from '$lib/domain/downloads';
	import { i18n } from '$lib/state/i18n.svelte';
	import Button from '$lib/ui/Button.svelte';
	import { toast } from '$lib/ui/toast';
	import Progress from './Progress.svelte';
	import { offlineAudio } from './service.svelte';

	let { onclose }: { onclose?: () => void } = $props();
	const t = i18n.t;

	let usage = $state(0);
	let draft = $state(parseSettings(offlineAudio.settings));
	let saving = $state(false);
	let loaded = $state(false);
	const tasks = $derived(offlineAudio.snapshots);

	$effect(() => {
		void (async () => {
			await offlineAudio.initialize();
			draft = parseSettings(offlineAudio.settings);
			usage = await offlineAudio.storageUsageBytes();
			loaded = true;
		})();
	});
	// Keep the "used" figure honest when a download finishes or is removed while the sheet is open.
	let lastDone = '';
	$effect(() => {
		const sig = tasks.filter((s) => s.state === 'completed').map((s) => `${s.id}:${s.receivedBytes}`).join('|');
		if (!loaded || sig === lastDone) return;
		lastDone = sig;
		void offlineAudio.storageUsageBytes().then((n) => (usage = n));
	});

	async function save() {
		saving = true;
		await offlineAudio.updateSettings(draft);
		usage = await offlineAudio.storageUsageBytes();
		saving = false;
		toast(t('Download settings saved.'));
	}
	const limitGb = $derived(draft.storageLimitBytes / GB);
</script>

{#if !loaded}
	<p class="muted" role="status">{t('Loading...')}</p>
{:else}
	<p class="usage" data-testid="manager-usage">{t('{used} used of {limit}', { used: formatBytes(usage), limit: formatBytes(draft.storageLimitBytes) })}</p>
	{#if tasks.length === 0}
		<p class="empty" data-testid="manager-empty">{t('No offline audio has been requested yet.')}</p>
	{:else}
		<ul class="tasks" data-testid="manager-tasks">
			{#each tasks as s (s.id)}
				{@const ratio = progressOf(s)}
				<li data-testid="manager-task" data-state={s.state}>
					<div class="row">
						<span class="ttl">{s.title}</span>
						<span class="acts">
							{#if s.state === 'downloading' || s.state === 'queued'}
								<button type="button" onclick={() => offlineAudio.pause(s.id)} aria-label={t('Pause')} title={t('Pause')} data-testid="task-pause"><svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" /></svg></button>
							{:else if s.state === 'paused' || s.state === 'waitingForWifi'}
								<button type="button" onclick={() => offlineAudio.resume(s.id)} aria-label={t('Resume')} title={t('Resume')} data-testid="task-resume"><svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><path d="M8 5v14l11-7z" /></svg></button>
							{:else if s.state === 'failed' || s.state === 'canceled'}
								<button type="button" onclick={() => offlineAudio.retry(s.id)} aria-label={t('Retry')} title={t('Retry')} data-testid="task-retry"><svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 12a8 8 0 1 1-2.5-5.8M20 4v5h-5" /></svg></button>
							{/if}
							{#if s.state === 'completed'}
								<button type="button" onclick={() => void offlineAudio.remove(s.id)} aria-label={t('Remove download')} title={t('Remove download')} data-testid="task-remove"><svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" /></svg></button>
							{:else}
								<button type="button" onclick={() => offlineAudio.cancel(s.id)} aria-label={t('Cancel')} title={t('Cancel')} data-testid="task-cancel"><svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18" /></svg></button>
							{/if}
						</span>
					</div>
					<p class="meta">{t(stateLabel(s.state))} · {formatBytes(s.receivedBytes)}{s.totalBytes > 0 ? ` / ${formatBytes(s.totalBytes)}` : ''}</p>
					{#if ratio !== null && s.state !== 'completed'}<Progress {ratio} label={s.title} thin />{/if}
					{#if s.error}<p class="err">{t(s.error)}</p>{/if}
				</li>
			{/each}
		</ul>
	{/if}

	<form class="rules" onsubmit={(e) => (e.preventDefault(), void save())}>
		<label class="switch">
			<span>
				<strong>{t('Automatic cleanup')}</strong>
				<small>{t('Remove the oldest downloads when the storage limit is reached.')}</small>
			</span>
			<input type="checkbox" role="switch" bind:checked={draft.automaticCleanup} data-testid="manager-cleanup" />
		</label>
		<label class="limit">
			<span>{t('Storage limit: {size}', { size: formatBytes(draft.storageLimitBytes) })}</span>
			<input type="range" min="0.5" max="10" step="0.5" value={limitGb} oninput={(e) => (draft = { ...draft, storageLimitBytes: Math.round(Number(e.currentTarget.value) * GB) })} aria-valuetext={formatBytes(draft.storageLimitBytes)} data-testid="manager-limit" />
		</label>
		<label class="conc">
			<span>{t('Concurrent downloads')}</span>
			<select bind:value={draft.maxConcurrentDownloads} data-testid="manager-concurrent">
				{#each [1, 2, 3, 4] as n (n)}<option value={n}>{n}</option>{/each}
			</select>
		</label>
		<div class="actions">
			{#if onclose}<Button variant="quiet" onclick={onclose}>{t('Close')}</Button>{/if}
			<Button type="submit" variant="primary" disabled={saving} data-testid="manager-save">{t('Save download settings')}</Button>
		</div>
	</form>
{/if}

<style>
	.usage {
		margin: 0 0 var(--space-3);
		font-weight: 600;
	}
	.muted,
	.empty,
	.meta {
		margin: 0;
		color: var(--c-muted);
		font-size: 0.8125rem;
	}
	.empty {
		padding: var(--space-4);
		background: var(--c-surface-subtle);
		border-radius: var(--radius);
	}
	.tasks {
		display: grid;
		gap: var(--space-2);
		margin: 0;
		padding: 0;
		list-style: none;
		max-block-size: 38dvh;
		overflow-y: auto;
	}
	.tasks li {
		display: grid;
		gap: var(--space-1);
		padding: var(--space-3);
		background: var(--c-surface-subtle);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
	}
	.row {
		display: flex;
		gap: var(--space-2);
		align-items: center;
		justify-content: space-between;
	}
	.ttl {
		min-inline-size: 0;
		overflow: hidden;
		font-weight: 700;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.acts {
		display: flex;
		flex: none;
	}
	.acts button {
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
	.acts button:hover {
		background: var(--c-accent-soft);
	}
	.acts button:focus-visible,
	input:focus-visible,
	select:focus-visible {
		outline: 3px solid var(--c-focus);
		outline-offset: 2px;
	}
	.err {
		margin: 0;
		color: var(--c-error);
		font-size: 0.8125rem;
	}
	.rules {
		display: grid;
		gap: var(--space-3);
		margin-block-start: var(--space-5);
	}
	.switch,
	.conc {
		display: flex;
		gap: var(--space-3);
		align-items: center;
		justify-content: space-between;
	}
	.switch small {
		display: block;
		color: var(--c-muted);
		font-weight: 400;
	}
	.switch input {
		inline-size: 1.4rem;
		block-size: 1.4rem;
		flex: none;
	}
	.limit {
		display: grid;
		gap: var(--space-2);
	}
	.limit input {
		inline-size: 100%;
		min-block-size: 2.75rem;
	}
	select {
		min-block-size: 2.75rem;
		padding-inline: var(--space-3);
		font: inherit;
		color: var(--c-text);
		background: var(--c-surface);
		border: 1px solid var(--c-border-strong);
		border-radius: var(--radius);
	}
	.actions {
		display: flex;
		gap: var(--space-2);
		justify-content: flex-end;
	}
</style>
