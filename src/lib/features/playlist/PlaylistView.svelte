<script lang="ts">
	// /playlist/:type. Flutter's route receives the lessons as router `extra` (so a reload shows nothing); here the page builds its list from the URL:
	//   /playlist/<section>      a catalog section (guided, audio, stories, native, other) for the learner's language, "Load more" pages of 50
	//   /playlist/<playlist id>  one of the signed-in person's playlists (users/{uid}/playlists/{id}.lessonIds, in stored order)
	// Optional ?lang=<code> picks the catalog language and ?ids=a,b,c keeps only those lessons, in that order. Each lesson opens in the reader.
	import { page } from '$app/state';
	import { toCard, type LessonCard, type Section } from '$lib/domain/card';
	import { parseLesson } from '$lib/domain/lesson';
	import { orderByStoredIds, resolvePlaylistTarget } from '$lib/domain/playlist';
	import { getLangCode } from '$lib/domain/language';
	import { getBackend } from '$lib/firebase/backend';
	import { i18n } from '$lib/state/i18n.svelte';
	import { session } from '$lib/state/session.svelte';
	import Button from '$lib/ui/Button.svelte';
	import SignInDialog from '../auth/SignInDialog.svelte';
	import { loadManifest, loadPage } from '../home/catalog-client';
	import { currentLearner } from '../home/learner.svelte';
	import LessonCardTile from '../home/LessonCardTile.svelte';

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
		state_ = 'ready';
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
		<p class="muted" role="status">{t('Loading...')}</p>
	{:else}
		<p class="muted" data-testid="pl-count">{shown.length} {t('Lessons')}</p>
		{#if shown.length > 0}
			<Button variant="primary" onclick={() => (location.href = `/lesson/${encodeURIComponent(shown[0].id)}`)} data-testid="pl-play">{t('Play all')}</Button>
		{/if}
		<div class="list" data-testid="pl-list">
			{#each shown as c (c.id)}<LessonCardTile card={c} />{/each}
		</div>
		{#if section && nextPage <= pages}
			<Button onclick={() => more(langParam ? getLangCode(langParam) : currentLearner().language)} disabled={busy} data-testid="pl-more">{t('Load more')}</Button>
		{/if}
	{/if}
</section>
{#if signIn}<SignInDialog onclose={() => (signIn = false)} />{/if}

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
	.list {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(16rem, 1fr));
		gap: var(--space-3);
	}
</style>
