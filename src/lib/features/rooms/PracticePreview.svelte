<script lang="ts">
	// PracticePreviewSection: the "Help Others" row of the Speak feed. The same two reads as the practice screen (posts in my native language to
	// correct, community posts in the language I learn that use my learning words), merged newest first, the first 5 as cards. Signed-in people only.
	import { timeAgo } from '$lib/domain/community';
	import { learningWords, mergePosts, parsePracticePost, type PracticePost } from '$lib/domain/practice';
	import { getBackend } from '$lib/firebase/backend';
	import { i18n } from '$lib/state/i18n.svelte';
	import { session } from '$lib/state/session.svelte';
	import Avatar from '$lib/ui/Avatar.svelte';
	import Icon from '$lib/ui/Icon.svelte';
	import { loadVocabulary } from '../vocab/vocabulary-service';

	const t = i18n.t;
	let posts = $state.raw<PracticePost[] | null>(null);
	let failed = $state(false);
	let started = '';

	$effect(() => {
		const uid = session.user?.uid;
		if (session.status !== 'signed-in' || !uid || started === uid) return;
		started = uid;
		const native = session.profile?.nativeLanguage ?? '';
		const language = session.profile?.currentLanguage ?? '';
		void (async () => {
			try {
				const b = await getBackend();
				const words = learningWords(await loadVocabulary(b, uid).catch(() => []), language, 3);
				const [help, community] = await Promise.all([b.getPracticePosts({ kind: 'help', language: native }, null), b.getPracticePosts({ kind: 'community', language, words }, null)]);
				posts = mergePosts(help.items.map((d) => parsePracticePost(d.id, d.data)), community.items.map((d) => parsePracticePost(d.id, d.data))).slice(0, 5);
			} catch {
				failed = true;
				posts = [];
			}
		})();
	});
</script>

<section class="sec" aria-labelledby="pp-h" data-testid="practice-row">
	<h2 id="pp-h"><a href="/practice" data-testid="pv-all">{t('Help Others')} ›</a></h2>
	{#if posts === null}
		<div class="row" role="status" aria-busy="true"><span class="sr">{t('Loading...')}</span><span class="sk" aria-hidden="true"></span><span class="sk" aria-hidden="true"></span></div>
	{:else if posts.length === 0}
		<p class="muted" data-testid="pv-empty">{failed ? t('Practice posts are unavailable right now.') : t('No practice posts to show right now.')}</p>
	{:else}
		<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
		<ul class="row" tabindex="0" aria-labelledby="pp-h" data-testid="pv-list">
			{#each posts as p (p.id)}
				<li class="card" data-testid="pv-post">
					<div class="by"><Avatar name={p.displayName} src={p.userPhotoUrl} size={32} /><b>{p.displayName}</b><span class="when">{timeAgo(p.createdAt)}</span></div>
					<p class="text">{p.textContent.trim() || (p.audioUrl ? t('Listen to this learner’s recording.') : t('Shared a practice post.'))}</p>
					<div class="foot">
						{#if p.audioUrl}<audio controls preload="none" src={p.audioUrl} aria-label={t('Voice note')}></audio>{/if}
						<span class="count"><Icon name="comment" size={15} /> {p.correctionCount}<span class="sr"> {t('{count} Corrections', { count: p.correctionCount })}</span></span>
					</div>
				</li>
			{/each}
		</ul>
	{/if}
</section>

<style>
	.sec {
		display: grid;
		gap: var(--space-2);
	}
	h2,
	p {
		margin: 0;
	}
	h2 {
		font-size: 1.15rem;
	}
	h2 a {
		color: inherit;
		text-decoration: none;
	}
	.muted {
		color: var(--c-muted);
	}
	.row {
		display: grid;
		grid-auto-flow: column;
		grid-auto-columns: min(21rem, 80%);
		gap: var(--space-2);
		margin: 0;
		padding: 0 0 var(--space-1);
		overflow-x: auto;
		list-style: none;
	}
	.card {
		display: grid;
		grid-template-rows: auto 1fr auto;
		gap: var(--space-2);
		padding: var(--space-3);
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
	}
	.by {
		display: flex;
		gap: var(--space-2);
		align-items: center;
	}
	.by b {
		flex: 1;
		min-inline-size: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.when,
	.count {
		font-size: 0.75rem;
		color: var(--c-muted);
	}
	.text {
		display: -webkit-box;
		-webkit-line-clamp: 3;
		line-clamp: 3;
		-webkit-box-orient: vertical;
		overflow: hidden;
		line-height: 1.35;
	}
	.foot {
		display: flex;
		gap: var(--space-2);
		align-items: center;
		justify-content: space-between;
	}
	audio {
		flex: 1;
		min-inline-size: 0;
		block-size: 2rem;
	}
	.count {
		display: inline-flex;
		gap: 0.25rem;
		align-items: center;
		margin-inline-start: auto;
	}
	.sr {
		position: absolute;
		inline-size: 1px;
		block-size: 1px;
		overflow: hidden;
		clip-path: inset(50%);
	}
	.sk {
		display: block;
		block-size: 10rem;
		background: var(--c-surface-subtle);
		border-radius: var(--radius);
	}
</style>
