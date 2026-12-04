<script lang="ts">
	// /community/feed (the in-app Community screen; /community itself is the public marketing page): shared lessons and discussions of the learner's language (CommunityScreen), with search, likes, saving a lesson,
	// reporting, asking a question and the comments of a post (?post=<id>). Counters and likes are written like Flutter does.
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { onDestroy } from 'svelte';
	import { communityLessonShareText, newForumPost, newLessonComment, parseForumComment, parseForumPost, parseLessonComment, timeAgo, visiblePosts, type ForumComment, type ForumPost, type LessonComment } from '$lib/domain/community';
	import { toCard, type LessonCard } from '$lib/domain/card';
	import { parseLesson } from '$lib/domain/lesson';
	import { getYouTubeThumbnail } from '$lib/domain/youtube';
	import { getBackend } from '$lib/firebase/backend';
	import { currentLearner } from '../home/learner.svelte';
	import { i18n } from '$lib/state/i18n.svelte';
	import { session } from '$lib/state/session.svelte';
	import Button from '$lib/ui/Button.svelte';
	import Modal from '$lib/ui/Modal.svelte';
	import Avatar from '$lib/ui/Avatar.svelte';
	import Icon from '$lib/ui/Icon.svelte';
	import SkeletonPosts from '$lib/ui/SkeletonPosts.svelte';
	import LessonShareBody from '../inbox/LessonShareBody.svelte';
	import SignInDialog from '../auth/SignInDialog.svelte';

	const t = i18n.t;
	type Tab = 'lessons' | 'forum';
	interface SharedLesson { card: LessonCard; raw: Record<string, unknown>; likes: number; comments: number; views: number; preview: string; thumb: string | null; video: boolean }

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
	let sharing = $state.raw<SharedLesson | null>(null);
	// People I follow: the profile list, with the taps made since (the write is optimistic, as on /people)
	let followed = $state<Record<string, boolean>>({});
	let signIn = $state(false);
	let ask = $state(false);
	let draft = $state('');
	let commentDraft = $state('');
	let reportFor = $state<{ id: string; type: 'forum_post' | 'lesson' } | null>(null);
	let reason = $state('');
	let busy = $state(false);
	let lessonsReady = $state(false);
	let postsReady = $state(false);
	let detailReady = $state(false);
	let brokenImages = $state<Record<string, boolean>>({});
	let stops: Array<() => void> = [];
	let loadedFor = '';

	const me = $derived(session.user?.uid ?? '');
	const language = $derived(session.profile?.currentLanguage || (session.status === 'guest' ? currentLearner().language : ''));
	const blocked = $derived(Array.isArray(session.profile?.doc.blockedUsers) ? (session.profile!.doc.blockedUsers as string[]) : []);
	const postId = $derived(page.url.searchParams.get('post'));
	const lessonId = $derived(page.url.searchParams.get('lesson'));
	const openLesson = $derived(lessonId ? (lessons.find((l) => l.card.id === lessonId) ?? null) : null);
	const isFollowing = (uid: string) => followed[uid] ?? (Array.isArray(session.profile?.doc.following) && (session.profile!.doc.following as unknown[]).includes(uid));
	const shownPosts = $derived(visiblePosts(posts, blocked));

	function clear() {
		stops.forEach((s) => s());
		stops = [];
	}
	onDestroy(clear);

	const toLessons = (docs: Array<{ id: string; data: Record<string, unknown> }>): SharedLesson[] =>
		docs.map((d) => {
			const card = toCard(parseLesson(d.data, d.id), String(d.data.userId ?? ''));
			// CommunityLessonCard: a video lesson shows its YouTube thumbnail, any other lesson the start of its text
			const videoUrl = typeof d.data.videoUrl === 'string' ? d.data.videoUrl : '';
			const video = d.data.type === 'video' || videoUrl !== '';
			const text = typeof d.data.content === 'string' && d.data.content.trim() ? d.data.content : Array.isArray(d.data.sentences) ? d.data.sentences.join(' ') : '';
			return {
				card,
				raw: d.data,
				likes: Number(d.data.likes ?? 0),
				comments: Number(d.data.commentCount ?? 0),
				views: Number(d.data.views ?? 0),
				preview: text.replace(/\s+\n/g, '\n').trim().slice(0, 600),
				thumb: video ? (getYouTubeThumbnail(videoUrl) ?? card.imageUrl) : null,
				video
			};
		});

	function start() {
		clear();
		lessonsReady = false;
		postsReady = false;
		void (async () => {
			const backend = await getBackend();
			stops.push(
				backend.watchCommunityLessons(language, (d) => {
					lessons = toLessons(d);
					lessonsReady = true;
				})
			);
			stops.push(
				backend.watchForumPosts(language, (d) => {
					posts = d.map((x) => parseForumPost(x.id, x.data));
					postsReady = true;
				})
			);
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
		detailReady = false;
		void (async () => {
			const backend = await getBackend();
			const doc = await backend.getForumPost(id);
			if (off) return;
			detail = doc ? parseForumPost(doc.id, doc.data) : null;
			detailReady = true;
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

	/** UserFollowButton: the same follow write as the People cards; not shown on my own posts. */
	async function toggleFollow(uid: string) {
		if (needSignIn()) return;
		const on = !isFollowing(uid);
		followed = { ...followed, [uid]: on };
		try {
			await (await getBackend()).setFollow(me, uid, on);
			message = '';
		} catch {
			followed = { ...followed, [uid]: !on };
			message = t('Could not update follow. Please try again.');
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

{#snippet followPill(uid: string)}
	{@const on = isFollowing(uid)}
	<button type="button" class="follow" class:following={on} aria-pressed={on} onclick={() => toggleFollow(uid)} data-testid="cm-follow">{#if on}<Icon name="check" size={14} />{:else}<Icon name="plus" size={14} />{/if}{on ? t('Following') : t('Follow')}</button>
{/snippet}

{#snippet byline(name: string, photo: string | null, uid: string | null, when: Date)}
	<div class="byline">
		{#if uid}
			<a class="who" href={`/profile-details/${encodeURIComponent(uid)}`}><Avatar {name} src={photo} size={40} /><b class="name">{name || t('User')}</b></a>
		{:else}
			<span class="who"><Avatar {name} src={photo} size={34} /><b class="name">{name || t('User')}</b></span>
		{/if}
		<time class="when" datetime={when.toISOString()}>{timeAgo(when)}</time>
	</div>
{/snippet}

{#snippet composer(onsubmit: (e: SubmitEvent) => void, testid: string, disabled: boolean)}
	<form {onsubmit} class="reply">
		<Avatar name={session.profile?.displayName ?? ''} src={session.user?.photoUrl ?? null} size={36} />
		<label class="grow"><span class="sr">{t('Write a comment')}</span><input bind:value={commentDraft} placeholder={me ? t('Write a comment...') : t('Sign in to comment')} maxlength="1000" data-testid={`${testid}-input`} /></label>
		<button type="submit" class="send" aria-label={t('Send')} title={t('Send')} {disabled} data-testid={`${testid}-send`}><Icon name="send" size={18} /></button>
	</form>
{/snippet}

<section class="cm" aria-labelledby="cm-h">
	<header class="head">
		<div>
			<h1 id="cm-h">{t('Community')}</h1>
		</div>
		{#if me}<Button variant="primary" onclick={() => (ask = true)} data-testid="cm-ask"><Icon name="chat" size={18} />{t('ASK QUESTION')}</Button>{/if}
	</header>

	{#if lessonId}
		<div class="detail" data-testid="cm-lesson-detail">
			<a class="back" href="/community/feed" data-sveltekit-noscroll><Icon name="back" size={18} flip />{t('Back')}</a>
			<article class="card hero">
				{#if openLesson}
					{#if openLesson.card.imageUrl && !brokenImages[openLesson.card.id]}<img onerror={() => openLesson && (brokenImages = { ...brokenImages, [openLesson.card.id]: true })} class="hero-img" src={openLesson.card.imageUrl} alt="" loading="lazy" />{/if}
					<h2 data-testid="cm-lesson-detail-title">{openLesson.card.title}</h2>
					<p class="stats">
						<span><Icon name="comment" size={16} /><span data-testid="cm-lesson-detail-count">{openLesson.comments}</span> {t('Comments')}</span>
						<span><Icon name="eye" size={16} /><span data-testid="cm-lesson-detail-views">{openLesson.views}</span> {t('Views')}</span>
					</p>
				{/if}
				<div><a class="btn-link primary" href={`/lesson/${encodeURIComponent(lessonId)}`} onclick={() => countView(lessonId)}><Icon name="play" size={16} />{t('Open lesson')}</a></div>
			</article>
			<h2 class="section">{t('Comments')}</h2>
			{#if lessonComments.length === 0}<p class="muted quiet-empty" data-testid="cm-no-lesson-comments">{t('No comments yet. Be the first!')}</p>{/if}
			<ul class="comments">
				{#each lessonComments as c (c.id)}
					<li data-testid="cm-lesson-comment">
						{@render byline(c.authorName, c.authorPhoto, null, c.createdAt)}
						<p class="content">{c.text}</p>
					</li>
				{/each}
			</ul>
			{@render composer(commentLesson, 'cm-lesson-comment', commentDraft.trim() === '' || busy)}
		</div>
	{:else if detail || postId}
		<div class="detail" data-testid="cm-detail">
			<a class="back" href="/community/feed" data-sveltekit-noscroll><Icon name="back" size={18} flip />{t('Back')}</a>
			{#if detail}
				<article class="card">
					{@render byline(detail.authorName, detail.authorPhoto, detail.authorId, detail.createdAt)}
					<p class="content big" data-testid="cm-detail-content">{detail.content}</p>
					<p class="stats">
						<span><Icon name="heart" size={16} /><span data-testid="cm-detail-likes">{detail.likes}</span> {t('Likes')}</span>
						<span><Icon name="comment" size={16} /><span data-testid="cm-detail-count">{detail.commentCount}</span> {t('Comments')}</span>
					</p>
				</article>
			{:else if detailReady}
				<div class="empty"><span class="empty-icon"><Icon name="search" size={24} /></span><p class="muted" data-testid="cm-detail-missing">{t('This post was not found.')}</p></div>
			{:else}
				<SkeletonPosts count={1} testid="cm-detail-loading" />
			{/if}
			{#if detail || detailReady}
				<h2 class="section">{t('Comments')}</h2>
				{#if comments.length === 0}<p class="muted quiet-empty" data-testid="cm-no-comments">{t('No comments yet. Be the first!')}</p>{/if}
				<ul class="comments">
					{#each comments as c (c.id)}
						<li data-testid="cm-comment">
							{@render byline(c.authorName, c.authorPhoto || null, null, c.createdAt)}
							<p class="content">{c.content}</p>
						</li>
					{/each}
				</ul>
			{/if}
			{#if detail}{@render composer(comment, 'cm-comment', commentDraft.trim() === '')}{/if}
		</div>
	{:else}
		<div class="tabs" role="tablist" aria-label={t('Community')}>
			<button type="button" role="tab" aria-selected={tab === 'lessons'} class:on={tab === 'lessons'} onclick={() => (tab = 'lessons')} data-testid="cm-tab-lessons"><Icon name="play" size={16} />{t('Shared Lessons')}</button>
			<button type="button" role="tab" aria-selected={tab === 'forum'} class:on={tab === 'forum'} onclick={() => (tab = 'forum')} data-testid="cm-tab-forum"><Icon name="chat" size={16} />{t('Discussions')}</button>
		</div>
		<form class="search" onsubmit={search} role="search">
			<span class="search-icon"><Icon name="search" size={18} /></span>
			<label class="grow"><span class="sr">{t('Search')}</span><input type="search" bind:value={query} placeholder={t('Search')} data-testid="cm-search" /></label>
			{#if query}<button type="button" class="clear" onclick={resetSearch} aria-label={t('Clear')} title={t('Clear')}><Icon name="close" size={16} /></button>{/if}
			<Button type="submit" variant="primary" class="sm" disabled={searching} data-testid="cm-search-go">{t('Search')}</Button>
		</form>

		<div role="tabpanel" aria-live="polite" aria-busy={searching}>
			{#if tab === 'lessons'}
				{#if !lessonsReady}
					<SkeletonPosts count={3} media testid="cm-loading" />
				{:else if lessons.length === 0}
					<div class="empty"><span class="empty-icon"><Icon name="play" size={24} /></span><p class="muted" data-testid="cm-empty-lessons">{t('No shared lessons yet.')}</p></div>
				{/if}
				<ul class="list">
					{#each lessons as l (l.card.id)}
						{@const on = liked[`lessons/${l.card.id}`] ?? false}
						<li class="card lesson" data-testid="cm-lesson">
							<div class="lesson-body">
								<div class="byline" data-testid="cm-lesson-author">
									{#if l.card.owner && l.card.owner !== 'system'}
										<a class="who" href={`/profile-details/${encodeURIComponent(l.card.owner)}`}><Avatar name={t('Community Author')} size={36} /><b class="name">{t('Community Author')}</b></a>
									{:else}
										<span class="who"><Avatar name={t('Fluly Team')} size={36} /><b class="name">{t('Fluly Team')}</b></span>
									{/if}
									{#if l.card.createdAt}<time class="when" datetime={l.card.createdAt}>{timeAgo(new Date(l.card.createdAt))}</time>{/if}
									<span class="spacer"></span>
									{#if me && l.card.owner && l.card.owner !== 'system' && l.card.owner !== me}{@render followPill(l.card.owner)}{/if}
								</div>
								<a class="title" href={`/lesson/${encodeURIComponent(l.card.id)}`} onclick={() => countView(l.card.id)} data-testid="cm-lesson-open">{l.card.title}</a>
								{#if l.video}
									<a class="video" href={`/lesson/${encodeURIComponent(l.card.id)}`} onclick={() => countView(l.card.id)} tabindex="-1" aria-hidden="true">
										{#if l.thumb && !brokenImages[l.card.id]}<img src={l.thumb} alt="" loading="lazy" onerror={() => (brokenImages = { ...brokenImages, [l.card.id]: true })} />{/if}
										<span class="play"><Icon name="play" size={26} /></span>
									</a>
								{:else if l.preview}
									<a class="preview" href={`/lesson/${encodeURIComponent(l.card.id)}`} onclick={() => countView(l.card.id)} tabindex="-1" aria-hidden="true" lang={l.card.language}>{l.preview}</a>
								{/if}
								<p class="stats">
									{#if l.card.difficulty}<span class="level">{l.card.difficulty}</span>{/if}
									<span title={t('Likes')}><Icon name="heart" size={15} /><span data-testid="cm-lesson-likes">{l.likes}</span></span>
									<span title={t('Comments')}><Icon name="comment" size={15} /><span data-testid="cm-lesson-comments">{l.comments}</span></span>
									<span title={t('Views')}><Icon name="eye" size={15} /><span data-testid="cm-lesson-views">{l.views}</span></span>
								</p>
								<div class="actions">
									<button type="button" class="pill" class:on aria-pressed={on} onclick={() => like('lessons', l.card.id)} data-testid="cm-lesson-like"><Icon name="heart" size={16} filled={on} />{on ? t('Liked') : t('Like')}</button>
									<a class="pill" href={`/community/feed?lesson=${encodeURIComponent(l.card.id)}`} data-testid="cm-lesson-comments-open"><Icon name="comment" size={16} />{t('Comments')}</a>
									<button type="button" class="pill" onclick={() => save(l)} data-testid="cm-lesson-save"><Icon name="bookmark" size={16} />{t('Save to library')}</button>
									<button type="button" class="icon-btn" onclick={() => (sharing = l)} aria-label={t('Share')} title={t('Share')} data-testid="cm-lesson-share"><Icon name="share" size={16} /></button>
									{#if me}<button type="button" class="icon-btn" onclick={() => (reportFor = { id: l.card.id, type: 'lesson' })} aria-label={t('Report Content')} title={t('Report Content')}><Icon name="flag" size={16} /></button>{/if}
								</div>
							</div>
						</li>
					{/each}
				</ul>
			{:else}
				{#if !postsReady}
					<SkeletonPosts count={3} testid="cm-loading" />
				{:else if shownPosts.length === 0}
					<div class="empty">
						<span class="empty-icon"><Icon name="chat" size={24} /></span>
						<p class="muted" data-testid="cm-empty-forum">{t('No discussions yet.')}</p>
						{#if me}<Button variant="primary" onclick={() => (ask = true)}>{t('Ask a Question')}</Button>{/if}
					</div>
				{/if}
				<ul class="list">
					{#each shownPosts as p (p.id)}
						{@const on = liked[`forum_posts/${p.id}`] ?? false}
						<li class="card" class:own={p.authorId === me} data-testid="cm-post">
							{@render byline(p.authorName, p.authorPhoto, p.authorId, p.createdAt)}
							<a class="content link" href={`/community/feed?post=${encodeURIComponent(p.id)}`}>{p.content}</a>
							<div class="actions">
								<button type="button" class="pill" class:on aria-pressed={on} onclick={() => like('forum_posts', p.id)} data-testid="cm-post-like"><Icon name="heart" size={16} filled={on} />{on ? t('Liked') : t('Like')} <span class="n" data-testid="cm-post-likes">{p.likes}</span></button>
								<a class="pill" href={`/community/feed?post=${encodeURIComponent(p.id)}`} data-testid="cm-post-open"><Icon name="comment" size={16} />{t('Comments')} <span class="n">{p.commentCount}</span></a>
								<span class="spacer"></span>
								{#if me && p.authorId && p.authorId !== me}{@render followPill(p.authorId)}{/if}
								{#if me && p.authorId !== me}<button type="button" class="icon-btn" onclick={() => (reportFor = { id: p.id, type: 'forum_post' })} aria-label={t('Report Content')} title={t('Report Content')} data-testid="cm-post-report"><Icon name="flag" size={16} /></button>{/if}
								{#if me && p.authorId === me}<button type="button" class="icon-btn danger" onclick={() => remove(p.id)} aria-label={t('Delete Post')} title={t('Delete Post')} data-testid="cm-post-delete"><Icon name="trash" size={16} /></button>{/if}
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
	<Modal title={t('Ask a Question')} onclose={() => (ask = false)} testid="cm-ask-dialog" sheet dismissible wide>
		<form class="sheet-form" onsubmit={submitPost}>
			<div class="field">
				<label for="cm-ask-text">{t('Your question')}</label>
				<textarea id="cm-ask-text" bind:value={draft} rows="5" maxlength="2000" placeholder={t('How do you say...?')} data-testid="cm-ask-text"></textarea>
				<span class="hint"><span>{t('Only text allowed for now')}</span><span aria-hidden="true">{draft.length}/2000</span></span>
			</div>
			<div class="row end"><Button variant="quiet" onclick={() => (ask = false)}>{t('Cancel')}</Button><Button type="submit" variant="primary" disabled={draft.trim() === '' || busy} data-testid="cm-ask-post"><Icon name="send" size={16} />{t('POST')}</Button></div>
		</form>
	</Modal>
{/if}
{#if sharing}
	<Modal title={t('Share')} onclose={() => (sharing = null)} testid="cm-share-dialog" sheet dismissible>
		<LessonShareBody lessonId={sharing.card.id} title={sharing.card.title} text={communityLessonShareText({ id: sharing.card.id, title: sharing.card.title, difficulty: sharing.card.difficulty, language: sharing.card.language })} onclose={() => (sharing = null)} onsystemshare={() => (sharing = null)} />
	</Modal>
{/if}
{#if reportFor}
	<Modal title={t('Report Content')} onclose={() => (reportFor = null)} testid="cm-report-dialog" sheet dismissible>
		<form class="sheet-form" onsubmit={report}>
			<div class="field"><label for="cm-report-reason">{t('Reason...')}</label><textarea id="cm-report-reason" bind:value={reason} rows="3" maxlength="500" data-testid="cm-report-reason"></textarea></div>
			<div class="row end"><Button variant="quiet" onclick={() => (reportFor = null)}>{t('Cancel')}</Button><Button type="submit" variant="primary" disabled={reason.trim() === ''} data-testid="cm-report-send"><Icon name="flag" size={16} />{t('Report')}</Button></div>
		</form>
	</Modal>
{/if}
{#if signIn}<SignInDialog onclose={() => (signIn = false)} />{/if}

<style>
	.cm {
		display: grid;
		gap: var(--space-4);
		max-inline-size: 46rem;
		margin-inline: auto;
		padding: var(--space-6) var(--space-4) var(--space-8);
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
	}
	.grow {
		flex: 1;
		min-inline-size: 8rem;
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
	.spacer {
		flex: 1;
	}

	/* tabs: a segmented control */
	.tabs {
		display: flex;
		gap: 0.25rem;
		padding: 0.3rem;
		background: var(--c-surface-subtle);
		border: 1px solid var(--c-border);
		border-radius: 999px;
	}
	.tabs button {
		display: inline-flex;
		flex: 1;
		gap: var(--space-2);
		align-items: center;
		justify-content: center;
		min-block-size: 2.6rem;
		font: inherit;
		font-weight: 700;
		color: var(--c-muted);
		background: transparent;
		border: 0;
		border-radius: 999px;
		cursor: pointer;
		transition: background var(--duration-base) var(--ease-out), color var(--duration-fast) var(--ease-out), box-shadow var(--duration-base) var(--ease-out);
	}
	.tabs button:hover {
		color: var(--c-text);
	}
	.tabs .on {
		color: var(--c-accent-text);
		background: var(--c-accent-grad, var(--c-accent));
		box-shadow: var(--c-glow);
	}
	.tabs .on:hover {
		color: var(--c-accent-text);
	}

	/* search */
	.search {
		display: flex;
		gap: var(--space-2);
		align-items: center;
		padding: 0.3rem 0.3rem 0.3rem var(--space-4);
		background: var(--c-surface);
		border: 1px solid var(--c-border-strong);
		border-radius: 999px;
		transition: border-color var(--duration-fast) var(--ease-out), box-shadow var(--duration-fast) var(--ease-out);
	}
	.search:focus-within {
		border-color: var(--c-accent);
		box-shadow: 0 0 0 3px var(--c-accent-soft);
	}
	.search-icon {
		display: grid;
		color: var(--c-muted);
	}
	.search input {
		min-block-size: 2.5rem;
		padding: 0;
		background: transparent;
		border: 0;
		outline: none;
		box-shadow: none;
	}
	.search input::-webkit-search-cancel-button {
		display: none;
	}
	.clear {
		display: grid;
		place-items: center;
		inline-size: 2rem;
		block-size: 2rem;
		padding: 0;
		color: var(--c-muted);
		background: var(--c-surface-subtle);
		border: 0;
		border-radius: 50%;
		cursor: pointer;
	}
	:global(.btn.sm) {
		min-block-size: 2.5rem;
		padding-inline: var(--space-4);
		border-radius: 999px;
	}

	/* cards */
	.list,
	.comments {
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
	.list .card:hover {
		border-color: var(--c-border-strong);
		box-shadow: var(--c-shadow-hover);
	}
	.card.own {
		border-inline-start: 3px solid var(--c-accent);
	}
	.preview {
		display: -webkit-box;
		overflow: hidden;
		font-size: 0.98rem;
		line-height: 1.55;
		color: color-mix(in srgb, var(--c-text) 72%, transparent);
		text-decoration: none;
		white-space: pre-line;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 5;
		line-clamp: 5;
	}
	.video {
		position: relative;
		display: grid;
		place-items: center;
		overflow: hidden;
		aspect-ratio: 16 / 9;
		background: linear-gradient(135deg, color-mix(in srgb, var(--c-accent) 35%, #0b0a1f), #0b0a1f);
		border: 1px solid var(--c-border);
		border-radius: var(--radius-lg);
	}
	.video img {
		position: absolute;
		inset: 0;
		inline-size: 100%;
		block-size: 100%;
		object-fit: cover;
		filter: brightness(0.75);
		transition: transform var(--duration-base) var(--ease-out);
	}
	.lesson:hover .video img {
		transform: scale(1.03);
	}
	.play {
		position: relative;
		display: grid;
		place-items: center;
		inline-size: 3.5rem;
		block-size: 3.5rem;
		padding-inline-start: 0.2rem;
		color: #fff;
		background: color-mix(in srgb, var(--c-accent) 90%, transparent);
		border-radius: 50%;
		box-shadow: 0 6px 20px rgb(0 0 0 / 0.35);
	}
	.lesson-body {
		display: grid;
		gap: var(--space-2);
		min-inline-size: 0;
	}
	.title {
		font-size: 1.1rem;
		font-weight: 800;
		line-height: 1.3;
		color: inherit;
		text-decoration: none;
	}
	.title:hover {
		color: var(--c-accent);
	}
	.stats {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-3);
		align-items: center;
		color: var(--c-muted);
		font-size: 0.85rem;
	}
	.stats > span {
		display: inline-flex;
		gap: 0.3rem;
		align-items: center;
	}
	.level {
		padding: 0.1rem 0.55rem;
		font-size: 0.75rem;
		font-weight: 700;
		text-transform: capitalize;
		color: color-mix(in srgb, var(--c-accent) 65%, var(--c-text));
		background: var(--c-accent-soft);
		border-radius: 999px;
	}
	:global([data-theme='dark']) .level {
		color: color-mix(in srgb, var(--c-accent-light) 30%, var(--c-text));
	}
	.byline {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2) var(--space-3);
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
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.when {
		flex: none;
		color: var(--c-muted);
		font-size: 0.85rem;
	}
	.content {
		line-height: 1.6;
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}
	.content.big {
		font-size: 1.15rem;
	}
	.content.link {
		font-size: 1.05rem;
		color: inherit;
		text-decoration: none;
	}
	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		align-items: center;
	}
	.card .actions {
		padding-block-start: var(--space-3);
		border-block-start: 1px solid var(--c-border);
	}
	.pill {
		display: inline-flex;
		gap: 0.4rem;
		align-items: center;
		min-block-size: 2.4rem;
		padding: 0 0.9rem;
		font: inherit;
		font-size: 0.9rem;
		font-weight: 600;
		color: var(--c-text);
		text-decoration: none;
		background: var(--c-surface-subtle);
		border: 1px solid transparent;
		border-radius: 999px;
		cursor: pointer;
		transition: background var(--duration-fast) var(--ease-out), color var(--duration-fast) var(--ease-out), transform var(--duration-fast) var(--ease-out);
	}
	.pill:hover {
		color: var(--c-accent);
		background: var(--c-accent-soft);
	}
	.pill:active {
		transform: scale(0.97);
	}
	.follow {
		display: inline-flex;
		gap: 0.3rem;
		align-items: center;
		min-block-size: 2.2rem;
		padding: 0 0.85rem;
		font: inherit;
		font-size: 0.82rem;
		font-weight: 700;
		color: var(--c-accent-text);
		background: var(--c-accent);
		border: 1px solid transparent;
		border-radius: 999px;
		cursor: pointer;
	}
	.follow.following {
		color: var(--c-text);
		background: transparent;
		border-color: var(--c-border-strong);
	}
	.follow:focus-visible {
		outline: 2px solid var(--c-focus);
		outline-offset: 2px;
	}
	.pill.on {
		color: #e11d48;
		background: color-mix(in srgb, #e11d48 12%, transparent);
	}
	.pill.on :global(svg) {
		animation: pop 300ms var(--ease-out);
	}
	.n {
		color: var(--c-muted);
		font-variant-numeric: tabular-nums;
	}
	.icon-btn {
		display: grid;
		flex: none;
		place-items: center;
		inline-size: 2.4rem;
		block-size: 2.4rem;
		padding: 0;
		color: var(--c-muted);
		background: transparent;
		border: 0;
		border-radius: 50%;
		cursor: pointer;
	}
	.icon-btn:hover {
		color: var(--c-text);
		background: var(--c-surface-subtle);
	}
	.icon-btn.danger:hover {
		color: var(--c-error);
		background: color-mix(in srgb, var(--c-error) 12%, transparent);
	}
	.pill:focus-visible,
	.icon-btn:focus-visible,
	.send:focus-visible,
	.back:focus-visible,
	.content.link:focus-visible {
		outline: 2px solid var(--c-focus);
		outline-offset: 2px;
	}

	/* details */
	.detail {
		display: grid;
		gap: var(--space-4);
	}
	.back {
		display: inline-flex;
		gap: var(--space-2);
		align-items: center;
		justify-self: start;
		min-block-size: 2.4rem;
		padding: 0 0.9rem 0 0.7rem;
		font-weight: 600;
		color: var(--c-text);
		text-decoration: none;
		background: var(--c-surface-subtle);
		border-radius: 999px;
	}
	.back:hover {
		color: var(--c-accent);
	}
	.hero h2 {
		font-size: 1.4rem;
	}
	.hero-img {
		inline-size: 100%;
		max-block-size: 16rem;
		object-fit: cover;
		border-radius: var(--radius);
	}
	.btn-link {
		display: inline-flex;
		gap: var(--space-2);
		align-items: center;
		min-block-size: 2.6rem;
		padding: 0 var(--space-4);
		font-weight: 700;
		text-decoration: none;
		border-radius: 999px;
	}
	.btn-link.primary {
		color: var(--c-accent-text);
		background: var(--c-accent-grad, var(--c-accent));
		box-shadow: var(--c-glow);
	}
	.section {
		font-size: 1.1rem;
	}
	.comments li {
		display: grid;
		gap: var(--space-2);
		padding: var(--space-3) var(--space-4);
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius-lg);
	}
	.comments .content {
		padding-inline-start: calc(34px + var(--space-3));
	}
	.quiet-empty {
		padding: var(--space-3) 0;
	}
	.reply {
		position: sticky;
		inset-block-end: calc(var(--bar-height, 0px) + var(--space-2));
		display: flex;
		gap: var(--space-2);
		align-items: center;
		padding: 0.4rem 0.4rem 0.4rem 0.5rem;
		background: var(--c-surface-elevated);
		border: 1px solid var(--c-border-strong);
		border-radius: 999px;
		box-shadow: var(--c-shadow-hover);
	}
	.reply input {
		min-block-size: 2.5rem;
		padding: 0 var(--space-2);
		background: transparent;
		border: 0;
		outline: none;
	}
	.send {
		display: grid;
		flex: none;
		place-items: center;
		inline-size: 2.6rem;
		block-size: 2.6rem;
		padding: 0;
		color: var(--c-accent-text);
		background: var(--c-accent-grad, var(--c-accent));
		border: 0;
		border-radius: 50%;
		cursor: pointer;
		transition: transform var(--duration-fast) var(--ease-out), opacity var(--duration-fast) var(--ease-out);
	}
	.send:hover:not([disabled]) {
		transform: scale(1.06);
	}
	.send[disabled] {
		opacity: 0.4;
		cursor: not-allowed;
	}

	/* empty states and messages */
	.empty {
		display: grid;
		gap: var(--space-3);
		justify-items: center;
		margin-block-end: var(--space-3);
		padding: var(--space-6) var(--space-4);
		text-align: center;
		background: var(--c-surface);
		border: 1px dashed var(--c-border-strong);
		border-radius: var(--radius-lg);
	}
	.empty-icon {
		display: grid;
		place-items: center;
		inline-size: 3.25rem;
		block-size: 3.25rem;
		color: var(--c-accent);
		background: var(--c-accent-soft);
		border-radius: 50%;
	}
	.note {
		padding: var(--space-3) var(--space-4);
		font-weight: 600;
		background: var(--c-accent-soft);
		border-radius: var(--radius);
		animation: card-in 220ms var(--ease-out) both;
	}

	/* sheets */
	.sheet-form {
		display: grid;
		gap: var(--space-4);
	}
	.field {
		display: grid;
		gap: var(--space-2);
	}
	.field label {
		font-size: 0.9rem;
		font-weight: 700;
	}
	.hint {
		display: flex;
		gap: var(--space-2);
		justify-content: space-between;
		color: var(--c-muted);
		font-size: 0.8rem;
	}
	input,
	textarea {
		inline-size: 100%;
		font: inherit;
		color: inherit;
	}
	textarea {
		padding: var(--space-3);
		line-height: 1.5;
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

	@keyframes card-in {
		from {
			opacity: 0;
			transform: translateY(6px);
		}
	}
	@keyframes pop {
		50% {
			transform: scale(1.3);
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.card,
		.note,
		.pill.on :global(svg) {
			animation: none;
		}
	}
	@media (max-width: 34rem) {
		.cm {
			padding-inline: var(--space-3);
		}
		.tabs button {
			font-size: 0.9rem;
		}
	}
</style>
