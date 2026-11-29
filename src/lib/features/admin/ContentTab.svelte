<script lang="ts">
	// CMS tab (content_cms_tab.dart): the `lessons` collection. Newest 50, title prefix search, find by exact id, add, edit, delete and the
	// title index repair. Data access and validation: data/content.ts (writes only to lessons/{id}).
	import { getBackend } from '$lib/firebase/backend';
	import Button from '$lib/ui/Button.svelte';
	import Modal from '$lib/ui/Modal.svelte';
	import { DIFFICULTIES, LANGUAGES, convertSrt, deleteLesson, fixTitleIndex, formFromDoc, getLesson, listLessons, saveLesson, type LessonForm, type LessonRow } from './data/content';

	let search = $state('');
	let rows = $state.raw<LessonRow[] | null>(null);
	let failed = $state(false);
	let note = $state('');
	let editing = $state<{ id: string | null; form: LessonForm } | null>(null);
	let editError = $state('');
	let saving = $state(false);
	let confirmDelete = $state<string | null>(null);
	let fixing = $state(false);

	let seq = 0;
	async function refresh() {
		const mine = ++seq;
		failed = false;
		try {
			const r = await listLessons(await getBackend(), search.trim());
			if (mine === seq) rows = r;
		} catch {
			if (mine === seq) failed = true;
		}
	}
	let timer: ReturnType<typeof setTimeout> | undefined;
	$effect(() => {
		void search;
		clearTimeout(timer);
		timer = setTimeout(() => void refresh(), 250);
		return () => clearTimeout(timer);
	});

	async function findById() {
		const id = search.trim();
		if (!id) return;
		search = '';
		const doc = await getLesson(await getBackend(), id).catch(() => null);
		if (!doc) return void (note = 'No lesson found with that exact ID.');
		open(id, doc);
	}
	function open(id: string | null, doc: Record<string, unknown> | null) {
		editError = '';
		editing = { id, form: formFromDoc(doc) };
	}
	async function edit(id: string) {
		const doc = await getLesson(await getBackend(), id).catch(() => null);
		if (!doc) return void (note = 'Could not load the lesson.');
		open(id, doc);
	}
	async function save(e: SubmitEvent) {
		e.preventDefault();
		if (!editing) return;
		saving = true;
		editError = '';
		try {
			const r = await saveLesson(await getBackend(), editing.form, editing.id);
			if (!r.ok) return void (editError = r.error);
			note = `Saved ${r.id}.`;
			editing = null;
			await refresh();
		} catch (err) {
			editError = (err as { code?: string })?.code === 'permission-denied' ? 'Could not save: an administrator account is required.' : 'Could not save the lesson.';
		} finally {
			saving = false;
		}
	}
	function convert() {
		if (!editing || !editing.form.transcript) return;
		const parsed = convertSrt(editing.form.transcript);
		if (!parsed) return void (editError = 'Could not find timestamps.');
		editing.form.transcript = JSON.stringify(parsed, null, 2);
		editError = '';
		note = `Converted ${parsed.length} lines!`;
	}
	async function remove() {
		const id = confirmDelete;
		confirmDelete = null;
		if (!id) return;
		try {
			await deleteLesson(await getBackend(), id);
			rows = (rows ?? []).filter((r) => r.id !== id);
			note = 'Deleted.';
		} catch {
			note = 'Could not delete the lesson.';
		}
	}
	async function fix() {
		fixing = true;
		note = 'Updating database indexes...';
		try {
			note = `Fixed ${await fixTitleIndex(await getBackend())} lessons!`;
		} catch {
			note = 'Could not update the indexes.';
		} finally {
			fixing = false;
		}
	}
</script>

<section class="cms" aria-label="Lessons">
	<div class="row">
		<input type="search" bind:value={search} placeholder="Search Title (e.g. 'candide')..." aria-label="Search lessons by title" data-testid="cms-search" />
		<Button variant="quiet" onclick={findById} title="Find by Exact ID" data-testid="cms-find-id">Find by ID</Button>
		<Button variant="primary" onclick={() => open(null, null)} data-testid="cms-add">Add Lesson</Button>
		<Button variant="quiet" onclick={fix} disabled={fixing} title="Rewrite title_lower for every lesson" data-testid="cms-fix">Repair search index</Button>
	</div>
	{#if note}<p role="status" data-testid="cms-note">{note}</p>{/if}
	{#if failed}
		<p role="alert" data-testid="cms-error">Could not load the lessons. <Button variant="quiet" onclick={refresh}>Retry</Button></p>
	{:else if rows === null}
		<p role="status">Loading...</p>
	{:else if rows.length === 0}
		<p data-testid="cms-empty">{search.trim() ? `No matches for '${search.trim()}'` : 'No lessons found.'}</p>
	{:else}
		<ul class="list">
			{#each rows as r (r.id)}
				<li class="card" data-testid="cms-row">
					<span class="lang">{r.language}</span>
					<div class="grow"><b>{r.title}</b><br /><small class="muted">{r.difficulty} · <span class="mono">{r.id}</span></small></div>
					<Button variant="quiet" onclick={() => edit(r.id)} aria-label={`Edit ${r.title}`} data-testid="cms-edit">Edit</Button>
					<Button variant="quiet" onclick={() => (confirmDelete = r.id)} aria-label={`Delete ${r.title}`} data-testid="cms-delete">Delete</Button>
				</li>
			{/each}
		</ul>
	{/if}
</section>

{#if editing}
	<form class="editor card" onsubmit={save} novalidate data-testid="cms-editor" aria-label={editing.id ? 'Edit Lesson' : 'Add Lesson'}>
		<div class="row"><h2 class="grow">{editing.id ? 'Edit Lesson' : 'Add Lesson'}</h2><Button variant="quiet" onclick={() => (editing = null)}>Close</Button></div>
		<label>Title<input bind:value={editing.form.title} maxlength="300" data-testid="cms-f-title" /></label>
		<div class="row">
			<label class="grow">YouTube URL<input bind:value={editing.form.videoUrl} inputmode="url" data-testid="cms-f-video" /></label>
			<label>Language<select bind:value={editing.form.language} data-testid="cms-f-lang">{#each LANGUAGES as [code, name] (code)}<option value={code}>{name}</option>{/each}</select></label>
		</div>
		<label>Difficulty<select bind:value={editing.form.difficulty} data-testid="cms-f-diff">{#each DIFFICULTIES as d (d)}<option value={d}>{d}</option>{/each}{#if !(DIFFICULTIES as readonly string[]).includes(editing.form.difficulty)}<option value={editing.form.difficulty}>{editing.form.difficulty}</option>{/if}</select></label>
		<label>Image URL<input bind:value={editing.form.imageUrl} inputmode="url" data-testid="cms-f-image" /></label>
		<label>Full Content<textarea bind:value={editing.form.content} rows="8" data-testid="cms-f-content"></textarea></label>
		<div class="row"><b class="grow">Transcript (JSON)</b><Button variant="quiet" onclick={convert} data-testid="cms-srt">Convert SRT</Button></div>
		<textarea class="mono" bind:value={editing.form.transcript} rows="6" aria-label="Transcript (JSON)" data-testid="cms-f-transcript"></textarea>
		{#if editError}<p role="alert" class="err" data-testid="cms-edit-error">{editError}</p>{/if}
		<Button type="submit" variant="primary" disabled={saving} data-testid="cms-save">Save Lesson</Button>
	</form>
{/if}
{#if confirmDelete}
	<Modal title="Delete Lesson?" onclose={() => (confirmDelete = null)} testid="cms-confirm">
		<p>This cannot be undone.</p>
		<div class="row"><Button variant="quiet" onclick={() => (confirmDelete = null)}>Cancel</Button><Button variant="primary" onclick={remove} data-testid="cms-confirm-delete">Delete</Button></div>
	</Modal>
{/if}

<style>
	.cms,
	.editor {
		display: grid;
		gap: var(--space-2);
	}
	h2,
	p {
		margin: 0;
	}
	.row {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		align-items: center;
	}
	.grow {
		flex: 1 1 12rem;
		min-inline-size: 0;
	}
	.list {
		display: grid;
		gap: var(--space-2);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.card {
		padding: var(--space-3);
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
	}
	li.card {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		align-items: center;
	}
	.lang {
		display: inline-grid;
		place-items: center;
		inline-size: 2.5rem;
		block-size: 2.5rem;
		font-weight: 700;
		text-transform: uppercase;
		border: 1px solid var(--c-border);
		border-radius: 50%;
	}
	.mono {
		font-family: ui-monospace, monospace;
		font-size: 0.8rem;
		overflow-wrap: anywhere;
	}
	.muted {
		color: var(--c-muted);
	}
	.err {
		color: var(--c-danger, #b91c1c);
	}
	label {
		display: grid;
		gap: var(--space-1);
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
	input[type='search'] {
		flex: 1 1 14rem;
	}
</style>
