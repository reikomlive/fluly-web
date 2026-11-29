<script lang="ts">
	import AppTabs from '$lib/features/home/AppTabs.svelte';
	import VocabularyView from '$lib/features/vocab/VocabularyView.svelte';

	// ReviewSessionView._showFinalSessionResults: StreakTracker.record(flashcardReview, sessionStartedAt, sessionTimeZoneId, xpEarned: total)
	async function recordStreak(a: { startedAt: Date; xp: number; timeZoneId: string }) {
		const { currentStreakUser, getStreakTracker } = await import('$lib/features/streak');
		const user = currentStreakUser();
		if (user) await getStreakTracker().record(user, 'flashcardReview', { sessionStartedAt: a.startedAt, sessionTimeZoneId: a.timeZoneId, xpEarned: a.xp });
	}
</script>

<svelte:head>
	<title>Vocabulary | Fluly</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<AppTabs current="review" />
<VocabularyView onSessionComplete={recordStreak} />
