<script lang="ts">
	// Import/Publish tab (import_publish.dart). Flutter lists the admin's own device-local imports; the web cannot see those, so the admin opens or
	// pastes them as JSON (LessonModel.toMap shape). Every lesson is validated before it can be published; publishing writes only
	// lessons/yt_<video id> or lessons/<auto id> (data/import.ts, domain/admin-writes.ts).
	import { getBackend } from '$lib/firebase/backend';
	import Button from '$lib/ui/Button.svelte';
	import Modal from '$lib/ui/Modal.svelte';
	import { IMPORT_MAX_BYTES, existingLesson, parseImport, publishLesson, type ImportCandidate } from './data/import';

	let text = $state('');
	let parseError = $state('');
	let lessons = $state.raw<ImportCandidate[]>([]);
	let status = $state<Record<number, { busy?: boolean; done?: string; error?: string }>>({});
	let overwrite = $state.raw<ImportCandidate | null>(null);

	function read() {
		parseError = '';
		status = {};
		const r = parseImport(text);
		if (!r.ok) {
			lessons = [];
			return void (parseError = r.error);
		}
		lessons = r.lessons;
	}
	async function openFile(e: Event) {
		const file = (e.currentTarget as HTMLInputElement).files?.[0];
		(e.currentTarget as HTMLInputElement).value = '';
		if (!file) return;
		if (file.size > IMPORT_MAX_BYTES) return void (parseError = 'The file is too large.');
		text = await file.text();
		read();
	}
	const set = (c: ImportCandidate, s: { busy?: boolean; done?: string; error?: string }) => (status = { ...status, [c.n]: s });

	async function publish(c: ImportCandidate, confirmed = false) {
		const b = await getBackend();
		set(c, { busy: true });
		try {
			if (!confirmed && (await existingLesson(b, c))) {
				set(c, {});
				overwrite = c;
				return;
			}
			const id = await publishLesson(b, c);
			set(c, { done: `"${c.title}" published to app (${id})` });
		} catch (e) {
			set(c, { error: (e as { code?: string })?.code === 'permission-denied' ? 'Refused: an administrator account is required.' : 'Could not publish this lesson.' });
		}
	}
	function confirmOverwrite() {
		const c = overwrite;
		overwrite = null;
		if (c) void publish(c, true);
	}
</script>

<section class="imp" aria-labelledby="imp-h">
	<h2 id="imp-h">Import/Publish</h2>
	<p class="muted">Imported lessons live on the device that imported them. Open or paste their JSON (one lesson, a list, or the <code>browser_local_lessons_v1</code> value of Flutter Web) to publish them to the app. Lessons whose video or subtitle is a file on that device have to be published from the app.</p>
	<label class="file">Open a JSON file<input type="file" accept="application/json,.json" onchange={openFile} data-testid="imp-file" /></label>
	<label>Lesson JSON<textarea class="mono" rows="6" bind:value={text} data-testid="imp-text"></textarea></label>
	<div class="row"><Button variant="primary" onclick={read} disabled={!text.trim()} data-testid="imp-read">Check lessons</Button></div>
	{#if parseError}<p role="alert" class="err" data-testid="imp-error">{parseError}</p>{/if}
	{#if lessons.length}
		<ul class="list">
			{#each lessons as c (c.n)}
				{@const s = status[c.n] ?? {}}
				<li class="card" data-testid="imp-row">
					<p><b>{c.title}</b> · {c.language || '?'} · {c.type} · {c.sentenceCount} sentences{c.isYouTube ? ' · YouTube' : ''}</p>
					{#if c.id}<p class="muted mono">lessons/{c.id}</p>{/if}
					{#if c.error}
						<p class="err" data-testid="imp-invalid">{c.error}</p>
					{:else if s.done}
						<p role="status" data-testid="imp-done">{s.done}</p>
					{:else}
						{#if c.alreadyPublished}<p class="muted">Marked as published on the importing device.</p>{/if}
						<Button variant="primary" onclick={() => publish(c)} disabled={s.busy} data-testid="imp-publish">{s.busy ? 'Publishing...' : c.alreadyPublished ? 'Publish again' : 'Publish'}</Button>
						{#if s.error}<p role="alert" class="err" data-testid="imp-publish-error">{s.error}</p>{/if}
					{/if}
				</li>
			{/each}
		</ul>
	{/if}
</section>
{#if overwrite}
	<Modal title="Replace the published lesson?" onclose={() => (overwrite = null)} testid="imp-confirm">
		<p>lessons/{overwrite.id} already exists. Publishing replaces it.</p>
		<div class="row"><Button variant="quiet" onclick={() => (overwrite = null)}>Cancel</Button><Button variant="primary" onclick={confirmOverwrite} data-testid="imp-confirm-yes">Replace</Button></div>
	</Modal>
{/if}

<style>
	.imp {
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
	.list {
		display: grid;
		gap: var(--space-2);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.card {
		display: grid;
		gap: var(--space-2);
		padding: var(--space-3);
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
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
	textarea {
		padding: var(--space-2) var(--space-3);
		color: inherit;
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
	}
</style>
