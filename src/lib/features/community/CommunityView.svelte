<script lang="ts">
	// /community/feed (the in-app Community screen; /community itself is the public marketing page): shared lessons and discussions of the learner's language (CommunityScreen), with search, likes, saving a lesson,
	// reporting, asking a question and the comments of a post (?post=<id>). Counters and likes are written like Flutter does.
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { onDestroy } from 'svelte';
	import { newForumPost, newLessonComment, parseForumComment, parseForumPost, parseLessonComment, timeAgo, visiblePosts, type ForumComment, type ForumPost, type LessonComment } from '$lib/domain/community';
	import { toCard, type LessonCard } from '$lib/domain/card';
	import { parseLesson } from '$lib/domain/lesson';
	import { getBackend } from '$lib/firebase/backend';
	import { currentLearner } from '../home/learner.svelte';
	import { i18n } from '$lib/state/i18n.svelte';
	import { session } from '$lib/state/session.svelte';
	import Button from '$lib/ui/Button.svelte';
	import Modal from '$lib/ui/Modal.svelte';
	import SignInDialog from '../auth/SignInDialog.svelte';

	const t = i18n.t;
	type Tab = 'lessons' | 'forum';
	interface SharedLesson { card: LessonCard; raw: Record<string, unknown>; likes: number; comments: number; views: number }

	let tab = $state<Tab>('lessons');
	let lessons = $state.raw<SharedLesson[]>([]);
	let posts = $state.raw<ForumPost[]>([]);
	let comments = $state.raw<ForumComment[]>([]);
	let lessonComments = $state.raw<LessonComment[]>([]);
	let detail = $state.raw<ForumPost | null>(null);
	let liked = $state<Record<string, boolean>>({});
	let query = $state('');
	let searching = $state(false);
	let message = $state('');
	let signIn = $state(false);
	let ask = $state(false);
	let draft = $state('');
	let commentDraft = $state('');
	let reportFor = $state<{ id: string; type: 'forum_post' | 'lesson' } | null>(null);
	let reason = $state('');
	let busy = $state(false);
	let stops: Array<() => void> = [];
	let loadedFor = '';

	const me = $derived(session.user?.uid ?? '');
	const language = $derived(session.profile?.currentLanguage || (session.status === 'guest' ? currentLearner().language : ''));
	const blocked = $derived(Array.isArray(session.profile?.doc.blockedUsers) ? (session.profile!.doc.blockedUsers as string[]) : []);
	const postId = $derived(page.url.searchParams.get('post'));
	const lessonId = $derived(page.url.searchParams.get('lesson'));
	const openLesson = $derived(lessonId ? (lessons.find((l) => l.card.id === lessonId) ?? null) : null);
	const shownPosts = $derived(visiblePosts(posts, blocked));

	function clear() {
		stops.forEach((s) => s());
		stops = [];
	}
	onDestroy(clear);

	const toLessons = (docs: Array<{ id: string; data: Record<string, unknown> }>): SharedLesson[] =>
		docs.map((d) => ({ card: toCard(parseLesson(d.data, d.id), String(d.data.userId ?? '')), raw: d.data, likes: Number(d.data.likes ?? 0), comments: Number(d.data.commentCount ?? 0), views: Number(d.data.views ?? 0) }));

	function start() {
		clear();
		void (async () => {
			const backend = await getBackend();
			stops.push(backend.watchCommunityLessons(language, (d) => (lessons = toLessons(d))));
			stops.push(backend.watchForumPosts(language, (d) => (posts = d.map((x) => parseForumPost(x.id, x.data)))));
			if (me) {
				for (const c of ['lessons', 'forum_posts'] as const) {
					const ids = await backend.getLikedIds(c, me);
					liked = { ...liked, ...Object.fromEntries(ids.map((id) => [`${c}/${id}`, true])) };
				}
			}
		})();
	}

	$effect(() => {
		if (session.status === 'unknown' || !language) return;
		const key = `${me}:${language}`;
		if (key === loadedFor) return;
		loadedFor = key;
		start();
	});

	// the open post and its comments
	$effect(() => {
		const id = postId;
		if (!id) {
			detail = null;
			comments = [];
			return;
		}
		let stop = () => {};
		let off = false;
		void (async () => {
			const backend = await getBackend();
			const doc = await backend.getForumPost(id);
			if (off) return;
			detail = doc ? parseForumPost(doc.id, doc.data) : null;
			stop = backend.watchForumComments(id, (d) => (comments = d.map((x) => parseForumComment(x.id, x.data))));
		})();
		return () => {
			off = true;
			stop();
		};
	});

	// the comments of the open shared lesson (getLessonComments)
	$effect(() => {
		const id = lessonId;
		if (!id) {
			lessonComments = [];
			return;
		}
		let stop = () => {};
		let off = false;
		void (async () => {
			const backend = await getBackend();
			if (off) return;
			stop = backend.watchLessonComments(id, (d) => (lessonComments = d.map((x) => parseLessonComment(x.id, x.data))));
		})();
		return () => {
			off = true;
			stop();
		};
	});

	/** CommunityLessonCard: opening a lesson counts one view (exactly +1; the rules only allow signed-in people to bump it). */
	function countView(id: string) {
		if (me) void getBackend().then((b) => b.incrementLessonViews(id));
	}

	async function commentLesson(e: SubmitEvent) {
		e.preventDefault();
		if (needSignIn() || commentDraft.trim() === '' || !lessonId || busy) return;
		busy = true;
		try {
			await (await getBackend()).addLessonComment(lessonId, newLessonComment({ uid: me, displayName: session.profile?.displayName ?? '', photoUrl: session.user?.photoUrl ?? null, text: commentDraft }));
			commentDraft = '';
			message = '';
		} catch {
			message = t('We could not post your comment. Please try again.');
		}
		busy = false;
	}

	function needSignIn(): boolean {
		if (me) return false;
		signIn = true;
		return true;
	}

	async function like(collection: 'lessons' | 'forum_posts', id: string) {
		if (needSignIn()) return;
		const key = `${collection}/${id}`;
		try {
			const on = await (await getBackend()).toggleLike(collection, id, me);
			liked = { ...liked, [key]: on };
			message = '';
		} catch {
			message = t('Could not update the like. Please try again.');
		}
	}

	async function save(l: SharedLesson) {
		if (needSignIn()) return;
		const ok = await (await getBackend()).saveLessonToLibrary({ ...l.raw, id: l.card.id }, me);
		message = ok ? t('Saved to your library.') : t('Already in your library.');
	}

	async function submitPost(e: SubmitEvent) {
		e.preventDefault();
		if (!me || draft.trim() === '' || busy) return;
		busy = true;
		const id = crypto.randomUUID();
		try {
			await (await getBackend()).createForumPost(id, newForumPost({ id, uid: me, displayName: session.profile?.displayName ?? '', photoUrl: session.user?.photoUrl ?? null, content: draft, language }));
			ask = false;
			draft = '';
			tab = 'forum';
		} catch {
			message = t('We could not post your question. Please try again.');
		}
		busy = false;
	}

	async function comment(e: SubmitEvent) {
		e.preventDefault();
		if (needSignIn() || commentDraft.trim() === '' || !detail) return;
		try {
			await (await getBackend()).addForumComment(detail.id, { authorId: me, authorName: (session.profile?.displayName ?? '').trim() || 'User', authorPhoto: session.user?.photoUrl ?? '', content: commentDraft.trim() });
			commentDraft = '';
			message = '';
		} catch {
			message = t('We could not post your comment. Please try again.');
		}
	}

	async function remove(id: string) {
		await (await getBackend()).deleteForumPost(id);
		if (postId === id) void goto('/community/feed');
	}

	async function report(e: SubmitEvent) {
		e.preventDefault();
		if (!reportFor || reason.trim() === '' || !me) return;
		await (await getBackend()).reportContent({ reporterId: me, contentId: reportFor.id, contentType: reportFor.type, reason: reason.trim(), description: '' });
		reportFor = null;
		reason = '';
		message = t('Thank you. We will review this content.');
	}

	async function search(e: SubmitEvent) {
		e.preventDefault();
		const q = query.trim();
		if (q === '') return;
		searching = true;
		const backend = await getBackend();
		if (tab === 'lessons') lessons = toLessons(await backend.searchCommunity('lessons', q, language));
		else posts = (await backend.searchCommunity('forum_posts', q, language)).map((x) => parseForumPost(x.id, x.data));
		searching = false;
	}
	function resetSearch() {
		query = '';
		start(); // back to the live feeds
	}
</script>

<section class="cm" aria-labelledby="cm-h">
	<header class="head">
		<h1 id="cm-h">{t('Community')}</h1>
		{#if me}<Button variant="primary" onclick={() => (ask = true)} data-testid="cm-ask">{t('ASK QUESTION')}</Button>{/if}
	</header>

	{#if lessonId}
		<div class="detail" data-testid="cm-lesson-detail">
			<a href="/community/feed" data-sveltekit-noscroll>&larr; {t('Back')}</a>
			{#if openLesson}
				<h2 data-testid="cm-lesson-detail-title">{openLesson.card.title}</h2>
				<p class="muted"><span data-testid="cm-lesson-detail-count">{openLesson.comments}</span> {t('Comments')} &middot; <span data-testid="cm-lesson-detail-views">{openLesson.views}</span> {t('Views')} &middot; <a href={`/lesson/${encodeURIComponent(lessonId)}`} onclick={() => countView(lessonId)}>{t('Open lesson')}</a></p>
			{:else}
				<p class="muted"><a href={`/lesson/${encodeURIComponent(lessonId)}`} onclick={() => countView(lessonId)}>{t('Open lesson')}</a></p>
			{/if}
			<h2>{t('Comments')}</h2>
			{#if lessonComments.length === 0}<p class="muted" data-testid="cm-no-lesson-comments">{t('No comments yet. Be the first!')}</p>{/if}
			<ul class="comments">
				{#each lessonComments as c (c.id)}<li data-testid="cm-lesson-comment"><b>{c.authorName}</b> <span class="muted">{timeAgo(c.createdAt)}</span><p>{c.text}</p></li>{/each}
			</ul>
			<form onsubmit={commentLesson} class="row">
				<label class="grow"><span class="sr">{t('Write a comment')}</span><input bind:value={commentDraft} placeholder={me ? t('Write a comment...') : t('Sign in to comment')} maxlength="1000" data-testid="cm-lesson-comment-input" /></label>
				<Button type="submit" variant="primary" disabled={commentDraft.trim() === '' || busy} data-testid="cm-lesson-comment-send">{t('Send')}</Button>
			</form>
		</div>
	{:else if detail || postId}
		<div class="detail" data-testid="cm-detail">
			<a href="/community/feed" data-sveltekit-noscroll>&larr; {t('Back')}</a>
			{#if detail}
				<article class="post">
					<p class="by"><b>{detail.authorName}</b> <span class="muted">{timeAgo(detail.createdAt)}</span></p>
					<p class="content" data-testid="cm-detail-content">{detail.content}</p>
					<p class="muted"><span data-testid="cm-detail-likes">{detail.likes}</span> {t('Likes')} &middot; <span data-testid="cm-detail-count">{detail.commentCount}</span> {t('Comments')}</p>
				</article>
			{:else}
				<p class="muted" data-testid="cm-detail-missing">{t('This post was not found.')}</p>
			{/if}
			<h2>{t('Comments')}</h2>
			{#if comments.length === 0}<p class="muted" data-testid="cm-no-comments">{t('No comments yet. Be the first!')}</p>{/if}
			<ul class="comments">
				{#each comments as c (c.id)}<li data-testid="cm-comment"><b>{c.authorName}</b> <span class="muted">{timeAgo(c.createdAt)}</span><p>{c.content}</p></li>{/each}
			</ul>
			{#if detail}
				<form onsubmit={comment} class="row">
					<label class="grow"><span class="sr">{t('Write a comment')}</span><input bind:value={commentDraft} placeholder={me ? t('Write a comment...') : t('Sign in to comment')} maxlength="1000" data-testid="cm-comment-input" /></label>
					<Button type="submit" variant="primary" disabled={commentDraft.trim() === ''} data-testid="cm-comment-send">{t('Send')}</Button>
				</form>
			{/if}
		</div>
	{:else}
		<div class="tabs" role="tablist" aria-label={t('Community')}>
			<button type="button" role="tab" aria-selected={tab === 'lessons'} class:on={tab === 'lessons'} onclick={() => (tab = 'lessons')} data-testid="cm-tab-lessons">{t('Shared Lessons')}</button>
			<button type="button" role="tab" aria-selected={tab === 'forum'} class:on={tab === 'forum'} onclick={() => (tab = 'forum')} data-testid="cm-tab-forum">{t('Discussions')}</button>
		</div>
		<form class="row" onsubmit={search} role="search">
			<label class="grow"><span class="sr">{t('Search')}</span><input type="search" bind:value={query} placeholder={t('Search')} data-testid="cm-search" /></label>
			<Button type="submit" disabled={searching} data-testid="cm-search-go">{t('Search')}</Button>
			{#if query}<Button variant="quiet" onclick={resetSearch}>{t('Clear')}</Button>{/if}
		</form>

		<div role="tabpanel" aria-live="polite">
			{#if tab === 'lessons'}
				{#if lessons.length === 0}<p class="muted" data-testid="cm-empty-lessons">{t('No shared lessons yet.')}</p>{/if}
				<ul class="list">
					{#each lessons as l (l.card.id)}
						<li class="card" data-testid="cm-lesson">
							<a class="title" href={`/lesson/${encodeURIComponent(l.card.id)}`} onclick={() => countView(l.card.id)} data-testid="cm-lesson-open">{l.card.title}</a>
							<p class="muted">{l.card.difficulty} &middot; <span data-testid="cm-lesson-likes">{l.likes}</span> {t('Likes')} &middot; <span data-testid="cm-lesson-comments">{l.comments}</span> {t('Comments')} &middot; <span data-testid="cm-lesson-views">{l.views}</span> {t('Views')}</p>
							<div class="row">
								<Button variant={liked[`lessons/${l.card.id}`] ? 'primary' : 'quiet'} aria-pressed={liked[`lessons/${l.card.id}`] ?? false} onclick={() => like('lessons', l.card.id)} data-testid="cm-lesson-like">{liked[`lessons/${l.card.id}`] ? t('Liked') : t('Like')}</Button>
								<a class="btn" href={`/community/feed?lesson=${encodeURIComponent(l.card.id)}`} data-testid="cm-lesson-comments-open">{t('Comments')}</a>
								<Button variant="quiet" onclick={() => save(l)} data-testid="cm-lesson-save">{t('Save to library')}</Button>
								{#if me}<Button variant="quiet" onclick={() => (reportFor = { id: l.card.id, type: 'lesson' })}>{t('Report Content')}</Button>{/if}
							</div>
						</li>
					{/each}
				</ul>
			{:else}
				{#if shownPosts.length === 0}<p class="muted" data-testid="cm-empty-forum">{t('No discussions yet.')}</p>{/if}
				<ul class="list">
					{#each shownPosts as p (p.id)}
						<li class="card" data-testid="cm-post">
							<p class="by"><a href={`/profile-details/${encodeURIComponent(p.authorId)}`}><b>{p.authorName}</b></a> <span class="muted">{timeAgo(p.createdAt)}</span></p>
							<p class="content">{p.content}</p>
							<div class="row">
								<Button variant={liked[`forum_posts/${p.id}`] ? 'primary' : 'quiet'} aria-pressed={liked[`forum_posts/${p.id}`] ?? false} onclick={() => like('forum_posts', p.id)} data-testid="cm-post-like">{liked[`forum_posts/${p.id}`] ? t('Liked') : t('Like')} <span data-testid="cm-post-likes">{p.likes}</span></Button>
								<a class="btn" href={`/community/feed?post=${encodeURIComponent(p.id)}`} data-testid="cm-post-open">{t('Comments')} {p.commentCount}</a>
								{#if me && p.authorId !== me}<Button variant="quiet" onclick={() => (reportFor = { id: p.id, type: 'forum_post' })} data-testid="cm-post-report">{t('Report Content')}</Button>{/if}
								{#if me && p.authorId === me}<Button variant="quiet" onclick={() => remove(p.id)} data-testid="cm-post-delete">{t('Delete Post')}</Button>{/if}
							</div>
						</li>
					{/each}
				</ul>
			{/if}
		</div>
	{/if}
	{#if message}<p role="status" class="note" data-testid="cm-message">{message}</p>{/if}
</section>

{#if ask}
	<Modal title={t('Ask a Question')} onclose={() => (ask = false)} testid="cm-ask-dialog">
		<form onsubmit={submitPost}>
			<label>{t('Your question')}<textarea bind:value={draft} rows="4" maxlength="2000" placeholder={t('How do you say...?')} data-testid="cm-ask-text"></textarea></label>
			<p class="muted small">{t('Only text allowed for now')}</p>
			<div class="row end"><Button variant="quiet" onclick={() => (ask = false)}>{t('Cancel')}</Button><Button type="submit" variant="primary" disabled={draft.trim() === '' || busy} data-testid="cm-ask-post">{t('POST')}</Button></div>
		</form>
	</Modal>
{/if}
{#if reportFor}
	<Modal title={t('Report Content')} onclose={() => (reportFor = null)} testid="cm-report-dialog">
		<form onsubmit={report}>
			<label>{t('Reason...')}<textarea bind:value={reason} rows="3" maxlength="500" data-testid="cm-report-reason"></textarea></label>
			<div class="row end"><Button variant="quiet" onclick={() => (reportFor = null)}>{t('Cancel')}</Button><Button type="submit" variant="primary" disabled={reason.trim() === ''} data-testid="cm-report-send">{t('Report')}</Button></div>
		</form>
	</Modal>
{/if}
{#if signIn}<SignInDialog onclose={() => (signIn = false)} />{/if}

<style>
	.cm {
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
	}
	.grow {
		flex: 1;
		min-inline-size: 10rem;
	}
	.sr {
		position: absolute;
		inline-size: 1px;
		block-size: 1px;
		overflow: hidden;
		clip-path: inset(50%);
	}
	.muted {
		color: var(--c-muted);
	}
	.small {
		font-size: 0.8125rem;
	}
	.tabs {
		display: flex;
		gap: var(--space-2);
	}
	.tabs button {
		flex: 1;
		min-block-size: 2.75rem;
		font: inherit;
		font-weight: 700;
		color: inherit;
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
		cursor: pointer;
	}
	.tabs .on {
		border: 2px solid var(--c-accent, #6d28d9);
	}
	.list,
	.comments {
		display: grid;
		gap: var(--space-3);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.card,
	.post,
	.comments li {
		display: grid;
		gap: var(--space-2);
		padding: var(--space-3);
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
	}
	.title {
		font-size: 1.125rem;
		font-weight: 800;
		color: inherit;
	}
	.content {
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}
	.btn {
		display: inline-flex;
		align-items: center;
		min-block-size: 2.75rem;
		padding: 0 var(--space-3);
		color: inherit;
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
		text-decoration: none;
	}
	input,
	textarea {
		inline-size: 100%;
		min-block-size: 2.75rem;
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
	.note {
		padding: var(--space-2) var(--space-3);
		background: var(--c-surface);
		border-radius: var(--radius);
	}
</style>
