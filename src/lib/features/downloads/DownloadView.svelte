<script lang="ts">
	// The progress dialog of one download (_AudioDownloadDialog): title by state, a progress bar with "received of total", Manager, Pause or
	// Resume or Retry, Background (keep going and close) and Cancel. It closes itself, reporting success, when the file is stored.
	import { dialogTitle, downloadId, formatBytes, progressOf, type DownloadLesson } from '$lib/domain/downloads';
	import { isPodcast } from '$lib/domain/media';
	import { i18n } from '$lib/state/i18n.svelte';
	import Button from '$lib/ui/Button.svelte';
	import Progress from './Progress.svelte';
	import { offlineAudio } from './service.svelte';

	let {
		lesson,
		title = $bindable(''),
		onfinish,
		onmanager
	}: { lesson: DownloadLesson; title?: string; /** true: downloaded or kept going in the background; false: canceled. */ onfinish: (started: boolean) => void; onmanager: () => void } = $props();
	const t = i18n.t;

	const key = $derived(downloadId(lesson));
	const snap = $derived(offlineAudio.snapshots.find((s) => s.id === key) ?? null);
	let startError = $state('');
	let starting = $state(true);
	let size = $state<number | null>(null);

	$effect(() => {
		title = t(dialogTitle(snap?.state, isPodcast(lesson)));
	});
	$effect(() => {
		if (snap?.state === 'completed') onfinish(true);
	});

	$effect(() => {
		let off = false;
		void (async () => {
			try {
				const [info] = await Promise.all([offlineAudio.probe(lesson), offlineAudio.enqueue(lesson)]);
				if (!off) size = info.sizeBytes;
			} catch (e) {
				if (!off) startError = e instanceof Error ? e.message : '';
			} finally {
				if (!off) starting = false;
			}
		})();
		return () => (off = true);
	});

	const received = $derived(snap?.receivedBytes ?? 0);
	const total = $derived(snap && snap.totalBytes > 0 ? snap.totalBytes : (size ?? 0));
	const ratio = $derived(snap ? (total > 0 ? Math.min(1, received / total) : progressOf(snap)) : null);
	const sizeLabel = $derived(total > 0 ? t('{received} of {total}', { received: formatBytes(received), total: formatBytes(total) }) : formatBytes(received));
	const error = $derived(snap?.error ?? startError);
	const running = $derived(snap?.state === 'downloading' || snap?.state === 'queued');
</script>

<p class="name" data-testid="download-title">{lesson.title}</p>
<Progress {ratio} label={lesson.title} testid="download-progress" />
{#if !starting || snap}<p class="size" data-testid="download-size">{sizeLabel}</p>{/if}
{#if error}<p role="alert" class="err" data-testid="download-error">{t(error)}</p>{/if}
<div class="actions">
	<Button variant="quiet" onclick={onmanager} data-testid="download-manager">{t('Manager')}</Button>
	{#if running}
		<Button variant="quiet" onclick={() => offlineAudio.pause(key)} data-testid="download-pause">{t('Pause')}</Button>
	{:else if snap?.state === 'paused' || snap?.state === 'waitingForWifi'}
		<Button variant="quiet" onclick={() => offlineAudio.resume(key)} data-testid="download-resume">{t('Resume')}</Button>
	{:else if snap?.state === 'failed'}
		<Button variant="quiet" onclick={() => offlineAudio.retry(key)} data-testid="download-retry">{t('Retry')}</Button>
	{/if}
	{#if snap && snap.state !== 'completed' && snap.state !== 'canceled'}
		<Button variant="quiet" onclick={() => onfinish(true)} data-testid="download-background">{t('Background')}</Button>
	{/if}
	{#if snap && snap.state !== 'completed'}
		<Button variant="quiet" onclick={() => (offlineAudio.cancel(key), onfinish(false))} data-testid="download-cancel">{t('Cancel')}</Button>
	{:else if !snap && !starting}
		<Button variant="quiet" onclick={() => onfinish(false)} data-testid="download-cancel">{t('Close')}</Button>
	{/if}
</div>

<style>
	.name {
		margin: 0 0 var(--space-4);
		overflow: hidden;
		overflow-wrap: anywhere;
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
	}
	.size {
		margin: var(--space-2) 0 0;
		color: var(--c-muted);
		font-size: 0.8125rem;
	}
	.err {
		margin: var(--space-3) 0 0;
		color: var(--c-error);
		overflow-wrap: anywhere;
	}
	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		justify-content: flex-end;
		margin-block-start: var(--space-4);
	}
</style>
