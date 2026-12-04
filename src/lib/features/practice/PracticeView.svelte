<script lang="ts">
	// /practice: PracticeScreen. Posts to correct (in my native language) and community posts (in the language I learn, preferring the ones
	// that use my learning words), merged newest first, 10 per page from each source. Write a post, correct somebody's, read corrections, delete mine.
	// Voice notes are not recorded here: uploading them needs a storage endpoint the web does not have (see backend-patches/README.md).
	import { learningWords, mergePosts, newCorrectionDoc, newPracticePostDoc, parseCorrection, parsePracticePost, practiceShareLink, practiceShareText, type PracticeCorrection, type PracticePost } from '$lib/domain/practice';
	import { timeAgo } from '$lib/domain/community';
	import { onDestroy } from 'svelte';
	import { getBackend } from '$lib/firebase/backend';
	import { i18n } from '$lib/state/i18n.svelte';
	import { session } from '$lib/state/session.svelte';
	import Button from '$lib/ui/Button.svelte';
	import Modal from '$lib/ui/Modal.svelte';
	import Avatar from '$lib/ui/Avatar.svelte';
	import Icon from '$lib/ui/Icon.svelte';
	import SkeletonPosts from '$lib/ui/SkeletonPosts.svelte';
	import SignInDialog from '../auth/SignInDialog.svelte';
	import LessonShareBody from '../inbox/LessonShareBody.svelte';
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
	let sharing = $state.raw<PracticePost | null>(null);
	let message = $state('');
	let signIn = $state(false);
	let busy = $state(false);
	let recording = $state(false);
	let note = $state.raw<Uint8Array | null>(null);
	let notePreview = $state('');
	let elapsed = $state(0);
	// the recording's running time
	$effect(() => {
		if (!recording) return;
		elapsed = 0;
		const id = setInterval(() => elapsed++, 1000);
		return () => clearInterval(id);
	});
	const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
	const MAX_TEXT = 2000;
	let display: Intl.DisplayNames | null = null;
	function languageName(code: string): string {
		try {
			display ??= new Intl.DisplayNames([document.documentElement.lang || 'en'], { type: 'language' });
			return display.of(code) ?? code;
		} catch {
			return code;
		}
	}
	let retrying = $state(false);
	async function retry() {
		retrying = true;
		try {
			await refresh();
			failed = false;
		} catch {
			failed = true;
		}
		retrying = false;
	}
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
	<div class="rec" class:live={recording} class:has={!!note} data-testid="pr-recorder">
		<button type="button" class="mic" onclick={toggleRecord} aria-pressed={recording} data-testid="pr-record">
			<span class="mic-dot"><Icon name={recording ? 'stop' : 'mic'} size={20} filled={recording} /></span>
			<span class="mic-label">{recording ? t('Stop recording') : note ? t('Record again') : t('Record voice note')}</span>
			{#if recording}<span class="clock" aria-hidden="true"><span class="pulse"></span>{clock(elapsed)}</span>{/if}
		</button>
		{#if note && notePreview && !recording}
			<div class="preview">
				<audio controls src={notePreview} aria-label={t('Voice note')}></audio>
				<button type="button" class="icon-btn" onclick={dropNote} aria-label={t('Remove')} title={t('Remove')} data-testid="pr-drop-note"><Icon name="trash" size={18} /></button>
			</div>
		{/if}
	</div>
{/snippet}

{#snippet byline(name: string, photo: string | null, uid: string | null, when: Date, lang?: string)}
	<div class="byline">
		{#if uid}
			<a class="who" href={`/profile-details/${encodeURIComponent(uid)}`}><Avatar {name} src={photo} size={40} /><span class="name">{name || t('User')}</span></a>
		{:else}
			<span class="who"><Avatar {name} src={photo} size={34} /><span class="name">{name || t('User')}</span></span>
		{/if}
		<span class="meta">
			{#if lang}<span class="lang" title={languageName(lang)}>{lang.toUpperCase()}</span>{/if}
			<time datetime={when.toISOString()}>{timeAgo(when)}</time>
		</span>
	</div>
{/snippet}

<section class="pr" aria-labelledby="pr-h">
	<header class="head">
		<div>
			<h1 id="pr-h">{t('Practice')}</h1>
			{#if language}<p class="sub">{t('Practice speaking')} · {languageName(language)}</p>{/if}
		</div>
		{#if me}<Button variant="primary" onclick={() => ((message = ''), (create = true))} data-testid="pr-new"><Icon name="plus" size={18} />{t('Post practice')}</Button>{/if}
	</header>

	{#if session.status === 'guest'}
		<div class="empty">
			<span class="empty-icon"><Icon name="mic" size={30} /></span>
			<h2>{t('Sign in to practice')}</h2>
			<p class="muted" data-testid="pr-guest">{t('Practice posts, corrections, and your recordings require an account.')}</p>
			<Button variant="primary" onclick={() => (signIn = true)}>{t('Sign In')}</Button>
		</div>
	{:else if session.status !== 'signed-in' || loading}
		<SkeletonPosts count={4} testid="pr-loading" />
	{:else if failed}
		<div class="empty">
			<span class="empty-icon warn"><Icon name="refresh" size={28} /></span>
			<p role="alert" data-testid="pr-error">{t('Failed to load practice. Please try again.')}</p>
			<Button onclick={retry} disabled={retrying}>{t('Retry')}</Button>
		</div>
	{:else}
		<button type="button" class="composer" onclick={() => ((message = ''), (create = true))} tabindex="-1" aria-hidden="true">
			<Avatar name={session.profile?.displayName ?? ''} src={session.user?.photoUrl ?? null} size={40} />
			<span class="composer-prompt">{t('What did you practice?')}</span>
			<span class="composer-mic"><Icon name="mic" size={20} /></span>
		</button>
		{#if posts.length === 0}
			<div class="empty">
				<span class="empty-icon"><Icon name="chat" size={28} /></span>
				<p class="muted" data-testid="pr-empty">{t('No practice posts yet.')}</p>
			</div>
		{:else}
			<ul class="list" data-testid="pr-list">
				{#each posts as p (p.id)}
					<li class="card" class:own={p.userId === me} data-testid="pr-post">
						{@render byline(p.displayName, p.userPhotoUrl, p.userId, p.createdAt, p.language)}
						{#if p.textContent}<p class="content">{p.textContent}</p>{/if}
						{#if p.audioUrl}<div class="voice"><span class="voice-icon"><Icon name="mic" size={16} /></span><audio controls preload="none" src={p.audioUrl} aria-label={t('Voice note')}></audio></div>{/if}
						{#if p.relatedWords.length}<p class="chips">{#each p.relatedWords as w (w)}<span class="chip">{w}</span>{/each}</p>{/if}
						<div class="actions">
							<button type="button" class="ghost" onclick={() => openCorrections(p)} data-testid="pr-corrections"><Icon name="comment" size={18} />{p.correctionCount === 0 ? t('No corrections yet') : t('{count} Corrections', { count: p.correctionCount })}</button>
							<span class="spacer"></span>
							<button type="button" class="icon-btn" onclick={() => (sharing = p)} aria-label={t('Share')} title={t('Share')} data-testid="pr-share"><Icon name="share" size={18} /></button>
							{#if p.userId !== me}<Button variant="primary" class="sm" onclick={() => ((message = ''), (correcting = p))} data-testid="pr-correct"><Icon name="pen" size={16} />{t('Correct')}</Button>{/if}
							{#if p.userId === me}<button type="button" class="icon-btn danger" onclick={() => (confirmDelete = p)} aria-label={t('Delete Post')} title={t('Delete Post')} data-testid="pr-delete"><Icon name="trash" size={18} /></button>{/if}
						</div>
					</li>
				{/each}
			</ul>
			{#if moreHelp || moreCommunity}<div class="more"><Button onclick={loadMore} disabled={busyMore} data-testid="pr-more">{t('Load more')}</Button></div>{/if}
		{/if}
	{/if}
	{#if message && !create && !correcting}<p role="status" class="note" data-testid="pr-message"><Icon name="check" size={18} />{message}</p>{/if}
</section>

{#if create}
	<Modal title={t('Post practice')} onclose={() => (create = false)} testid="pr-create" sheet dismissible wide>
		<form class="sheet-form" onsubmit={publish}>
			<div class="field">
				<label for="pr-text">{t('What did you practice?')}</label>
				<textarea id="pr-text" bind:value={text} rows="5" maxlength={MAX_TEXT} data-testid="pr-text"></textarea>
				<span class="count" aria-hidden="true">{text.length}/{MAX_TEXT}</span>
			</div>
			{#if dialogWords.length}
				<fieldset class="words">
					<legend>{t('Words you used')}</legend>
					<div class="chips">
						{#each dialogWords as w (w)}
							<label class="pick" class:on={picked.includes(w)}><input type="checkbox" checked={picked.includes(w)} onchange={(e) => (picked = e.currentTarget.checked ? [...picked, w] : picked.filter((x) => x !== w))} data-testid="pr-word" />{#if picked.includes(w)}<Icon name="check" size={14} />{/if}{w}</label>
						{/each}
					</div>
				</fieldset>
			{/if}
			{@render recorderUi()}
			{#if message}<p role="alert" class="note bad" data-testid="pr-form-message">{message}</p>{/if}
			<div class="row end"><Button variant="quiet" onclick={() => (create = false)}>{t('Cancel')}</Button><Button type="submit" variant="primary" disabled={busy} data-testid="pr-publish">{#if busy}<span class="spin" aria-hidden="true"></span>{:else}<Icon name="send" size={16} />{/if}{t('Post to Community')}</Button></div>
		</form>
	</Modal>
{/if}
{#if correcting}
	<Modal title={t('Correct Practice')} onclose={() => (correcting = null)} testid="pr-correct-dialog" sheet dismissible wide>
		<div class="orig">
			{@render byline(correcting.displayName, correcting.userPhotoUrl, null, correcting.createdAt)}
			{#if correcting.textContent}<blockquote>{correcting.textContent}</blockquote>{/if}
			{#if correcting.audioUrl}<div class="voice"><span class="voice-icon"><Icon name="mic" size={16} /></span><audio controls preload="none" src={correcting.audioUrl} aria-label={t('Voice note')}></audio></div>{/if}
		</div>
		<form class="sheet-form" onsubmit={submitCorrection}>
			<div class="field"><label for="pr-corrected">{t('Corrected text')}</label><textarea id="pr-corrected" bind:value={corrected} rows="3" data-testid="pr-corrected"></textarea></div>
			<div class="field"><label for="pr-feedback">{t('Feedback')}</label><textarea id="pr-feedback" bind:value={feedback} rows="3" data-testid="pr-feedback"></textarea></div>
			{@render recorderUi()}
			{#if message}<p role="alert" class="note bad" data-testid="pr-form-message">{message}</p>{/if}
			<div class="row end"><Button variant="quiet" onclick={() => (correcting = null)}>{t('Cancel')}</Button><Button type="submit" variant="primary" disabled={busy} data-testid="pr-submit-correction">{#if busy}<span class="spin" aria-hidden="true"></span>{:else}<Icon name="check" size={16} />{/if}{t('Submit Correction')}</Button></div>
		</form>
	</Modal>
{/if}
{#if viewing}
	<Modal title={t('Corrections')} onclose={closeCorrections} testid="pr-corrections-dialog" sheet wide>
		{#if viewing.textContent}<blockquote class="quote">{viewing.textContent}</blockquote>{/if}
		{#if corrections.length === 0}
			<div class="empty small-empty"><span class="empty-icon"><Icon name="pen" size={22} /></span><p class="muted" data-testid="pr-no-corrections">{t('No corrections yet')}</p></div>
		{/if}
		<ul class="list thread">
			{#each corrections as c (c.id)}
				<li class="card flat" data-testid="pr-correction">
					{@render byline(c.displayName, c.userPhotoUrl, null, c.createdAt)}
					<p class="fixed"><span class="tag"><Icon name="check" size={14} />{t('Corrected text')}</span>{c.correctedText}</p>
					<p class="content">{c.feedback}</p>
					{#if c.audioFeedbackUrl}<div class="voice"><span class="voice-icon"><Icon name="mic" size={16} /></span><audio controls preload="none" src={c.audioFeedbackUrl} aria-label={t('Voice note')}></audio></div>{/if}
				</li>
			{/each}
		</ul>
		<div class="row end"><Button variant="primary" onclick={closeCorrections}>{t('Close')}</Button></div>
	</Modal>
{/if}
{#if sharing}
	<Modal title={t('Share')} onclose={() => (sharing = null)} testid="pr-share-dialog" sheet dismissible>
		<LessonShareBody title={`Practice Post by ${sharing.displayName}`} text={practiceShareText(sharing)} link={practiceShareLink(sharing.id)} onclose={() => (sharing = null)} onsystemshare={() => (sharing = null)} />
	</Modal>
{/if}
{#if confirmDelete}
	<Modal title={t('Delete Post?')} onclose={() => (confirmDelete = null)} testid="pr-delete-dialog">
		<p class="muted">{t('Are you sure you want to delete this post? This action cannot be undone.')}</p>
		<div class="row end"><Button variant="quiet" onclick={() => (confirmDelete = null)}>{t('Cancel')}</Button><Button variant="primary" class="danger-btn" onclick={remove} data-testid="pr-delete-confirm"><Icon name="trash" size={16} />{t('Delete')}</Button></div>
	</Modal>
{/if}
{#if signIn}<SignInDialog onclose={() => (signIn = false)} />{/if}

<style>
	.pr {
		display: grid;
		gap: var(--space-4);
		max-inline-size: 42rem;
		margin-inline: auto;
		padding: var(--space-5, 1.5rem) var(--space-4) var(--space-8, 4rem);
	}
	h1,
	h2,
	p {
		margin: 0;
	}
	h1 {
		font-size: clamp(1.6rem, 4vw, 2rem);
		letter-spacing: -0.01em;
	}
	.sub {
		margin-block-start: 0.15rem;
		color: var(--c-muted);
		font-size: 0.95rem;
	}
	.head {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-3);
		align-items: center;
		justify-content: space-between;
	}
	.row {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		align-items: center;
	}
	.row.end {
		justify-content: flex-end;
		margin-block-start: var(--space-2);
	}
	.muted {
		color: var(--c-muted);
	}

	/* the "what did you practice?" prompt above the feed */
	.composer {
		display: flex;
		gap: var(--space-3);
		align-items: center;
		inline-size: 100%;
		padding: var(--space-3) var(--space-4);
		font: inherit;
		text-align: start;
		color: var(--c-muted);
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius-lg);
		box-shadow: var(--c-shadow);
		cursor: pointer;
		transition: border-color var(--duration-fast) var(--ease-out), box-shadow var(--duration-base) var(--ease-out);
	}
	.composer:hover {
		border-color: var(--c-accent);
		box-shadow: var(--c-shadow-hover);
	}
	.composer-prompt {
		flex: 1;
		padding: 0.6rem 1rem;
		background: var(--c-surface-subtle);
		border-radius: 999px;
	}
	.composer-mic {
		display: grid;
		place-items: center;
		inline-size: 2.5rem;
		block-size: 2.5rem;
		color: var(--c-accent);
		background: var(--c-accent-soft);
		border-radius: 50%;
	}

	/* post cards */
	.list {
		display: grid;
		gap: var(--space-3);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.card {
		display: grid;
		gap: var(--space-3);
		padding: var(--space-4);
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius-lg);
		box-shadow: var(--c-shadow);
		animation: card-in 260ms var(--ease-out) both;
		transition: border-color var(--duration-fast) var(--ease-out), box-shadow var(--duration-base) var(--ease-out);
	}
	.card:hover {
		border-color: var(--c-border-strong);
		box-shadow: var(--c-shadow-hover);
	}
	.card.own {
		border-inline-start: 3px solid var(--c-accent);
	}
	.card.flat {
		box-shadow: none;
		animation: none;
	}
	.byline {
		display: flex;
		gap: var(--space-3);
		align-items: center;
		justify-content: space-between;
	}
	.who {
		display: flex;
		gap: var(--space-3);
		align-items: center;
		min-inline-size: 0;
		color: inherit;
		text-decoration: none;
	}
	a.who:hover .name {
		color: var(--c-accent);
	}
	.name {
		overflow: hidden;
		font-weight: 700;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.meta {
		display: flex;
		flex: none;
		gap: var(--space-2);
		align-items: center;
		color: var(--c-muted);
		font-size: 0.85rem;
	}
	.lang {
		padding: 0.1rem 0.5rem;
		font-size: 0.7rem;
		font-weight: 800;
		letter-spacing: 0.06em;
		color: color-mix(in srgb, var(--c-accent) 65%, var(--c-text));
		background: var(--c-accent-soft);
		border-radius: 999px;
	}
	:global([data-theme='dark']) .lang {
		color: color-mix(in srgb, var(--c-accent-light) 30%, var(--c-text));
	}
	.content {
		font-size: 1.05rem;
		line-height: 1.6;
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}
	.voice {
		display: flex;
		gap: var(--space-2);
		align-items: center;
		padding: 0.35rem 0.5rem 0.35rem 0.75rem;
		background: var(--c-surface-subtle);
		border-radius: 999px;
	}
	.voice-icon {
		display: grid;
		flex: none;
		place-items: center;
		inline-size: 2rem;
		block-size: 2rem;
		color: var(--c-accent-text);
		background: var(--c-accent-grad, var(--c-accent));
		border-radius: 50%;
	}
	audio {
		flex: 1;
		min-inline-size: 0;
		block-size: 2.5rem;
	}
	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
	}
	.chip {
		padding: 0.2rem 0.7rem;
		font-size: 0.85rem;
		font-weight: 600;
		color: color-mix(in srgb, var(--c-accent) 65%, var(--c-text));
		background: var(--c-accent-soft);
		border-radius: 999px;
	}
	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		align-items: center;
		padding-block-start: var(--space-3);
		border-block-start: 1px solid var(--c-border);
	}
	.spacer {
		flex: 1;
	}
	.ghost {
		display: inline-flex;
		gap: var(--space-2);
		align-items: center;
		min-block-size: 2.5rem;
		padding: 0 var(--space-3);
		font: inherit;
		font-weight: 600;
		color: var(--c-muted);
		background: transparent;
		border: 0;
		border-radius: 999px;
		cursor: pointer;
		transition: background var(--duration-fast) var(--ease-out), color var(--duration-fast) var(--ease-out);
	}
	.ghost:hover {
		color: var(--c-accent);
		background: var(--c-accent-soft);
	}
	.icon-btn {
		display: grid;
		flex: none;
		place-items: center;
		inline-size: 2.5rem;
		block-size: 2.5rem;
		padding: 0;
		color: var(--c-muted);
		background: transparent;
		border: 0;
		border-radius: 50%;
		cursor: pointer;
		transition: background var(--duration-fast) var(--ease-out), color var(--duration-fast) var(--ease-out);
	}
	.icon-btn:hover {
		color: var(--c-text);
		background: var(--c-surface-subtle);
	}
	.icon-btn.danger:hover {
		color: var(--c-error);
		background: color-mix(in srgb, var(--c-error) 12%, transparent);
	}
	:global(.btn.sm) {
		min-block-size: 2.5rem;
		padding-inline: var(--space-3);
		border-radius: 999px;
	}
	:global(.btn.danger-btn) {
		background: var(--c-error);
		box-shadow: none;
	}
	:global(.btn.danger-btn:hover:not([disabled])) {
		background: var(--c-error);
	}
	.more {
		display: flex;
		justify-content: center;
	}

	/* empty, error and guest states */
	.empty {
		display: grid;
		gap: var(--space-3);
		justify-items: center;
		padding: var(--space-6) var(--space-4);
		text-align: center;
		background: var(--c-surface);
		border: 1px dashed var(--c-border-strong);
		border-radius: var(--radius-lg);
	}
	.small-empty {
		padding: var(--space-4);
	}
	.empty-icon {
		display: grid;
		place-items: center;
		inline-size: 3.5rem;
		block-size: 3.5rem;
		color: var(--c-accent);
		background: var(--c-accent-soft);
		border-radius: 50%;
	}
	.empty-icon.warn {
		color: var(--c-error);
		background: color-mix(in srgb, var(--c-error) 12%, transparent);
	}

	/* status message */
	.note {
		display: flex;
		gap: var(--space-2);
		align-items: center;
		padding: var(--space-3) var(--space-4);
		font-weight: 600;
		color: var(--c-text);
		background: var(--c-accent-soft);
		border-radius: var(--radius);
		animation: card-in 220ms var(--ease-out) both;
	}
	.note.bad {
		color: var(--c-error);
		background: color-mix(in srgb, var(--c-error) 10%, transparent);
	}

	/* post and correction sheets */
	.sheet-form {
		display: grid;
		gap: var(--space-4);
	}
	.field {
		position: relative;
		display: grid;
		gap: var(--space-2);
	}
	.field label,
	legend {
		font-size: 0.9rem;
		font-weight: 700;
	}
	textarea {
		inline-size: 100%;
		padding: var(--space-3);
		font: inherit;
		line-height: 1.5;
		color: inherit;
		background: var(--c-surface);
		border: 1px solid var(--c-border-strong);
		border-radius: var(--radius);
		resize: vertical;
		transition: border-color var(--duration-fast) var(--ease-out), box-shadow var(--duration-fast) var(--ease-out);
	}
	textarea:focus {
		border-color: var(--c-accent);
		outline: none;
		box-shadow: 0 0 0 3px var(--c-accent-soft);
	}
	.count {
		justify-self: end;
		color: var(--c-muted);
		font-size: 0.75rem;
	}
	.words {
		display: grid;
		gap: var(--space-2);
		margin: 0;
		padding: 0;
		border: 0;
	}
	.words .chips {
		max-block-size: 9rem;
		overflow-y: auto;
	}
	.pick {
		position: relative;
		display: inline-flex;
		gap: 0.3rem;
		align-items: center;
		min-block-size: 2.25rem;
		padding: 0 0.85rem;
		font-size: 0.9rem;
		font-weight: 600;
		background: var(--c-surface-subtle);
		border: 1px solid var(--c-border);
		border-radius: 999px;
		cursor: pointer;
		transition: background var(--duration-fast) var(--ease-out), color var(--duration-fast) var(--ease-out), border-color var(--duration-fast) var(--ease-out);
	}
	.pick:hover {
		border-color: var(--c-accent);
	}
	.pick.on {
		color: var(--c-accent-text);
		background: var(--c-accent);
		border-color: var(--c-accent);
	}
	.pick input {
		position: absolute;
		inset: 0;
		margin: 0;
		opacity: 0;
		cursor: pointer;
	}
	.pick:has(input:focus-visible) {
		outline: 2px solid var(--c-focus);
		outline-offset: 2px;
	}

	/* the voice recorder */
	.rec {
		display: grid;
		gap: var(--space-3);
		padding: var(--space-3);
		background: var(--c-surface-subtle);
		border: 1px dashed var(--c-border-strong);
		border-radius: var(--radius-lg);
	}
	.mic {
		display: flex;
		gap: var(--space-3);
		align-items: center;
		inline-size: 100%;
		padding: 0.3rem;
		font: inherit;
		font-weight: 700;
		text-align: start;
		color: var(--c-text);
		background: transparent;
		border: 0;
		border-radius: 999px;
		cursor: pointer;
	}
	.mic:focus-visible {
		outline: 2px solid var(--c-focus);
		outline-offset: 2px;
	}
	.mic-dot {
		display: grid;
		flex: none;
		place-items: center;
		inline-size: 2.75rem;
		block-size: 2.75rem;
		color: var(--c-accent-text);
		background: var(--c-accent-grad, var(--c-accent));
		border-radius: 50%;
		box-shadow: var(--c-glow);
		transition: transform var(--duration-fast) var(--ease-out);
	}
	.mic:hover .mic-dot {
		transform: scale(1.06);
	}
	.mic-label {
		flex: 1;
	}
	.rec.live .mic-dot {
		color: #fff;
		background: var(--c-error);
		box-shadow: 0 0 0 0 color-mix(in srgb, var(--c-error) 50%, transparent);
		animation: ring 1.4s ease-out infinite;
	}
	.clock {
		display: inline-flex;
		gap: 0.4rem;
		align-items: center;
		padding-inline-end: var(--space-2);
		font-variant-numeric: tabular-nums;
		color: var(--c-error);
	}
	.pulse {
		inline-size: 0.5rem;
		block-size: 0.5rem;
		background: var(--c-error);
		border-radius: 50%;
		animation: blink 1s steps(2, start) infinite;
	}
	.preview {
		display: flex;
		gap: var(--space-2);
		align-items: center;
	}

	/* the original post shown in the correction sheet, and the post above its corrections */
	.orig {
		display: grid;
		gap: var(--space-2);
		margin-block-end: var(--space-4);
		padding: var(--space-3);
		background: var(--c-surface-subtle);
		border-radius: var(--radius-lg);
	}
	.orig blockquote,
	.quote {
		margin: 0;
		font-size: 1.05rem;
		line-height: 1.55;
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}
	.quote {
		margin-block-end: var(--space-4);
		padding: var(--space-3) var(--space-4);
		background: var(--c-surface-subtle);
		border-inline-start: 3px solid var(--c-accent);
		border-radius: var(--radius);
	}
	.thread {
		margin-block-end: var(--space-2);
	}
	.fixed {
		display: grid;
		gap: 0.3rem;
		padding: var(--space-3);
		font-size: 1.05rem;
		line-height: 1.5;
		background: color-mix(in srgb, var(--c-known, #22c55e) 10%, transparent);
		border-radius: var(--radius);
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}
	.tag {
		display: inline-flex;
		gap: 0.3rem;
		align-items: center;
		font-size: 0.75rem;
		font-weight: 800;
		letter-spacing: 0.04em;
		text-transform: uppercase;
		color: var(--c-known, #16a34a);
	}
	.spin {
		inline-size: 1rem;
		block-size: 1rem;
		border: 2px solid currentColor;
		border-inline-end-color: transparent;
		border-radius: 50%;
		animation: spin 700ms linear infinite;
	}

	@keyframes card-in {
		from {
			opacity: 0;
			transform: translateY(6px);
		}
	}
	@keyframes ring {
		70% {
			box-shadow: 0 0 0 12px color-mix(in srgb, var(--c-error) 0%, transparent);
		}
		100% {
			box-shadow: 0 0 0 0 color-mix(in srgb, var(--c-error) 0%, transparent);
		}
	}
	@keyframes blink {
		to {
			visibility: hidden;
		}
	}
	@keyframes spin {
		to {
			transform: rotate(360deg);
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.card,
		.note,
		.rec.live .mic-dot,
		.pulse,
		.spin {
			animation: none;
		}
	}
	@media (max-width: 30rem) {
		.pr {
			padding-inline: var(--space-3);
		}
		.card {
			padding: var(--space-3);
		}
	}
</style>
