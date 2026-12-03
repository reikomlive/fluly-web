<script lang="ts">
	// /practice: PracticeScreen. Posts to correct (in my native language) and community posts (in the language I learn, preferring the ones
	// that use my learning words), merged newest first, 10 per page from each source. Write a post, correct somebody's, read corrections, delete mine.
	// Voice notes are not recorded here: uploading them needs a storage endpoint the web does not have (see backend-patches/README.md).
	import { learningWords, mergePosts, newCorrectionDoc, newPracticePostDoc, parseCorrection, parsePracticePost, type PracticeCorrection, type PracticePost } from '$lib/domain/practice';
	import { timeAgo } from '$lib/domain/community';
	import { onDestroy } from 'svelte';
	import { getBackend } from '$lib/firebase/backend';
	import { i18n } from '$lib/state/i18n.svelte';
	import { session } from '$lib/state/session.svelte';
	import Button from '$lib/ui/Button.svelte';
	import Modal from '$lib/ui/Modal.svelte';
	import SignInDialog from '../auth/SignInDialog.svelte';
	import { uploadVoiceNote, VoiceRecorder } from './voice';
	import { loadVocabulary } from '../vocab/vocabulary-service';

	const t = i18n.t;
	let posts = $state.raw<PracticePost[]>([]);
	let loading = $state(true);
	let failed = $state(false);
	let moreHelp = $state(true);
	let moreCommunity = $state(true);
	let busyMore = $state(false);
	let words = $state<string[]>([]);
	let dialogWords = $state<string[]>([]);
	let create = $state(false);
	let text = $state('');
	let picked = $state<string[]>([]);
	let correcting = $state<PracticePost | null>(null);
	let viewing = $state<PracticePost | null>(null);
	let corrections = $state.raw<PracticeCorrection[]>([]);
	let corrected = $state('');
	let feedback = $state('');
	let confirmDelete = $state<PracticePost | null>(null);
	let message = $state('');
	let signIn = $state(false);
	let busy = $state(false);
	let recording = $state(false);
	let note = $state.raw<Uint8Array | null>(null);
	let notePreview = $state('');
	let recorder: VoiceRecorder | null = null;

	async function toggleRecord() {
		if (recording) {
			recording = false;
			const wav = await recorder?.stop().catch(() => null);
			recorder = null;
			if (!wav) return void (message = t('Recording too short, please try again'));
			note = wav;
			notePreview = URL.createObjectURL(new Blob([wav as BlobPart], { type: 'audio/wav' }));
			return;
		}
		recorder = new VoiceRecorder();
		recorder.onAutoStop = () => void toggleRecord();
		if (!(await recorder.start())) {
			recorder = null;
			return void (message = t('Microphone permission required'));
		}
		recording = true;
	}
	function dropNote() {
		recorder?.cancel();
		recorder = null;
		recording = false;
		note = null;
		if (notePreview) URL.revokeObjectURL(notePreview);
		notePreview = '';
	}
	/** Uploads the recorded note (if any). Returns undefined when there is none, null when the upload failed. */
	async function uploadNote(): Promise<string | null | undefined> {
		if (!note) return undefined;
		const r = await uploadVoiceNote(note, me);
		if (!r) message = t('Could not upload the recording. Please try again.');
		return r?.url ?? null;
	}
	let loadedFor = '';
	let cursorHelp: unknown = null;
	let cursorCommunity: unknown = null;

	const me = $derived(session.user?.uid ?? '');
	const native = $derived(session.profile?.nativeLanguage ?? '');
	const language = $derived(session.profile?.currentLanguage ?? '');

	$effect(() => {
		if (session.status !== 'signed-in' || !me || loadedFor === me) return;
		loadedFor = me;
		void (async () => {
			const backend = await getBackend();
			const items = await loadVocabulary(backend, me).catch(() => []);
			words = learningWords(items, language, 3);
			dialogWords = [...new Set(learningWords(items, language, 4))].slice(0, 40);
			try {
				const [help, community, mine] = await Promise.all([
					backend.getPracticePosts({ kind: 'help', language: native }, null),
					backend.getPracticePosts({ kind: 'community', language, words }, null),
					myPosts(backend)
				]);
				cursorHelp = help.next;
				cursorCommunity = community.next;
				moreHelp = help.next !== null;
				moreCommunity = community.next !== null;
				posts = mergePosts(help.items.map((d) => parsePracticePost(d.id, d.data)), community.items.map((d) => parsePracticePost(d.id, d.data)), mine);
			} catch {
				failed = true;
			}
			loading = false;
		})();
	});

	async function loadMore() {
		if (busyMore || (!moreHelp && !moreCommunity)) return;
		busyMore = true;
		try {
			const backend = await getBackend();
			const [help, community] = await Promise.all([
				moreHelp ? backend.getPracticePosts({ kind: 'help', language: native }, cursorHelp) : Promise.resolve({ items: [], next: null }),
				moreCommunity ? backend.getPracticePosts({ kind: 'community', language, words }, cursorCommunity) : Promise.resolve({ items: [], next: null })
			]);
			if (moreHelp) cursorHelp = help.next;
			if (moreCommunity) cursorCommunity = community.next;
			moreHelp = moreHelp && help.next !== null;
			moreCommunity = moreCommunity && community.next !== null;
			posts = mergePosts(posts, help.items.map((d) => parsePracticePost(d.id, d.data)), community.items.map((d) => parsePracticePost(d.id, d.data)));
		} catch {
			// the page stays as it is
		}
		busyMore = false;
	}

	async function publish(e: SubmitEvent) {
		e.preventDefault();
		if (busy) return;
		if (recording) await toggleRecord();
		if (text.trim() === '' && !note) {
			message = t('Please add either text or a voice note.');
			return;
		}
		busy = true;
		try {
			const audioUrl = await uploadNote();
			if (audioUrl === null) {
				busy = false;
				return;
			}
			await (await getBackend()).createPracticePost(newPracticePostDoc({ uid: me, displayName: session.profile?.displayName ?? '', photoUrl: session.user?.photoUrl ?? null, text, language, relatedWords: picked, audioUrl }));
			create = false;
			text = '';
			picked = [];
			dropNote();
			message = t('Post published successfully!');
			loadedFor = '';
			await refresh();
		} catch (err) {
			console.error('Practice post failed', err);
			message = t('Failed to post. Please try again.');
		}
		busy = false;
	}

	// The community list only has posts using one of the learner's words, so a person's own new post can be missing from it: their latest posts
	// in the language they are learning are always added.
	async function myPosts(backend: Awaited<ReturnType<typeof getBackend>>): Promise<PracticePost[]> {
		try {
			const r = await backend.getPracticePosts({ kind: 'mine', uid: me }, null);
			return r.items.map((d) => parsePracticePost(d.id, d.data)).filter((p) => p.language === language);
		} catch {
			return [];
		}
	}

	async function refresh() {
		const backend = await getBackend();
		const [help, community, mine] = await Promise.all([backend.getPracticePosts({ kind: 'help', language: native }, null), backend.getPracticePosts({ kind: 'community', language, words }, null), myPosts(backend)]);
		cursorHelp = help.next;
		cursorCommunity = community.next;
		posts = mergePosts(help.items.map((d) => parsePracticePost(d.id, d.data)), community.items.map((d) => parsePracticePost(d.id, d.data)), mine);
	}

	let stopCorrections = () => {};
	async function openCorrections(p: PracticePost) {
		viewing = p;
		corrections = [];
		stopCorrections();
		stopCorrections = (await getBackend()).watchCorrections(p.id, (d) => (corrections = d.map((x) => parseCorrection(x.id, x.data))));
	}
	// leaving the page with a post's corrections open must close their listener too
	onDestroy(() => stopCorrections());
	function closeCorrections() {
		stopCorrections();
		viewing = null;
	}

	async function submitCorrection(e: SubmitEvent) {
		e.preventDefault();
		if (!correcting || busy) return;
		if (corrected.trim() === '' || feedback.trim() === '') {
			message = t('Please provide both corrected text and feedback');
			return;
		}
		if (recording) await toggleRecord();
		busy = true;
		try {
			const audioUrl = await uploadNote();
			if (audioUrl === null) {
				busy = false;
				return;
			}
			await (await getBackend()).createCorrection(correcting.id, newCorrectionDoc({ postId: correcting.id, uid: me, displayName: session.profile?.displayName ?? '', photoUrl: session.user?.photoUrl ?? null, correctedText: corrected, feedback, audioUrl }));
			dropNote();
			const id = correcting.id;
			posts = posts.map((p) => (p.id === id ? { ...p, correctionCount: p.correctionCount + 1 } : p));
			correcting = null;
			corrected = '';
			feedback = '';
			message = t('Correction submitted!');
		} catch (err) {
			console.error('Practice correction failed', err);
			message = t('Failed to submit the correction. Please try again.');
		}
		busy = false;
	}

	async function remove() {
		const p = confirmDelete;
		if (!p) return;
		confirmDelete = null;
		try {
			await (await getBackend()).deletePracticePost(p.id);
			posts = posts.filter((x) => x.id !== p.id);
			message = t('Post deleted successfully');
		} catch {
			message = t('Failed to delete post. Corrections by other people block it.');
		}
	}
</script>

{#snippet recorderUi()}
	<div class="row" data-testid="pr-recorder">
		<Button onclick={toggleRecord} aria-pressed={recording} data-testid="pr-record">{recording ? t('Stop recording') : note ? t('Record again') : t('Record voice note')}</Button>
		{#if note && notePreview}<audio controls src={notePreview} aria-label={t('Voice note')}></audio><Button variant="quiet" onclick={dropNote} data-testid="pr-drop-note">{t('Remove')}</Button>{/if}
	</div>
{/snippet}

<section class="pr" aria-labelledby="pr-h">
	<header class="head">
		<h1 id="pr-h">{t('Practice')}</h1>
		{#if me}<Button variant="primary" onclick={() => ((message = ''), (create = true))} data-testid="pr-new">{t('Post practice')}</Button>{/if}
	</header>

	{#if session.status === 'guest'}
		<h2>{t('Sign in to practice')}</h2>
		<p class="muted" data-testid="pr-guest">{t('Practice posts, corrections, and your recordings require an account.')}</p>
		<Button variant="primary" onclick={() => (signIn = true)}>{t('Sign In')}</Button>
	{:else if session.status !== 'signed-in' || loading}
		<p class="muted" role="status">{t('Loading...')}</p>
	{:else if failed}
		<p role="alert" data-testid="pr-error">{t('Failed to load practice. Please try again.')}</p>
	{:else if posts.length === 0}
		<p class="muted" data-testid="pr-empty">{t('No practice posts yet.')}</p>
	{:else}
		<ul class="list" data-testid="pr-list">
			{#each posts as p (p.id)}
				<li class="card" data-testid="pr-post">
					<p class="by"><a href={`/profile-details/${encodeURIComponent(p.userId)}`}><b>{p.displayName || t('User')}</b></a> <span class="muted">{timeAgo(p.createdAt)}</span></p>
					{#if p.textContent}<p class="content">{p.textContent}</p>{/if}
					{#if p.audioUrl}<audio controls preload="none" src={p.audioUrl} aria-label={t('Voice note')}></audio>{/if}
					{#if p.relatedWords.length}<p class="chips">{#each p.relatedWords as w (w)}<span class="chip">{w}</span>{/each}</p>{/if}
					<div class="row">
						<Button variant="quiet" onclick={() => openCorrections(p)} data-testid="pr-corrections">{p.correctionCount === 0 ? t('No corrections yet') : t('{count} Corrections', { count: p.correctionCount })}</Button>
						{#if p.userId !== me}<Button variant="primary" onclick={() => ((message = ''), (correcting = p))} data-testid="pr-correct">{t('Correct')}</Button>{/if}
						{#if p.userId === me}<Button variant="quiet" onclick={() => (confirmDelete = p)} data-testid="pr-delete">{t('Delete Post')}</Button>{/if}
					</div>
				</li>
			{/each}
		</ul>
		{#if moreHelp || moreCommunity}<Button onclick={loadMore} disabled={busyMore} data-testid="pr-more">{t('Load more')}</Button>{/if}
	{/if}
	{#if message && !create && !correcting}<p role="status" class="note" data-testid="pr-message">{message}</p>{/if}
</section>

{#if create}
	<Modal title={t('Post practice')} onclose={() => (create = false)} testid="pr-create">
		<form onsubmit={publish}>
			<label>{t('What did you practice?')}<textarea bind:value={text} rows="4" maxlength="2000" data-testid="pr-text"></textarea></label>
			{#if dialogWords.length}
				<fieldset>
					<legend>{t('Words you used')}</legend>
					<div class="chips">
						{#each dialogWords as w (w)}
							<label class="pick"><input type="checkbox" checked={picked.includes(w)} onchange={(e) => (picked = e.currentTarget.checked ? [...picked, w] : picked.filter((x) => x !== w))} data-testid="pr-word" /> {w}</label>
						{/each}
					</div>
				</fieldset>
			{/if}
			{@render recorderUi()}
			{#if message}<p role="alert" class="note" data-testid="pr-form-message">{message}</p>{/if}
			<div class="row end"><Button variant="quiet" onclick={() => (create = false)}>{t('Cancel')}</Button><Button type="submit" variant="primary" disabled={busy} data-testid="pr-publish">{t('Post to Community')}</Button></div>
		</form>
	</Modal>
{/if}
{#if correcting}
	<Modal title={t('Correct Practice')} onclose={() => (correcting = null)} testid="pr-correct-dialog">
		<blockquote class="orig">{correcting.textContent}</blockquote>
		<form onsubmit={submitCorrection}>
			<label>{t('Corrected text')}<textarea bind:value={corrected} rows="3" data-testid="pr-corrected"></textarea></label>
			<label>{t('Feedback')}<textarea bind:value={feedback} rows="3" data-testid="pr-feedback"></textarea></label>
			{@render recorderUi()}
			{#if message}<p role="alert" class="note" data-testid="pr-form-message">{message}</p>{/if}
			<div class="row end"><Button variant="quiet" onclick={() => (correcting = null)}>{t('Cancel')}</Button><Button type="submit" variant="primary" disabled={busy} data-testid="pr-submit-correction">{t('Submit Correction')}</Button></div>
		</form>
	</Modal>
{/if}
{#if viewing}
	<Modal title={t('Corrections')} onclose={closeCorrections} testid="pr-corrections-dialog">
		{#if corrections.length === 0}<p class="muted" data-testid="pr-no-corrections">{t('No corrections yet')}</p>{/if}
		<ul class="list">
			{#each corrections as c (c.id)}
				<li class="card" data-testid="pr-correction">
					<p class="by"><b>{c.displayName}</b> <span class="muted">{timeAgo(c.createdAt)}</span></p>
					<p class="content"><b>{t('Corrected text')}:</b> {c.correctedText}</p>
					<p class="content">{c.feedback}</p>
					{#if c.audioFeedbackUrl}<audio controls preload="none" src={c.audioFeedbackUrl} aria-label={t('Voice note')}></audio>{/if}
				</li>
			{/each}
		</ul>
		<div class="row end"><Button variant="primary" onclick={closeCorrections}>{t('Close')}</Button></div>
	</Modal>
{/if}
{#if confirmDelete}
	<Modal title={t('Delete Post?')} onclose={() => (confirmDelete = null)} testid="pr-delete-dialog">
		<p>{t('Are you sure you want to delete this post? This action cannot be undone.')}</p>
		<div class="row end"><Button variant="quiet" onclick={() => (confirmDelete = null)}>{t('Cancel')}</Button><Button variant="primary" onclick={remove} data-testid="pr-delete-confirm">{t('Delete')}</Button></div>
	</Modal>
{/if}
{#if signIn}<SignInDialog onclose={() => (signIn = false)} />{/if}

<style>
	.pr {
		display: grid;
		gap: var(--space-3);
		max-inline-size: 44rem;
		margin-inline: auto;
		padding: var(--space-4);
	}
	h1,
	h2,
	p {
		margin: 0;
	}
	.head,
	.row {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		align-items: center;
	}
	.head {
		justify-content: space-between;
	}
	.row.end {
		justify-content: flex-end;
		margin-block-start: var(--space-3);
	}
	.muted {
		color: var(--c-muted);
	}
	.small {
		font-size: 0.8125rem;
	}
	.list {
		display: grid;
		gap: var(--space-3);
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
	.content {
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}
	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
	}
	.chip {
		padding: 0 var(--space-3);
		border: 1px solid var(--c-border);
		border-radius: 999px;
	}
	.pick {
		display: inline-flex;
		align-items: center;
		gap: var(--space-1);
		min-block-size: 2.25rem;
	}
	textarea {
		inline-size: 100%;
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
	}
	fieldset {
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
	}
	.orig {
		margin: 0 0 var(--space-3);
		padding: var(--space-2) var(--space-3);
		background: var(--c-border);
		border-radius: var(--radius);
	}
	.note {
		padding: var(--space-2) var(--space-3);
		background: var(--c-surface);
		border-radius: var(--radius);
	}
</style>
