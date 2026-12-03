<script lang="ts">
	// /playlist/:type. Flutter's route receives the lessons as router `extra` (so a reload shows nothing); here the page builds its list from the URL:
	//   /playlist/<section>      a catalog section (guided, audio, stories, native, other) for the learner's language, "Load more" pages of 50
	//   /playlist/<playlist id>  one of the signed-in person's playlists (users/{uid}/playlists/{id}.lessonIds, in stored order)
	// Optional ?lang=<code> picks the catalog language and ?ids=a,b,c keeps only those lessons, in that order. Each lesson opens in the reader.
	import SkeletonCards from '$lib/ui/SkeletonCards.svelte';
	import { page } from '$app/state';
	import { toCard, type LessonCard, type Section } from '$lib/domain/card';
	import { parseLesson } from '$lib/domain/lesson';
	import { mergeVisiblePlaylistOrder, moveTarget, movePlaylistItem, orderByStoredIds, resolvePlaylistTarget, type PlaylistItemAction } from '$lib/domain/playlist';
	import { getLangCode } from '$lib/domain/language';
	import { getBackend } from '$lib/firebase/backend';
	import { i18n } from '$lib/state/i18n.svelte';
	import { session } from '$lib/state/session.svelte';
	import Button from '$lib/ui/Button.svelte';
	import Modal from '$lib/ui/Modal.svelte';
	import SignInDialog from '../auth/SignInDialog.svelte';
	import { loadManifest, loadPage } from '../home/catalog-client';
	import { currentLearner } from '../home/learner.svelte';
	import LessonCardTile from '../home/LessonCardTile.svelte';
	import { createWriteQueue, removeLesson, replaceOrder } from './playlist-editor';

	const t = i18n.t;
	const TITLES: Record<Section, string> = { guided: 'Guided courses', audio: 'Podcasts and audio', stories: 'Stories', native: 'Native videos', other: 'More lessons' };
	const type = $derived(page.params.type ?? '');
	// Section names are reserved; ?kind=mine forces the playlist lookup.
	const target = $derived(resolvePlaylistTarget(type, page.url.searchParams.get('kind')));
	const section = $derived(target.kind === 'section' ? target.section : null);
	const idsParam = $derived((page.url.searchParams.get('ids') ?? '').split(',').map((s) => s.trim()).filter(Boolean).slice(0, 200));
	const langParam = $derived(page.url.searchParams.get('lang')?.trim() ?? '');

	let cards = $state.raw<LessonCard[]>([]);
	let name = $state('');
	let state_ = $state<'loading' | 'ready' | 'missing' | 'guest'>('loading');
	let pages = $state(0);
	let nextPage = $state(1);
	let busy = $state(false);
	let signIn = $state(false);
	let loadedKey = '';

	// Reordering and removing (PlaylistContentSheet): only for one of the person's own playlists, listed whole (not with ?ids=).
	// `storedIds` is the order as stored (`_orderedLessonIds`): ids that could not be loaded keep their place in it.
	let storedIds = $state<string[]>([]);
	let pendingWrites = $state(0);
	let writeFailed = $state(false);
	let menuFor = $state<string | null>(null);
	let confirmFor = $state<string | null>(null);
	let dragFrom = $state<number | null>(null);
	let dragOver = $state<number | null>(null);
	const editable = $derived(target.kind === 'playlist' && idsParam.length === 0 && !!session.user);
	const queueWrite = createWriteQueue(
		(n) => (pendingWrites = n),
		() => {
			writeFailed = true;
			void resync();
		}
	);
	const menuIndex = $derived(menuFor === null ? -1 : cards.findIndex((c) => c.id === menuFor));
	const confirmCard = $derived(confirmFor === null ? null : (cards.find((c) => c.id === confirmFor) ?? null));

	const shown = $derived(idsParam.length > 0 ? idsParam.map((id) => cards.find((c) => c.id === id)).filter((c): c is LessonCard => c !== undefined) : cards);

	$effect(() => {
		if (session.status === 'unknown') return;
		const learner = currentLearner();
		const key = `${type}|${target.kind}|${langParam}|${idsParam.join(',')}|${session.user?.uid ?? ''}`;
		if (key === loadedKey) return;
		loadedKey = key;
		cards = [];
		nextPage = 1;
		void (section ? loadSection(langParam ? getLangCode(langParam) : learner.language) : loadPlaylist(learner.language));
	});

	async function loadSection(lang: string) {
		state_ = 'loading';
		const m = await loadManifest(lang);
		pages = m?.sections[section as Section]?.pages ?? 0;
		name = t(TITLES[section as Section]);
		if (pages === 0) return void (state_ = 'missing');
		await more(lang);
		state_ = 'ready';
	}

	async function more(lang: string) {
		if (busy || !section || nextPage > pages) return;
		busy = true;
		cards = [...cards, ...(await loadPage(lang, section, nextPage))];
		nextPage += 1;
		busy = false;
	}

	const MAX_CATALOG_PAGES = 30;
	async function findInCatalog(lang: string, wanted: Set<string>): Promise<LessonCard[]> {
		const found: LessonCard[] = [];
		const manifest = await loadManifest(getLangCode(lang));
		if (!manifest) return found;
		let fetched = 0;
		for (const sec of ['guided', 'audio', 'stories', 'native', 'other'] as Section[]) {
			for (let p = 1; p <= (manifest.sections[sec]?.pages ?? 0) && wanted.size > 0 && fetched < MAX_CATALOG_PAGES; p++) {
				fetched++;
				for (const c of await loadPage(getLangCode(lang), sec, p)) {
					if (wanted.delete(c.id)) found.push(c);
				}
			}
		}
		return found;
	}

	async function loadPlaylist(lang: string) {
		const uid = session.user?.uid;
		if (!uid) return void (state_ = session.status === 'guest' ? 'guest' : 'loading');
		state_ = 'loading';
		const backend = await getBackend();
		const pl = await backend.getPlaylist(uid, type);
		if (!pl) return void (state_ = 'missing');
		name = pl.name;
		const own: LessonCard[] = [];
		// Flutter fetches in chunks of 10 from the device cache and users/{uid}/lessons; ids that cannot be loaded are skipped there.
		for (let i = 0; i < pl.lessonIds.length; i += 10) {
			const chunk = pl.lessonIds.slice(i, i + 10);
			const found = await Promise.all(chunk.map(async (id) => {
				const raw = await backend.getOwnLesson(uid, id).catch(() => null);
				return raw ? toCard(parseLesson(raw, id), uid) : null;
			}));
			own.push(...found.filter((c): c is LessonCard => c !== null));
		}
		// The web has no device cache: catalog lessons that were added to the playlist (Downloads, "add to playlist") are looked up in the
		// playlist's language, section by section, until every missing id is found or the pages run out.
		const missing = new Set(pl.lessonIds.filter((id) => !own.some((c) => c.id === id)));
		const fromCatalog = missing.size > 0 ? await findInCatalog(pl.language || lang, missing) : [];
		const out = orderByStoredIds(pl.lessonIds, [...own, ...fromCatalog]);
		cards = out;
		storedIds = pl.lessonIds;
		state_ = 'ready';
	}

	/** After a failed write: what the document says now (Flutter leaves the list as the person edited it; a list that disagrees with the stored order would mislead). */
	async function resync() {
		const uid = session.user?.uid;
		if (!uid) return;
		const pl = await (await getBackend()).getPlaylist(uid, type).catch(() => null);
		if (!pl) return;
		storedIds = pl.lessonIds;
		cards = orderByStoredIds(pl.lessonIds, cards);
	}

	function applyOrder(reordered: LessonCard[]) {
		const uid = session.user?.uid;
		if (!uid || reordered.length !== cards.length) return;
		writeFailed = false;
		const ordered = mergeVisiblePlaylistOrder(storedIds, cards.map((c) => c.id), reordered.map((c) => c.id));
		cards = reordered;
		storedIds = ordered;
		void getBackend().then((b) => queueWrite(() => replaceOrder(b, uid, type, ordered)));
	}

	function move(from: number, to: number) {
		if (from === to || from < 0 || from >= cards.length) return;
		applyOrder(movePlaylistItem(cards, from, Math.min(Math.max(to, 0), cards.length - 1)));
	}

	function chooseAction(action: PlaylistItemAction) {
		const index = menuIndex;
		const card = cards[index];
		menuFor = null;
		if (!card) return;
		if (action === 'play') location.href = `/lesson/${encodeURIComponent(card.id)}`;
		else if (action === 'remove') confirmFor = card.id;
		else {
			const to = moveTarget(action, index, cards.length);
			if (to !== null) move(index, to);
		}
	}

	function confirmRemove() {
		const card = confirmCard;
		const uid = session.user?.uid;
		confirmFor = null;
		if (!card || !uid) return;
		writeFailed = false;
		cards = cards.filter((c) => c.id !== card.id);
		storedIds = storedIds.filter((id) => id !== card.id);
		void getBackend().then((b) => queueWrite(() => removeLesson(b, uid, type, card.id)));
	}

	const endDrag = () => {
		dragFrom = null;
		dragOver = null;
	};
	function drop(to: number) {
		const from = dragFrom;
		endDrag();
		if (from !== null) move(from, to);
	}
</script>

<section class="pl" aria-labelledby="pl-h">
	<h1 id="pl-h" data-testid="pl-title">{name || t('Playlist')}</h1>
	{#if state_ === 'guest'}
		<p class="muted" data-testid="pl-guest">{t('Sign in to see your playlists.')}</p>
		<Button variant="primary" onclick={() => (signIn = true)}>{t('Sign in')}</Button>
	{:else if state_ === 'missing'}
		<p class="muted" role="status" data-testid="pl-missing">{t('This playlist was not found.')}</p>
		<a href="/library">{t('Library')}</a>
	{:else if state_ === 'loading'}
		<SkeletonCards count={4} testid="playlist-skeleton" />
	{:else}
		<p class="muted" data-testid="pl-count">{shown.length} {t('Lessons')}</p>
		{#if shown.length > 0}
			<Button variant="primary" onclick={() => (location.href = `/lesson/${encodeURIComponent(shown[0].id)}`)} data-testid="pl-play">{t('Play all')}</Button>
		{/if}
		{#if editable}
			{#if pendingWrites > 0}<p class="muted" role="status" data-testid="pl-saving">{t('Saving...')}</p>{/if}
			{#if writeFailed}<p class="error" role="alert" data-testid="pl-error">{t('Could not update the playlist. Please try again.')}</p>{/if}
		{/if}
		{#if shown.length === 0}
			<p class="muted" data-testid="pl-empty">{t('Playlist is empty')}</p>
		{/if}
		<div class="list" data-testid="pl-list">
			{#each shown as c, i (c.id)}
				{#if editable}
					<!-- svelte-ignore a11y_no_static_element_interactions -->
					<div
						class="item"
						class:over={dragOver === i && dragFrom !== null && dragFrom !== i}
						class:dragging={dragFrom === i}
						draggable="true"
						data-testid="pl-item"
						ondragstart={(e) => {
							dragFrom = i;
							e.dataTransfer?.setData('text/plain', c.id);
							if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
						}}
						ondragover={(e) => {
							if (dragFrom === null) return;
							e.preventDefault();
							dragOver = i;
						}}
						ondrop={(e) => {
							e.preventDefault();
							drop(i);
						}}
						ondragend={endDrag}
					>
						<LessonCardTile card={c} />
						<button type="button" class="opts" aria-label={`${t('Playlist item options')}: ${c.title}`} aria-haspopup="dialog" data-testid="pl-options" onclick={() => (menuFor = c.id)}>&#8942;</button>
					</div>
				{:else}
					<LessonCardTile card={c} />
				{/if}
			{/each}
		</div>
		{#if section && nextPage <= pages}
			<Button onclick={() => more(langParam ? getLangCode(langParam) : currentLearner().language)} disabled={busy} data-testid="pl-more">{t('Load more')}</Button>
		{/if}
	{/if}
</section>
{#if signIn}<SignInDialog onclose={() => (signIn = false)} />{/if}
{#if menuFor !== null && menuIndex >= 0}
	<Modal title={cards[menuIndex].title} onclose={() => (menuFor = null)} testid="pl-menu">
		<div class="menu">
			<Button onclick={() => chooseAction('play')} data-testid="pl-act-play">{t('Play now')}</Button>
			<Button onclick={() => chooseAction('moveTop')} disabled={menuIndex === 0} data-testid="pl-act-top">{t('Move to top')}</Button>
			<Button onclick={() => chooseAction('moveUp')} disabled={menuIndex === 0} data-testid="pl-act-up">{t('Move up')}</Button>
			<Button onclick={() => chooseAction('moveDown')} disabled={menuIndex === cards.length - 1} data-testid="pl-act-down">{t('Move down')}</Button>
			<Button onclick={() => chooseAction('moveBottom')} disabled={menuIndex === cards.length - 1} data-testid="pl-act-bottom">{t('Move to bottom')}</Button>
			<Button class="danger" onclick={() => chooseAction('remove')} data-testid="pl-act-remove">{t('Remove from playlist')}</Button>
			<Button variant="quiet" onclick={() => (menuFor = null)}>{t('Cancel')}</Button>
		</div>
	</Modal>
{/if}
{#if confirmCard}
	<Modal title={t('Remove from playlist?')} onclose={() => (confirmFor = null)} testid="pl-confirm">
		<p>{t('Remove “{title}” from this playlist?', { title: confirmCard.title })}</p>
		<div class="menu row">
			<Button variant="quiet" onclick={() => (confirmFor = null)} data-testid="pl-confirm-cancel">{t('Cancel')}</Button>
			<Button variant="primary" onclick={confirmRemove} data-testid="pl-confirm-remove">{t('Remove')}</Button>
		</div>
	</Modal>
{/if}

<style>
	.pl {
		display: grid;
		gap: var(--space-4);
		max-inline-size: 60rem;
		margin-inline: auto;
		padding: var(--space-4);
	}
	h1,
	p {
		margin: 0;
	}
	.muted {
		color: var(--c-muted);
	}
	.error {
		color: var(--c-danger, #b3261e);
	}
	.item {
		position: relative;
		display: grid;
	}
	.item.dragging {
		opacity: 0.5;
	}
	.item.over {
		outline: 2px solid var(--c-accent);
		outline-offset: 2px;
		border-radius: var(--radius);
	}
	.opts {
		position: absolute;
		inset-block-start: var(--space-2);
		inset-inline-end: var(--space-2);
		min-inline-size: 2.75rem;
		min-block-size: 2.75rem;
		font: inherit;
		font-size: 1.4rem;
		line-height: 1;
		color: var(--c-text);
		cursor: pointer;
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: 50%;
	}
	.menu {
		display: grid;
		gap: var(--space-2);
	}
	.menu.row {
		grid-auto-flow: column;
		justify-content: end;
	}
	.menu :global(.danger) {
		color: var(--c-danger, #b3261e);
	}
	.list {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(16rem, 1fr));
		gap: var(--space-3);
	}
</style>
