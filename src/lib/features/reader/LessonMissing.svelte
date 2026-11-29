<script lang="ts">
	// "Not found" for a lesson id (noindex). A signed-in user may still own the lesson at users/{uid}/lessons/{id}: that is
	// tried once the session resolves, and the lesson is rendered in place.
	import { onMount } from 'svelte';
	import { getBackend } from '$lib/firebase/backend';
	import { parseLesson } from '$lib/domain/lesson';
	import { toLessonView, type LessonView } from '$lib/domain/lesson-view';
	import LessonArticle from './LessonArticle.svelte';
	import LessonReader from './LessonReader.svelte';
	import { session } from '$lib/state/session.svelte';

	let { id, message = 'This lesson was not found.' }: { id: string; message?: string } = $props();
	let own = $state<LessonView | null>(null);
	let checked = $state(false);
	let active = $state(-1);

	onMount(async () => {
		try {
			session.startOnIdle();
			await session.start();
			await session.whenResolved();
			const uid = session.user?.uid;
			if (uid) {
				const raw = await (await getBackend()).getOwnLesson(uid, id);
				if (raw) own = toLessonView(parseLesson(raw, id));
			}
		} finally {
			checked = true;
		}
	});
</script>

<svelte:head>
	<title>{own ? `${own.title} | Fluly` : 'Lesson not found | Fluly'}</title>
	<meta name="robots" content="noindex" />
</svelte:head>

{#if own}
	<LessonArticle view={own} activeIndex={active} />
	<LessonReader view={own} onActive={(i) => (active = i)} />
{:else}
	<section class="lesson-state" data-testid="lesson-missing">
		<h1>Lesson not found</h1>
		<p>{message}</p>
		{#if !checked}<p class="muted">Checking your own lessons...</p>{/if}
		<p><a href="/" data-sveltekit-reload>Go to Fluly</a></p>
	</section>
{/if}

<style>
	.lesson-state {
		max-inline-size: var(--measure);
		margin-inline: auto;
		padding: var(--space-8) var(--space-4);
	}
	.muted {
		color: var(--c-muted);
	}
</style>
