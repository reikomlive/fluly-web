<script lang="ts">
	// 404 (noindex) for unknown ids. In the browser, a signed-in user may still own this lesson at
	// users/{uid}/lessons/{id}: try that once the session resolves and render it in place.
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { getBackend } from '$lib/firebase/backend';
	import { parseLesson } from '$lib/domain/lesson';
	import { toLessonView, type LessonView } from '$lib/domain/lesson-view';
	import LessonArticle from '$lib/features/reader/LessonArticle.svelte';
	import LessonReader from '$lib/features/reader/LessonReader.svelte';
	import { session } from '$lib/state/session.svelte';

	let own = $state<LessonView | null>(null);
	let checked = $state(false);
	let active = $state(-1);

	onMount(async () => {
		if (page.status !== 404) return;
		session.startOnIdle();
		await session.start();
		await session.whenResolved();
		const uid = session.user?.uid;
		if (uid) {
			const raw = await (await getBackend()).getOwnLesson(uid, page.params.id ?? '');
			if (raw) own = toLessonView(parseLesson(raw, page.params.id ?? ''));
		}
		checked = true;
	});
</script>

<svelte:head>
	<title>{own ? `${own.title} | Fluly` : `${page.status} | Fluly`}</title>
	<meta name="robots" content="noindex" />
</svelte:head>

{#if own}
	<LessonArticle view={own} activeIndex={active} />
	<LessonReader view={own} onActive={(i) => (active = i)} />
{:else}
	<section class="err">
		<h1>{page.status === 404 ? 'Lesson not found' : 'Something went wrong'}</h1>
		<p>{page.error?.message}</p>
		{#if page.status === 404 && !checked}<p class="muted">Checking your own lessons...</p>{/if}
		<p><a href="/" data-sveltekit-reload>Go to Fluly</a></p>
	</section>
{/if}

<style>
	.err {
		max-inline-size: var(--measure);
		margin-inline: auto;
		padding: var(--space-8) var(--space-4);
	}
	.muted {
		color: var(--c-muted);
	}
</style>
