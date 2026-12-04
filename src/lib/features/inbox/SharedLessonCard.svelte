<script lang="ts">
	// LessonPreviewCard: a lesson link inside a message becomes a card (title, type, level, language, View Lesson, Share).
	// The share button is ShareInInboxBottomSheet: send the link to one of the recent conversations, copy it, or hand it to another app.
	import { cardImage, toCard } from '$lib/domain/card';
	import type { Conversation } from '$lib/domain/chat';
	import { parseLesson } from '$lib/domain/lesson';
	import { getBackend } from '$lib/firebase/backend';
	import { i18n } from '$lib/state/i18n.svelte';
	import Button from '$lib/ui/Button.svelte';
	import Modal from '$lib/ui/Modal.svelte';
	import LessonShareBody from './LessonShareBody.svelte';

	let { lessonId, conversations = [] }: { lessonId: string; conversations?: Conversation[] } = $props();
	const t = i18n.t;
	type Loaded = { title: string; type: string; difficulty: string; language: string; image: string | null } | 'missing' | 'failed' | null;
	let lesson = $state<Loaded>(null);
	let sharing = $state(false);
	let root: HTMLElement | undefined;
	// the dialog is unmounted by {#if}: focus goes back to the Share button by hand
	function closeShare() {
		sharing = false;
		queueMicrotask(() => root?.querySelector<HTMLElement>('[data-testid="shared-lesson-share"]')?.focus());
	}

	$effect(() => {
		const id = lessonId;
		lesson = null;
		let off = false;
		void getBackend()
			.then((b) => b.getSharedLesson(id))
			.then((doc) => {
				if (off) return;
				if (!doc) return void (lesson = 'missing');
				const l = parseLesson(doc.data, doc.id);
				lesson = { title: l.title, type: l.type, difficulty: l.difficulty, language: l.language, image: cardImage(toCard(l, String(doc.data.userId ?? ''))) };
			})
			.catch(() => !off && (lesson = 'failed'));
		return () => (off = true);
	});

</script>

<div class="lc" data-testid="shared-lesson" bind:this={root}>
	{#if lesson === null}
		<p class="muted" role="status">{t('Loading...')}</p>
	{:else if lesson === 'missing' || lesson === 'failed'}
		<p class="err" data-testid="shared-lesson-error">{lesson === 'missing' ? t('Lesson not found') : t('Failed to load')}</p>
	{:else}
		{#if lesson.image}<img src={lesson.image} alt="" width="160" height="90" loading="lazy" />{/if}
		<b data-testid="shared-lesson-title">{lesson.title}</b>
		<span class="chips">
			{#if lesson.type === 'video'}<span>{t('Video')}</span>{/if}
			{#if lesson.difficulty}<span>{lesson.difficulty}</span>{/if}
			{#if lesson.language}<span>{lesson.language.toUpperCase()}</span>{/if}
		</span>
		<span class="row">
			<a class="btn" href={`/lesson/${encodeURIComponent(lessonId)}`} data-testid="shared-lesson-open">{t('View Lesson')}</a>
			<Button variant="quiet" onclick={() => (sharing = true)} data-testid="shared-lesson-share">{t('Share')}</Button>
		</span>
	{/if}
</div>

{#if sharing && typeof lesson === 'object' && lesson}
	<Modal title={t('Share')} onclose={closeShare} testid="share-dialog">
		<LessonShareBody {lessonId} title={lesson.title} {conversations} onclose={closeShare} />
	</Modal>
{/if}

<style>
	.lc {
		display: grid;
		gap: var(--space-1);
		margin-block-start: var(--space-2);
		padding: var(--space-2);
		color: var(--c-text);
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
	}
	img {
		inline-size: 100%;
		max-inline-size: 10rem;
		block-size: auto;
		border-radius: var(--radius);
	}
	.muted {
		color: var(--c-muted);
	}
	.err {
		color: var(--c-error);
	}
	.chips,
	.row {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		align-items: center;
		font-size: 0.8125rem;
	}
</style>
