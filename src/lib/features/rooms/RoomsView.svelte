<script lang="ts">
	// /speak: the live rooms list (SpeakScreen) with search, level and free/paid filters, and "Create room".
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { blockedIds } from '$lib/domain/safety';
	import { buildRoomSecret } from '$lib/domain/room-secret';
	import { LEVELS, newRoomDoc, parseRoom, shortRoomId, visibleRooms, type ChatRoom } from '$lib/domain/rooms';
	import { getBackend } from '$lib/firebase/backend';
	import { i18n } from '$lib/state/i18n.svelte';
	import { session } from '$lib/state/session.svelte';
	import Button from '$lib/ui/Button.svelte';
	import Modal from '$lib/ui/Modal.svelte';
	import type { Component } from 'svelte';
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
	let busy = $state(false);
	let error = $state('');
	let form = $state({ title: '', description: '', language: '', level: 'Any', maxMembers: 5, password: '' });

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

	const shown = $derived(visibleRooms(rooms, { query, level, paid, blocked: blockedIds(session.profile?.doc) }));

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

	function openCreate() {
		if (session.status !== 'signed-in') return void (signIn = true);
		form = { title: '', description: '', language: session.profile?.currentLanguage ?? '', level: 'Any', maxMembers: 5, password: '' };
		error = '';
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

	async function submit(e: SubmitEvent) {
		e.preventDefault();
		if (busy) return;
		if (form.title.trim() === '') {
			error = t('Please enter a topic.');
			return;
		}
		busy = true;
		try {
			const b = await getBackend();
			let id = shortRoomId(5);
			for (let i = 0; i < 5 && (await b.roomExists(id)); i++) id = shortRoomId(5);
			const code = form.password.trim();
			const secret = code ? await buildRoomSecret(code) : undefined;
			await b.createRoom(id, newRoomDoc({ id, hostId: session.user!.uid, hostName: session.profile?.displayName || null, hostAvatarUrl: session.user?.photoUrl ?? null, xp: Number(session.profile?.doc?.xp ?? 0) || 0, ...form, language: form.language || 'English' }), secret);
			create = false;
			await goto(`/speak/room/${id}`);
		} catch {
			error = t('Could not create the room. Please try again.');
		}
		busy = false;
	}
</script>

<section class="rooms" aria-labelledby="rm-h">
	<header class="head">
		<h1 id="rm-h">{t('Speak')}</h1>
		<Button variant="primary" onclick={openCreate} data-testid="rm-create">{t('Create room')}</Button>
	</header>
	<div class="filters">
		<input type="search" bind:value={query} placeholder={t('Search rooms or hosts...')} aria-label={t('Search rooms or hosts...')} data-testid="rm-search" />
		<select bind:value={level} aria-label={t('Language Level')} data-testid="rm-level">{#each LEVELS as l (l)}<option value={l}>{l === 'Any' ? t('Any level') : l}</option>{/each}</select>
		<select bind:value={paid} aria-label={t('Access')} data-testid="rm-paid"><option value="">{t('Free and password rooms')}</option><option value="Free">{t('Free')}</option><option value="Paid">{t('Password')}</option></select>
	</div>
	<p class="suggest" data-testid="rm-suggestions"><span aria-hidden="true">✨</span> {suggestions}</p>
	{#if !loaded}
		<p class="muted" role="status">{t('Loading...')}</p>
	{:else if failed}
		<p role="alert">{t('Could not load rooms. Please try again.')}</p>
	{:else if shown.length === 0}
		<p class="muted" data-testid="rm-empty">{t('No live rooms right now. Create one!')}</p>
	{:else}
		<ul class="list" data-testid="rm-list">
			{#each shown as r, i (r.id)}
				<li>
					<a class="card" href={`/speak/room/${encodeURIComponent(r.id)}`} data-testid="rm-room">
						<b>{r.title}</b>
						<span class="muted">{r.language} · {r.level} · {r.hostName ?? ''}</span>
						<span class:full={Math.max(r.memberCount, r.members.length) >= r.maxMembers}>{Math.max(r.memberCount, r.members.length)} / {r.maxMembers}{#if r.isPaid} · {t('Password')}{/if}</span>
					</a>
				</li>
				{#each inserts as ins (ins.id)}{#if Math.min(ins.at, shown.length) === i + 1}{@const C = ins.C}<li class="section-li"><C /></li>{/if}{/each}
			{/each}
		</ul>
	{/if}
	{#if loaded && (failed || shown.length === 0)}{#each inserts as ins (ins.id)}{@const C = ins.C}<div class="section-li"><C /></div>{/each}{/if}
</section>

{#if create}
	<Modal title={t('Create room')} onclose={closeCreate} testid="rm-dialog">
		<form onsubmit={submit}>
			<label>{t('Topic')}<input bind:value={form.title} maxlength="80" data-testid="rm-title" /></label>
			<label>{t('Description')}<textarea bind:value={form.description} rows="2" maxlength="300"></textarea></label>
			<label>{t('Language')}<input bind:value={form.language} maxlength="40" /></label>
			<label>{t('Language Level')}<select bind:value={form.level}>{#each LEVELS as l (l)}<option value={l}>{l === 'Any' ? t('Any level') : l}</option>{/each}</select></label>
			<label>{t('Maximum people')}<input type="number" min="2" max="20" bind:value={form.maxMembers} /></label>
			<label>{t('Password (optional)')}<input bind:value={form.password} maxlength="40" autocomplete="off" /></label>
			{#if error}<p role="alert" data-testid="rm-error">{error}</p>{/if}
			<div class="row"><Button variant="quiet" onclick={closeCreate}>{t('Cancel')}</Button><Button type="submit" variant="primary" disabled={busy} data-testid="rm-submit">{t('Create room')}</Button></div>
		</form>
	</Modal>
{/if}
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
	.card {
		display: grid;
		gap: var(--space-1);
		padding: var(--space-3);
		color: inherit;
		text-decoration: none;
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
	}
	.full {
		color: var(--c-danger, #b3261e);
	}
</style>
