<script lang="ts">
	// The ⋮ menu of a lesson card (showLessonOptions): Favorite or Save & Copy, Add to playlist, Share, and for the owner
	// Publish/Unpublish and Delete. The same Firestore writes as the Flutter app. Loaded on first use, never with a lesson page.
	import type { Component } from 'svelte';
	import { cardImage, type LessonCard } from '$lib/domain/card';
	import { isPodcast } from '$lib/domain/media';
		import { isCreatedByMe, menuEntries, playlistThumbnail, publishBlocked, viewToLessonDoc, type LessonAction } from '$lib/domain/lesson-actions';
	import type { LessonView } from '$lib/domain/lesson-view';
	import { downloadId, menuLabel, type BulkResult, type DownloadLesson } from '$lib/domain/downloads';
	import { getBackend, type PlaylistSummary } from '$lib/firebase/backend';
	import { i18n } from '$lib/state/i18n.svelte';
	import Button from '$lib/ui/Button.svelte';
	import Modal from '$lib/ui/Modal.svelte';
	import LessonShareBody from '../inbox/LessonShareBody.svelte';
	import { session } from '$lib/state/session.svelte';
	import { toast } from '$lib/ui/toast';

	let {
		card,
		uid,
		onclose,
		onupdate,
		onremove
	}: { card: LessonCard; uid: string | null; onclose: () => void; onupdate?: (id: string, patch: Partial<LessonCard>) => void; onremove?: (id: string) => void } = $props();
	const t = i18n.t;

	type View = 'menu' | 'rewrite' | 'playlist' | 'publish' | 'delete' | 'share' | 'download' | 'bulk' | 'manager';
	let view = $state<View>('menu');
	let busy = $state(false);
	let message = $state('');
	let playlists = $state<PlaylistSummary[] | null>(null);
	let newName = $state('');

	let modal: Modal;

	// Offline audio: whether this lesson may be saved is read from the full lesson, and the download code is fetched only for audio.
	let dlLesson = $state.raw<DownloadLesson | null>(null);
	let svc = $state.raw<(typeof import('../downloads/service.svelte'))['offlineAudio'] | null>(null);
	let stored = $state(false);
	let DownloadView = $state.raw<Component<any> | null>(null);
	let BulkView = $state.raw<Component<any> | null>(null);
	let RewriteBody = $state.raw<Component<any> | null>(null);
	let ManagerBody = $state.raw<Component<any> | null>(null);
	let sub = $state('');
	let bulkResult: BulkResult | null = null;
	let finished = false;
	$effect(() => {
		if (card.mediaKind !== 'audio') return;
		let off = false;
		void (async () => {
			const lesson = await (await import('../downloads/eligibility')).downloadLessonFor(card);
			if (off || !lesson) return;
			const { offlineAudio } = await import('../downloads/service.svelte');
			await offlineAudio.initialize();
			const has = await offlineAudio.isDownloaded(lesson);
			if (off) return;
			stored = has;
			svc = offlineAudio;
			dlLesson = lesson;
		})();
		return () => (off = true);
	});
	const dlSnap = $derived(svc && dlLesson ? (svc.snapshots.find((s) => s.id === downloadId(dlLesson as DownloadLesson)) ?? null) : null);
	const isStored = $derived(dlSnap ? dlSnap.state === 'completed' : stored);
	const entries = $derived(menuEntries(card, uid, dlLesson ? { label: menuLabel(isStored, dlSnap?.state), bulk: isPodcast({ userId: dlLesson.userId, source: dlLesson.source, metadata: dlLesson.metadata }) } : null, { premium: session.profile?.isPremium === true }));
	const createdByMe = $derived(isCreatedByMe(card, uid));
	const ICONS: Record<LessonAction, string> = {
		rewrite: 'M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9zM19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z',
		publish: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18',
		favorite: 'm12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.2 6.4 20.2l1.1-6.2L3 9.6l6.2-.9z',
		playlist: 'M4 6h12M4 11h12M4 16h7M17 14v6l5-3z',
		share: 'M12 15V3m0 0L8 7m4-4 4 4M5 12v8h14v-8',
		delete: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
		download: 'M12 3v12m0 0-4-4m4 4 4-4M5 21h14',
		bulk: 'M12 5v10m0 0-3.5-3.5M12 15l3.5-3.5M4 19h16M7 3h10'
	};

	function pick(a: LessonAction) {
		message = '';
		if (a === 'rewrite') void openRewrite();
		else if (a === 'share') view = 'share';
		else if (a === 'download') void download();
		else if (a === 'bulk') void openBulk();
		else if (a === 'favorite') void favorite();
		else if (a === 'playlist') void openPlaylists();
		else if (a === 'publish') {
			if (publishBlocked(card)) {
				toast(t('Cannot share local videos.'));
				return onclose();
			}
			if (card.isPublic) void setPublic(false);
			else view = 'publish';
		} else view = 'delete';
	}

	async function download() {
		if (!dlLesson || !svc) return;
		if (isStored) {
			busy = true;
			const lesson = dlLesson;
			await svc.removeLesson(lesson);
			const { removeFromDownloadsPlaylist } = await import('../downloads/playlist');
			await removeFromDownloadsPlaylist(uid, lesson);
			toast(t('Offline download removed.'));
			return modal.close();
		}
		DownloadView ??= (await import('../downloads/DownloadView.svelte')).default;
		view = 'download';
	}

	/** The dialog is done: started (finished or sent to the background) lists the lesson in Downloads and says so; canceled just closes. */
	async function finishDownload(started: boolean, close = true) {
		if (finished) return;
		finished = true;
		const lesson = dlLesson;
		const snap = dlSnap;
		if (started && lesson) {
			const { addToDownloadsPlaylist } = await import('../downloads/playlist');
			await addToDownloadsPlaylist(uid, [lesson]);
			toast(snap?.state !== 'completed' ? t('Download continues in the background and is in Downloads.') : uid ? t('Audio downloaded and added to Downloads.') : t('Audio is available offline.'));
		}
		if (close) modal.close();
	}

	async function openRewrite() {
		if (!uid) {
			toast(t('Please login to use AI features'));
			return onclose();
		}
		RewriteBody ??= (await import('./RewriteBody.svelte')).default;
		view = 'rewrite';
	}
	async function openBulk() {
		BulkView ??= (await import('../downloads/BulkView.svelte')).default;
		view = 'bulk';
	}
	async function openManager() {
		if (view === 'download') void finishDownload(true, false); // the download goes on: it is listed in Downloads like a Background press
		ManagerBody ??= (await import('../downloads/ManagerBody.svelte')).default;
		view = 'manager';
	}
	/** Escape or a tap outside: a running download goes on in the background (Flutter's dialog cannot be dismissed; Background is the way out). */
	function dialogClosed() {
		if (view === 'download') void finishDownload(true, false);
		if (view === 'bulk' && bulkResult) {
			const r = bulkResult;
			toast(`${t('{queued} podcasts queued in {destination}.', { queued: r.queued, destination: r.destination })}${r.failed > 0 ? ` ${t('{failed} could not be queued.', { failed: r.failed })}` : ''}`);
		}
		onclose();
	}

	async function fail() {
		busy = false;
		message = t('That did not work. Please try again.');
	}

	async function favorite() {
		if (!uid || busy) return;
		busy = true;
		try {
			const b = await getBackend();
			if (card.owner === uid) {
				const next = !card.isFavorite;
				await b.updateLessonFlags(card.id, { isFavorite: next });
				onupdate?.(card.id, { isFavorite: next });
			} else {
				const saved = await b.saveLessonToLibrary(await copySource(), uid, { favorite: true });
				toast(saved ? t('Saved to your library.') : t('Already in your library.'));
			}
			onclose();
		} catch {
			await fail();
		}
	}

	/** The lesson to copy: a bundled lesson comes as its reader view, anything else from `lessons/{id}`. */
	async function copySource(): Promise<Record<string, unknown>> {
		const res = await fetch(`/catalog/lessons/${encodeURIComponent(card.id)}.json`).catch(() => null);
		const bundled = res?.ok ? ((await res.json().catch(() => null)) as LessonView | null) : null;
		if (bundled) return viewToLessonDoc(bundled, { uid: uid ?? '', originalAuthorId: card.owner, now: new Date() });
		const doc = await (await getBackend()).getSharedLesson(card.id);
		if (!doc) throw new Error('lesson not found');
		return { ...doc.data, id: card.id };
	}

	async function setPublic(next: boolean) {
		if (busy) return;
		busy = true;
		try {
			await (await getBackend()).updateLessonFlags(card.id, { isPublic: next });
			onupdate?.(card.id, { isPublic: next });
			toast(next ? t('Published to Community!') : t('Lesson is now Private.'));
			onclose();
		} catch {
			await fail();
		}
	}

	async function remove() {
		if (busy) return;
		busy = true;
		try {
			await (await getBackend()).deleteLesson(card.id);
			onremove?.(card.id);
			toast(t('Lesson deleted.'));
			onclose();
		} catch {
			await fail();
		}
	}

	let stopWatch = () => {};
	async function openPlaylists() {
		if (!uid) return;
		view = 'playlist';
		const b = await getBackend();
		stopWatch();
		stopWatch = b.watchPlaylists(uid, card.language, (l) => (playlists = l), () => (playlists = []));
	}
	$effect(() => () => stopWatch());

	async function addTo(p: PlaylistSummary) {
		if (!uid || busy) return;
		if (p.lessonIds.includes(card.id)) {
			message = t('Already in this playlist');
			return;
		}
		busy = true;
		try {
			await (await getBackend()).addLessonToPlaylist(uid, p.id, { id: card.id, imageUrl: playlistThumbnail(card) || null });
			toast(t('Added to {name}', { name: p.name }));
			onclose();
		} catch {
			await fail();
		}
	}

	async function createPlaylist() {
		const name = newName.trim();
		if (!uid || name === '' || busy) return;
		busy = true;
		try {
			await (await getBackend()).createPlaylistWithLesson(uid, name, { id: card.id, language: card.language, imageUrl: cardImage(card) });
			toast(t('Created playlist {name}', { name }));
			onclose();
		} catch {
			await fail();
		}
	}

	const title = $derived(
		view === 'rewrite' ? t('Target Level') : view === 'download' || view === 'bulk' ? sub : view === 'manager' ? t('Offline downloads') : view === 'share' ? t('Share') : view === 'publish' ? t('Share to Community?') : view === 'delete' ? t('Delete Lesson?') : view === 'playlist' ? t('Select Playlist') : card.title
	);
</script>

<Modal bind:this={modal} {title} onclose={dialogClosed} sheet testid="lesson-options" blocking={busy}>
	{#if view === 'menu'}
		<ul class="grid">
			{#each entries as e (e.action)}
				<li>
					<button type="button" class:danger={e.action === 'delete'} onclick={() => pick(e.action)} disabled={busy} data-testid={`opt-${e.action}`}>
						<span class="ico">
							<svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true" fill={e.action === 'favorite' && card.isFavorite ? 'currentColor' : 'none'} stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d={ICONS[e.action]} /></svg>
						</span>
						{t(e.label)}
						{#if e.pro}<span class="pro" data-testid="opt-pro">{t('Pro')}</span>{/if}
					</button>
				</li>
			{/each}
		</ul>
		{#if message}<p role="alert" class="err" data-testid="opt-message">{message}</p>{/if}
	{:else if view === 'rewrite' && RewriteBody && uid}
		<RewriteBody {card} {uid} source={copySource} {onclose} onbusy={(b: boolean) => (busy = b)} />
	{:else if view === 'download' && DownloadView && dlLesson}
		<DownloadView lesson={dlLesson} bind:title={sub} onfinish={(started: boolean) => void finishDownload(started)} onmanager={() => void openManager()} />
	{:else if view === 'bulk' && BulkView && dlLesson}
		<BulkView seed={dlLesson} {uid} bind:title={sub} onresult={(r: BulkResult) => (bulkResult = r)} onclose={() => modal.close()} />
	{:else if view === 'manager' && ManagerBody}
		<ManagerBody onclose={() => modal.close()} />
	{:else if view === 'share'}
		<LessonShareBody lessonId={card.id} title={card.title} {onclose} onsystemshare={onclose} />
	{:else if view === 'playlist'}
		<form class="new" onsubmit={(e) => (e.preventDefault(), void createPlaylist())}>
			<label class="sr" for="new-pl">{t('Create new playlist...')}</label>
			<input id="new-pl" bind:value={newName} placeholder={t('Create new playlist...')} maxlength="80" autocomplete="off" data-testid="new-playlist-name" />
			<Button type="submit" variant="primary" disabled={busy || newName.trim() === ''} data-testid="new-playlist-add">{t('Add')}</Button>
		</form>
		{#if playlists === null}
			<p class="muted" role="status">{t('Loading...')}</p>
		{:else if playlists.length === 0}
			<p class="muted" data-testid="no-playlists">{t('No playlists for this language yet.')}</p>
		{:else}
			<ul class="plist">
				{#each playlists as p (p.id)}
					{@const has = p.lessonIds.includes(card.id)}
					<li>
						<button type="button" onclick={() => addTo(p)} aria-disabled={has || busy} data-testid="pick-playlist">
							<span class="pname">{p.name}</span>
							<span class="muted">{p.lessonIds.length === 1 ? t('1 lesson') : t('{count} lessons', { count: p.lessonIds.length })}</span>
							{#if has}<svg width="20" height="20" viewBox="0 0 24 24" role="img" aria-label={t('Already in this playlist')} fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12 5 5 9-10" /></svg>{/if}
						</button>
					</li>
				{/each}
			</ul>
		{/if}
		{#if message}<p role="alert" class="err" data-testid="opt-message">{message}</p>{/if}
		<div class="actions"><Button variant="quiet" onclick={onclose}>{t('Close')}</Button></div>
	{:else if view === 'publish'}
		<p>{t('This will make your lesson visible to all users. Strictly NO copyrighted content allowed.')}</p>
		{#if message}<p role="alert" class="err">{message}</p>{/if}
		<div class="actions">
			<Button variant="quiet" onclick={onclose}>{t('Cancel')}</Button>
			<Button variant="primary" onclick={() => setPublic(true)} disabled={busy} data-testid="publish-confirm">{t('Agree & Share')}</Button>
		</div>
	{:else}
		<p>{createdByMe ? t('This will permanently delete this lesson.') : t('Remove this from your library?')}</p>
		{#if message}<p role="alert" class="err">{message}</p>{/if}
		<div class="actions">
			<Button variant="quiet" onclick={onclose}>{t('Cancel')}</Button>
			<Button class="danger-btn" onclick={remove} disabled={busy} data-testid="delete-confirm">{t('Delete')}</Button>
		</div>
	{/if}
</Modal>

<style>
	.grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(5.5rem, 1fr));
		gap: var(--space-3);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.grid button {
		display: grid;
		justify-items: center;
		gap: var(--space-2);
		inline-size: 100%;
		min-block-size: 5.5rem;
		padding: var(--space-3) var(--space-2);
		font: inherit;
		font-size: 0.8125rem;
		font-weight: 700;
		color: var(--c-text);
		background: transparent;
		border: 1px solid transparent;
		border-radius: var(--radius);
		cursor: pointer;
		transition: background var(--duration-fast) var(--ease-out), transform var(--duration-fast) var(--ease-out);
	}
	.grid button:hover {
		background: var(--c-accent-soft);
	}
	.grid button:active {
		transform: scale(0.97);
	}
	.grid li {
		position: relative;
	}
	.pro {
		position: absolute;
		inset-block-start: 0.25rem;
		inset-inline-end: 0.25rem;
		padding: 0 0.4rem;
		font-size: 0.6875rem;
		font-weight: 800;
		color: #422006;
		background: #fbbf24;
		border-radius: 999px;
	}
	.ico {
		display: grid;
		place-items: center;
		inline-size: 3.25rem;
		block-size: 3.25rem;
		color: var(--c-accent);
		background: var(--c-accent-soft);
		border-radius: 50%;
	}
	.danger {
		color: var(--c-error);
	}
	.danger .ico {
		color: var(--c-error);
		background: rgba(185, 28, 28, 0.12);
	}
	button:focus-visible,
	input:focus-visible {
		outline: 3px solid var(--c-focus);
		outline-offset: 2px;
	}
	.new {
		display: flex;
		gap: var(--space-2);
		margin-block-end: var(--space-3);
	}
	input {
		flex: 1;
		min-inline-size: 0;
		min-block-size: 2.75rem;
		box-sizing: border-box;
		padding-inline: var(--space-3);
		font: inherit;
		color: var(--c-text);
		background: var(--c-surface);
		border: 1px solid var(--c-border-strong);
		border-radius: var(--radius);
	}
	.plist {
		display: grid;
		gap: var(--space-2);
		margin: 0;
		padding: 0;
		list-style: none;
		max-block-size: 40dvh;
		overflow-y: auto;
	}
	.plist button {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		inline-size: 100%;
		min-block-size: 2.75rem;
		padding-inline: var(--space-3);
		font: inherit;
		color: var(--c-text);
		text-align: start;
		background: var(--c-surface-subtle);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
		cursor: pointer;
	}
	.plist button:hover {
		border-color: var(--c-border-strong);
	}
	.pname {
		flex: 1;
		min-inline-size: 0;
		font-weight: 600;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.muted {
		color: var(--c-muted);
		font-size: 0.8125rem;
		margin: 0;
	}
	.err {
		color: var(--c-error);
		overflow-wrap: anywhere;
	}
	.actions {
		display: flex;
		justify-content: flex-end;
		gap: var(--space-2);
		margin-block-start: var(--space-4);
	}
	.sr {
		position: absolute;
		inline-size: 1px;
		block-size: 1px;
		overflow: hidden;
		clip-path: inset(50%);
	}
	:global(.danger-btn) {
		color: #fff !important;
		background: #b91c1c !important;
		border-color: transparent !important;
	}
</style>
