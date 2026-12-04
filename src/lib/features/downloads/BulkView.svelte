<script lang="ts">
	// Bulk download of podcast episodes (bulk_podcast_download_sheet.dart): pick how many (the episode you opened and its show first), pick
	// where they are listed (Downloads, one of your playlists or a new one), then watch them download or send it to the background.
	import { bulkCandidates, bulkProgress, defaultBulkCount, downloadId, formatBytes, stateLabel, progressOf, type BulkResult, type DownloadLesson } from '$lib/domain/downloads';
	import { getBackend } from '$lib/firebase/backend';
	import { i18n } from '$lib/state/i18n.svelte';
	import Button from '$lib/ui/Button.svelte';
	import { podcastCatalog, withMediaUrl } from './eligibility';
	import { addToDownloadsPlaylist } from './playlist';
	import Progress from './Progress.svelte';
	import { offlineAudio } from './service.svelte';

	let {
		seed,
		uid,
		title = $bindable(''),
		onresult,
		onclose
	}: { seed: DownloadLesson; uid: string | null; title?: string; onresult: (r: BulkResult) => void; onclose: () => void } = $props();
	const t = i18n.t;

	const DOWNLOADS = '__downloads__';
	const NEW = '__new__';
	let stage = $state<'loading' | 'error' | 'empty' | 'form' | 'progress'>('loading');
	let available = $state.raw<DownloadLesson[]>([]);
	let playlists = $state.raw<Array<{ id: string; name: string }>>([]);
	let count = $state(0);
	let destination = $state(DOWNLOADS);
	let newName = $state('');
	let queuing = $state(false);
	let requested = $state.raw<DownloadLesson[]>([]);
	let failed = $state(0);
	let queuedCount = $state(0);
	let destName = $state('Downloads');

	$effect(() => {
		title = stage === 'progress' ? (allFinished ? t('Bulk download finished') : t('Downloading podcasts')) : t('Bulk download podcasts');
	});

	async function load() {
		stage = 'loading';
		try {
			await offlineAudio.initialize();
			const catalog = await podcastCatalog(seed.language);
			const candidates = bulkCandidates(seed, catalog);
			const busy = new Set(offlineAudio.snapshots.filter((s) => s.state === 'queued' || s.state === 'downloading' || s.state === 'paused' || s.state === 'waitingForWifi').map((s) => s.id));
			const downloaded = await Promise.all(candidates.map((c) => offlineAudio.isDownloaded(c)));
			available = candidates.filter((c, i) => !downloaded[i] && !busy.has(downloadId(c)));
			if (uid) {
				try {
					playlists = (await (await getBackend()).listPlaylists(uid, seed.language)).filter((p) => p.kind !== 'downloads').map((p) => ({ id: p.id, name: p.name.trim() || t('Playlist') })).sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
				} catch {
					playlists = [];
				}
			}
			count = defaultBulkCount(available.length);
			stage = available.length === 0 ? 'empty' : 'form';
		} catch {
			stage = 'error';
		}
	}
	$effect(() => void load());

	const destinationName = $derived(destination === DOWNLOADS ? t('Downloads') : destination === NEW ? newName.trim() : (playlists.find((p) => p.id === destination)?.name ?? t('Downloads')));
	const ids = $derived(new Set(requested.map(downloadId)));
	const snaps = $derived(offlineAudio.snapshots.filter((s) => ids.has(s.id)));
	const overall = $derived(bulkProgress(snaps, requested.length, failed));
	const completed = $derived(snaps.filter((s) => s.state === 'completed').length);
	const allFinished = $derived(requested.length > 0 && !queuing && snaps.filter((s) => s.state === 'completed' || s.state === 'failed' || s.state === 'canceled').length + failed >= requested.length);
	const received = $derived(snaps.reduce((n, s) => n + s.receivedBytes, 0));
	const known = $derived(snaps.reduce((n, s) => n + s.totalBytes, 0));

	async function start() {
		if (count <= 0 || queuing || (destination === NEW && newName.trim() === '')) return;
		requested = available.slice(0, count);
		queuing = true;
		failed = 0;
		queuedCount = 0;
		destName = destinationName;
		stage = 'progress';
		const queued: DownloadLesson[] = [];
		for (const episode of requested) {
			try {
				const full = await withMediaUrl(episode);
				if (!full) throw new Error('no audio');
				await offlineAudio.enqueue(full);
				queued.push(full);
				queuedCount = queued.length;
			} catch {
				failed++;
			}
		}
		let where = destName;
		if (queued.length > 0 && uid) {
			try {
				const b = await getBackend();
				const items = queued.map((l) => ({ id: l.id, imageUrl: l.imageUrl }));
				if (destination === DOWNLOADS) await addToDownloadsPlaylist(uid, queued);
				else if (destination === NEW) await b.createPlaylistWithLessons(uid, newName.trim(), queued[0].language, items);
				else await b.addLessonsToPlaylist(uid, destination, items);
			} catch {
				where = t('the download queue');
			}
		}
		destName = where;
		queuing = false;
		onresult({ queued: queued.length, failed, destination: where });
	}
</script>

{#if stage === 'loading'}
	<p class="muted" role="status">{t('Loading...')}</p>
{:else if stage === 'error'}
	<p role="alert" class="err">{t('That did not work. Please try again.')}</p>
	<div class="actions"><Button variant="primary" onclick={() => void load()}>{t('Try again')}</Button></div>
{:else if stage === 'empty'}
	<p data-testid="bulk-empty">{t('All available podcasts are already downloaded or queued.')}</p>
	<div class="actions"><Button variant="primary" onclick={onclose}>{t('Done')}</Button></div>
{:else if stage === 'form'}
	<form onsubmit={(e) => (e.preventDefault(), void start())}>
		<p class="lead" data-testid="bulk-available">{t('{count} downloadable episodes are available. Episodes from {show} are queued first.', { count: available.length, show: seed.seriesTitle ?? t('this show') })}</p>
		<label class="count">
			<span class="row"><strong>{t('Number of podcasts')}</strong><output data-testid="bulk-count">{count}</output></span>
			{#if available.length > 1}
				<input type="range" min="1" max={available.length} step="1" bind:value={count} aria-valuetext={String(count)} data-testid="bulk-slider" />
			{/if}
		</label>
		<label class="dest">
			<strong>{t('Save to playlist')}</strong>
			<select bind:value={destination} data-testid="bulk-destination">
				<option value={DOWNLOADS}>{t('Downloads (default)')}</option>
				{#each playlists as p (p.id)}<option value={p.id}>{p.name}</option>{/each}
				{#if uid}<option value={NEW}>{t('Create new playlist...')}</option>{/if}
			</select>
		</label>
		{#if destination === NEW}
			<label class="dest">
				<strong>{t('Playlist name')}</strong>
				<input bind:value={newName} maxlength="80" autocomplete="off" data-testid="bulk-new-name" />
			</label>
		{/if}
		<div class="actions">
			<Button variant="quiet" onclick={onclose}>{t('Cancel')}</Button>
			<Button type="submit" variant="primary" disabled={queuing || (destination === NEW && newName.trim() === '')} data-testid="bulk-start">{t('Download {count} podcasts', { count })}</Button>
		</div>
	</form>
{:else}
	<p class="lead" data-testid="bulk-summary">{allFinished ? t('{completed} of {total} downloaded.', { completed, total: requested.length }) : t('{completed} of {total} complete. Saved to {name}.', { completed, total: requested.length, name: destName })}</p>
	<Progress ratio={overall} label={t('Downloading podcasts')} testid="bulk-progress" />
	<p class="row small"><span>{Math.round(overall * 100)}%</span><span>{known > 0 ? t('{received} of {total}', { received: formatBytes(received), total: formatBytes(known) }) : formatBytes(received)}</span></p>
	{#if queuing}<p class="muted">{t('Preparing the remaining downloads…')}</p>{/if}
	{#if failed > 0}<p class="err" role="alert">{t('{count} could not be added to the queue.', { count: failed })}</p>{/if}
	<ul class="eps">
		{#each requested as e (downloadId(e))}
			{@const s = snaps.find((x) => x.id === downloadId(e))}
			<li data-testid="bulk-episode" data-state={s?.state ?? 'pending'}>
				<span class="ttl">{e.title}</span>
				<span class="muted">{s ? `${t(stateLabel(s.state))} · ${formatBytes(s.receivedBytes)}${s.totalBytes > 0 ? ` / ${formatBytes(s.totalBytes)}` : ''}` : t('Preparing…')}</span>
				{#if s && progressOf(s) !== null && s.state !== 'completed'}<Progress ratio={progressOf(s)} label={e.title} thin />{/if}
				{#if s?.error}<span class="err">{t(s.error)}</span>{/if}
			</li>
		{/each}
	</ul>
	<div class="actions">
		<Button variant="primary" onclick={onclose} data-testid="bulk-done">{allFinished ? t('Done') : t('Background')}</Button>
	</div>
	<p class="muted center">{allFinished ? t('Completed files are ready for offline listening.') : t('You can keep using Fluly. Progress remains available in the Download manager.')}</p>
{/if}

<style>
	.lead {
		margin: 0 0 var(--space-4);
	}
	.muted {
		margin: 0;
		color: var(--c-muted);
		font-size: 0.8125rem;
	}
	.center {
		text-align: center;
		margin-block-start: var(--space-3);
	}
	.err {
		margin: var(--space-2) 0 0;
		color: var(--c-error);
		overflow-wrap: anywhere;
		font-size: 0.8125rem;
	}
	.count,
	.dest {
		display: grid;
		gap: var(--space-2);
		margin-block-end: var(--space-4);
	}
	.row {
		display: flex;
		justify-content: space-between;
		gap: var(--space-3);
	}
	.small {
		margin: var(--space-2) 0 0;
		font-size: 0.8125rem;
	}
	output {
		font-weight: 800;
		color: var(--c-accent);
	}
	input[type='range'] {
		inline-size: 100%;
		min-block-size: 2.75rem;
	}
	select,
	input:not([type='range']) {
		min-block-size: 2.75rem;
		box-sizing: border-box;
		padding-inline: var(--space-3);
		font: inherit;
		color: var(--c-text);
		background: var(--c-surface);
		border: 1px solid var(--c-border-strong);
		border-radius: var(--radius);
	}
	select:focus-visible,
	input:focus-visible {
		outline: 3px solid var(--c-focus);
		outline-offset: 2px;
	}
	.eps {
		display: grid;
		gap: var(--space-2);
		margin: var(--space-4) 0 0;
		padding: 0;
		list-style: none;
		max-block-size: 36dvh;
		overflow-y: auto;
	}
	.eps li {
		display: grid;
		gap: var(--space-1);
		padding: var(--space-3);
		background: var(--c-surface-subtle);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
	}
	.ttl {
		overflow: hidden;
		font-weight: 700;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.actions {
		display: flex;
		gap: var(--space-2);
		justify-content: flex-end;
		margin-block-start: var(--space-4);
	}
</style>
