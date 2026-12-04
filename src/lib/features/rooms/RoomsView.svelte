<script lang="ts">
	// /speak: the live feed (SpeakScreen / live_explore_tab.dart): tabs All (rooms and tutors, newest first), Tutors and Rooms, search, level and free/paid
	// filters, "Create room" and "Create Tutor Profile".
	import SkeletonRooms from '$lib/ui/SkeletonRooms.svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { blockedIds } from '$lib/domain/safety';
	import { LEVELS, parseRoom, visibleRooms, type ChatRoom } from '$lib/domain/rooms';
	import { isTutorLive, mixFeed, parseTutor, visibleTutors, type Tutor } from '$lib/domain/tutors';
	import { getBackend } from '$lib/firebase/backend';
	import { i18n } from '$lib/state/i18n.svelte';
	import { session } from '$lib/state/session.svelte';
	import Button from '$lib/ui/Button.svelte';
	import type { Component } from 'svelte';
	import CreateRoomDialog from './CreateRoomDialog.svelte';
	import RoomCard from './RoomCard.svelte';
	import TutorCard from '../tutors/TutorCard.svelte';
	import SignInDialog from '../auth/SignInDialog.svelte';

	const t = i18n.t;
	let rooms = $state.raw<ChatRoom[]>([]);
	let loaded = $state(false);
	let failed = $state(false);
	let query = $state('');
	let level = $state('Any');
	let paid = $state<'' | 'Free' | 'Paid'>('');
	let create = $state(false);
	let signIn = $state(false);

	type Tab = 'all' | 'tutors' | 'rooms';
	const TABS: ReadonlyArray<Tab> = ['all', 'tutors', 'rooms'];
	let tab = $state<Tab>('all');
	let tutors = $state.raw<Tutor[]>([]);
	let tutorsLoaded = $state(false);
	let tutorsFailed = $state(false);
	let profileDialog = $state.raw<{ C: Component } | null>(null);
	const tabLabel = (x: Tab) => (x === 'all' ? t('All') : x === 'tutors' ? t('Tutors') : t('Rooms'));
	// WAI-ARIA tabs: arrow keys, Home and End move between the tabs and select them (automatic activation)
	function tabKey(e: KeyboardEvent) {
		const i = TABS.indexOf(tab);
		const to = e.key === 'ArrowRight' || e.key === 'ArrowLeft' ? (i + (e.key === 'ArrowRight' ? 1 : -1) + TABS.length) % TABS.length : e.key === 'Home' ? 0 : e.key === 'End' ? TABS.length - 1 : -1;
		if (to < 0) return;
		e.preventDefault();
		tab = TABS[to];
		queueMicrotask(() => document.getElementById(`rm-tab-${TABS[to]}`)?.focus());
	}

	// Signed-in people get three sections between the rooms (live_explore_tab.dart): "Must-Play Games" after item 2, "Help Others" after item 5 and
	// "People" after item 8. Each is fetched on its own; with fewer rooms than a position, they follow the last room in that order.
	const SECTIONS = [
		{ id: 'games', at: 2, load: () => import('../games/GamesEntry.svelte') },
		{ id: 'practice', at: 5, load: () => import('./PracticePreview.svelte') },
		{ id: 'people', at: 8, load: () => import('./PeoplePreview.svelte') }
	] as const;
	let loadedSections = $state.raw<Record<string, Component>>({});
	$effect(() => {
		if (session.status !== 'signed-in') return;
		for (const s of SECTIONS) if (!loadedSections[s.id]) void s.load().then((m) => (loadedSections = { ...loadedSections, [s.id]: m.default as Component }));
	});
	const inserts = $derived(session.status === 'signed-in' ? SECTIONS.flatMap((s) => (loadedSections[s.id] ? [{ id: s.id, at: s.at, C: loadedSections[s.id] }] : [])) : []);
	// The "{Language} suggestions" header above the feed ("Popular suggestions" for guests).
	const suggestions = $derived.by(() => {
		const code = session.status === 'signed-in' ? session.profile?.currentLanguage : '';
		if (!code) return t('Popular suggestions');
		let name = code;
		try {
			name = new Intl.DisplayNames(['en'], { type: 'language' }).of(code) ?? code;
		} catch {
			// an unknown code is shown as it is
		}
		return t('{language} suggestions', { language: name });
	});

	const blocked = $derived(blockedIds(session.profile?.doc));
	const shown = $derived(visibleRooms(rooms, { query, level, paid, blocked }));
	const shownTutors = $derived(visibleTutors(tutors, { query, level, me: session.user?.uid, blocked }));
	const mine = $derived(tutors.find((x) => x.userId === session.user?.uid) ?? null);
	// the tutor is live when their class room (id = the tutor's id) has them in it as host
	const liveIds = $derived(new Set(tutors.filter((x) => isTutorLive(rooms.find((r) => r.id === x.id), x)).map((x) => x.id)));
	const feed = $derived(tab === 'all' ? mixFeed(shown, shownTutors) : tab === 'rooms' ? mixFeed(shown, []) : mixFeed([], shownTutors));
	const ready = $derived(tab === 'tutors' ? tutorsLoaded : tab === 'rooms' ? loaded : loaded && tutorsLoaded);
	const hardFail = $derived(tab === 'tutors' ? tutorsFailed : failed);
	const emptyText = $derived(tab === 'tutors' ? t('No tutors found.') : t('No live rooms right now. Create one!'));

	$effect(() => {
		let stop = () => {};
		let off = false;
		void getBackend().then((b) => {
			if (off) return;
			stop = b.watchRooms(
				(docs) => {
					rooms = docs.map((d) => parseRoom(d.id, d.data));
					loaded = true;
				},
				() => {
					failed = true;
					loaded = true;
				}
			);
		});
		return () => {
			off = true;
			stop();
		};
	});

	async function loadTutors() {
		try {
			tutors = (await (await getBackend()).getTutors()).map((d) => parseTutor(d.id, d.data));
			tutorsFailed = false;
		} catch {
			tutorsFailed = true;
		}
		tutorsLoaded = true;
	}
	void loadTutors();

	function openTutorProfile() {
		if (session.status !== 'signed-in') return void (signIn = true);
		void import('../tutors/TutorProfileDialog.svelte').then((m) => (profileDialog = { C: m.default as Component }));
	}
	function closeProfile() {
		profileDialog = null;
		queueMicrotask(() => document.querySelector<HTMLElement>('[data-testid="rm-create-tutor"]')?.focus());
	}
	const savedTutor = (x: Tutor) => (tutors = [x, ...tutors.filter((y) => y.id !== x.id)]);
	const removedTutor = (id: string) => (tutors = tutors.filter((y) => y.id !== id));

	function openCreate() {
		if (session.status !== 'signed-in') return void (signIn = true);
		create = true;
	}

	// /speak?create=1 (the chat's Go live button, the live stories bar): the create-room sheet opens at once; the parameter is dropped so a
	// reload or Back does not open it again. Guests are asked to sign in instead.
	let handledCreate = false;
	$effect(() => {
		if (handledCreate || page.url.searchParams.get('create') !== '1' || (session.status !== 'signed-in' && session.status !== 'guest')) return;
		handledCreate = true;
		openCreate();
		void goto('/speak', { replaceState: true, noScroll: true, keepFocus: true });
	});
	// the dialog is unmounted by {#if}: focus goes back to Create room by hand
	function closeCreate() {
		create = false;
		queueMicrotask(() => document.querySelector<HTMLElement>('[data-testid="rm-create"]')?.focus());
	}
</script>

<section class="rooms" aria-labelledby="rm-h">
	<header class="head">
		<h1 id="rm-h">{t('Speak')}</h1>
		<span class="actions">
			<Button variant="quiet" onclick={openTutorProfile} data-testid="rm-create-tutor">{mine ? t('Edit Tutor Profile') : t('Create Tutor Profile')}</Button>
			<Button variant="primary" onclick={openCreate} data-testid="rm-create">{t('Create room')}</Button>
		</span>
	</header>
	<div class="tabs" role="tablist" aria-label={t('Speak')} data-testid="rm-tabs">
		{#each TABS as x (x)}
			<button type="button" role="tab" id={`rm-tab-${x}`} class="tab" aria-selected={tab === x} aria-controls="rm-panel" tabindex={tab === x ? 0 : -1} onclick={() => (tab = x)} onkeydown={tabKey} data-testid={`rm-tab-${x}`}>{tabLabel(x)}</button>
		{/each}
	</div>
	<div class="filters">
		<input type="search" bind:value={query} placeholder={tab === 'tutors' ? t('Search tutors by name...') : t('Search rooms or hosts...')} aria-label={tab === 'tutors' ? t('Search tutors by name...') : t('Search rooms or hosts...')} data-testid="rm-search" />
		<select bind:value={level} aria-label={t('Language Level')} data-testid="rm-level">{#each LEVELS as l (l)}<option value={l}>{l === 'Any' ? t('Any level') : t(l)}</option>{/each}</select>
		{#if tab !== 'tutors'}<select bind:value={paid} aria-label={t('Access')} data-testid="rm-paid"><option value="">{t('Free and password rooms')}</option><option value="Free">{t('Free')}</option><option value="Paid">{t('Password')}</option></select>{/if}
	</div>
	<p class="suggest" data-testid="rm-suggestions"><span aria-hidden="true">✨</span> {suggestions}</p>
	<div id="rm-panel" role="tabpanel" aria-labelledby={`rm-tab-${tab}`} class="panel">
		{#if !ready}
			<SkeletonRooms kinds={tab === 'all' ? ['room', 'tutor', 'room', 'tutor'] : tab === 'tutors' ? ['tutor', 'tutor', 'tutor', 'tutor'] : ['room', 'room', 'room', 'room']} testid="rm-skeleton" />
		{:else if hardFail}
			<p role="alert">{tab === 'tutors' ? t('Could not load tutors. Please try again.') : t('Could not load rooms. Please try again.')}</p>
		{:else if feed.length === 0}
			<p class="muted" data-testid="rm-empty">{emptyText}</p>
		{:else}
			<ul class="list" data-testid="rm-list">
				{#each feed as it, i (it.kind === 'room' ? `r:${it.room.id}` : `t:${it.tutor.id}`)}
					<li>{#if it.kind === 'room'}<RoomCard room={it.room} />{:else}<TutorCard tutor={it.tutor} live={liveIds.has(it.tutor.id)} onsignin={() => (signIn = true)} ondeleted={removedTutor} />{/if}</li>
					{#if tab === 'all'}{#each inserts as ins (ins.id)}{#if Math.min(ins.at, feed.length) === i + 1}{@const C = ins.C}<li class="section-li"><C /></li>{/if}{/each}{/if}
				{/each}
			</ul>
		{/if}
		{#if tab === 'all' && ready && (hardFail || feed.length === 0)}{#each inserts as ins (ins.id)}{@const C = ins.C}<div class="section-li"><C /></div>{/each}{/if}
	</div>
</section>

{#if create}<CreateRoomDialog onclose={closeCreate} oncreated={() => (create = false)} />{/if}
{#if profileDialog}{@const P = profileDialog.C}<P existing={mine} onclose={closeProfile} onsaved={savedTutor} />{/if}
{#if signIn}<SignInDialog onclose={() => (signIn = false)} />{/if}

<style>
	.rooms {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--space-3);
		max-inline-size: 44rem;
		margin-inline: auto;
		padding: var(--space-4);
	}
	h1,
	p {
		margin: 0;
	}
	.head,
	.filters,
	.row {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		align-items: center;
	}
	.head {
		justify-content: space-between;
	}
	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
	}
	.tabs {
		display: flex;
		gap: var(--space-2);
		overflow-x: auto;
	}
	.tab {
		min-block-size: 2.75rem;
		padding: 0 var(--space-4);
		font: inherit;
		font-weight: 800;
		color: inherit;
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: 999px;
		cursor: pointer;
	}
	.tab[aria-selected='true'] {
		color: var(--c-accent-text);
		background: var(--c-accent);
		border-color: var(--c-accent);
	}
	.panel {
		display: grid;
		gap: var(--space-3);
	}
	.row {
		justify-content: flex-end;
		margin-block-start: var(--space-3);
	}
	.filters input {
		flex: 1 1 12rem;
	}
	input,
	select,
	textarea {
		padding: var(--space-2) var(--space-3);
		font: inherit;
		color: inherit;
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
	}
	label {
		display: grid;
		gap: var(--space-1);
		margin-block-end: var(--space-2);
	}
	.muted {
		color: var(--c-muted);
	}
	.suggest {
		font-size: 0.9375rem;
		font-weight: 900;
	}
	.section-li {
		display: grid;
		min-inline-size: 0;
	}
	.list {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--space-2);
		margin: 0;
		padding: 0;
		list-style: none;
	}
</style>
