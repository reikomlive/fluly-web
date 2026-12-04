<script lang="ts">
	// The Today card (TodayPlanCard): the plan's current step with one big action. Lesson, then speaking, then the vocabulary
	// review, then "Daily plan complete". A lesson that was started comes first; the day's pick is pinned per learner (same
	// preference key as the Flutter app). Guests get the lesson step only.
	import { cardImage, type LessonCard } from '$lib/domain/card';
	import { loadResume, resumeKey } from '$lib/domain/guest';
	import { getLangCode } from '$lib/domain/language';
	import type { InterestProfile } from '$lib/domain/recommendation';
	import { DEFAULT_DAILY_LIMIT, MAX_DAILY_LIMIT, MIN_DAILY_LIMIT } from '$lib/domain/srs';
	import { TODAY_PLAN_STEPS, isSuitableLesson, learnerSignature, pinKey, recommendationSignature, recommendedLesson, todayPlanUser, todayPlanView } from '$lib/domain/today-plan';
	import type { VocabularyItem } from '$lib/domain/vocabulary';
	import { i18n } from '$lib/state/i18n.svelte';
	import { session } from '$lib/state/session.svelte';
	import { browserPrefs } from '$lib/storage/prefs';
	import type { Learner } from './learner.svelte';

	let { learner, ranked, cards, catalogReady = true, vocab, interest, seen, onchoose }: { learner: Learner; ranked: LessonCard[]; cards: LessonCard[]; /** every card of the language is in `cards` (all.json arrived); false while it is still loading */ catalogReady?: boolean; vocab: ReadonlyMap<string, VocabularyItem>; interest?: InterestProfile; seen?: ReadonlySet<string>; onchoose?: (id: string | null) => void } = $props();
	const t = i18n.t;
	const prefs = browserPrefs();
	const guest = $derived(!learner.signedIn);
	const uid = $derived(learner.uid ?? 'guest');
	const language = $derived(getLangCode(learner.language));

	// The review limit of the vocabulary screen (VocabularyReviewPreferences)
	const reviewLimit = $derived.by(() => {
		const stored = prefs.getInt('vocabulary_review_daily_limit_v2');
		return stored === null ? DEFAULT_DAILY_LIMIT : Math.min(MAX_DAILY_LIMIT, Math.max(MIN_DAILY_LIMIT, stored));
	});

	// TodayPlanStore: one pick per learner state and day, kept in the shared preference key.
	const pick = $derived.by(() => {
		const day = new Date();
		const signature = recommendationSignature({
			learner: learnerSignature({ language: learner.language, levels: learner.rec.languageLevels, vocabulary: vocab.values(), topics: learner.rec.topics, learningGoal: learner.rec.learningGoal }),
			interest,
			seen
		});
		const key = pinKey(uid, learner.language, signature, day);
		const storedId = prefs.getString(key);
		const stored = storedId ? (cards.find((c) => c.id === storedId) ?? null) : null;
		const suitable = stored !== null && isSuitableLesson({ card: stored, language: learner.language, user: learner.rec, vocab });
		const chosen = suitable ? stored : recommendedLesson(ranked, learner.language);
		return { key, storedId, chosen };
	});
	$effect(() => {
		const { key, storedId, chosen } = pick;
		// Pinned only once every candidate is known: a pick made from the pool alone must not replace a better stored one.
		if (catalogReady && chosen && chosen.id !== storedId) prefs.setString(key, chosen.id);
	});

	const resumeId = $derived(loadResume(prefs, resumeKey(uid, language))?.lessonId ?? null);
	const resumeCard = $derived(resumeId ? (cards.find((c) => c.id === resumeId && getLangCode(c.language) === language) ?? null) : null);
	// A started lesson that is not in `cards` yet (all.json still loading) keeps its place: no other lesson is offered in its stead
	// and the button already reads "Continue lesson". Once the catalog is in and the id is not there (an own or Firestore lesson), the day's pick stands.
	const lesson = $derived(resumeCard ?? (resumeId && !catalogReady ? null : pick.chosen));
	$effect(() => onchoose?.(lesson?.id ?? resumeId));

	const view = $derived(
		todayPlanView({ guest, user: todayPlanUser(learner.language, session.profile?.doc ?? {}), vocabulary: vocab.values(), reviewLimit, lesson, resumeId })
	);
	const target = $derived(
		view.action === 'speaking' ? `/lesson/${encodeURIComponent(lesson?.id ?? '')}?speak=single` : view.action === 'review' ? '/vocabulary' : view.action === 'explore' ? '/home/browse' : `/lesson/${encodeURIComponent(lesson?.id ?? resumeId ?? '')}`
	);
	const label = $derived(
		view.action === 'speaking'
			? t('Practice speaking')
			: view.action === 'review'
				? t('Review {count} words', { count: view.reviewCount })
				: view.action === 'explore'
					? t('Explore lessons')
					: view.resume
						? t('Continue lesson')
						: t('Start lesson')
	);
	const shown = $derived(view.action === 'review' ? null : lesson);
	const minutes = $derived(shown?.durationSeconds ? Math.ceil(shown.durationSeconds / 60) : 0);
	const details = $derived([shown?.difficulty.trim() ?? '', minutes > 0 ? t('{count} min', { count: minutes }) : ''].filter(Boolean).join(' · '));
	const image = $derived(shown ? cardImage(shown) : null);
	// [id, label, done]
	const steps = $derived([
		['lesson', 'Lesson', view.progress.lessonCompleted],
		['speaking', 'Speaking', view.progress.speakingCompleted],
		['vocabulary', 'Vocabulary', view.progress.vocabularyCompleted]
	] as const);
</script>

<section class="plan" class:finished={view.finished} aria-labelledby="plan-h" data-testid="today-plan" data-step={view.step} data-action={view.action}>
	<div class="top">
		<h2 id="plan-h" data-testid="plan-title">{view.finished ? t('Daily plan complete — great work!') : t('Today')}</h2>
		{#if !guest}
			<ol class="steps" aria-label={t('{count} of {total} steps done', { count: view.progress.completedSteps, total: TODAY_PLAN_STEPS })} data-testid="plan-steps">
				{#each steps as [id, name, done] (id)}
					<li class:done class:now={id === view.step && !view.finished} aria-current={id === view.step && !view.finished ? 'step' : undefined} data-testid={`plan-step-${id}`} data-done={done}>
						{#if done}<svg viewBox="0 0 24 24" role="img" aria-label={t('Done')}><path d="m5.5 12.5 4.2 4.2L18.5 8" /></svg>{/if}
						<span>{t(name)}</span>
					</li>
				{/each}
			</ol>
		{/if}
	</div>

	{#if shown}
		<div class="lesson" data-testid="plan-lesson">
			{#if image}<img src={image} alt="" loading="lazy" decoding="async" width="96" height="96" />{/if}
			<div>
				<p class="name">{shown.title}</p>
				{#if details}<p class="meta">{details}</p>{/if}
			</div>
		</div>
	{/if}

	<div class="actions">
		<a class="cta" href={target} data-testid="plan-cta">
			<span>{label}</span>
			{#if view.action === 'speaking'}
				<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zm7 8a7 7 0 0 1-14 0m7 7v3" /></svg>
			{:else if view.action === 'review'}
				<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.64-6.36L21 8M21 3v5h-5" /></svg>
			{:else}
				<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14m-6-6 6 6-6 6" /></svg>
			{/if}
		</a>
		{#if view.action === 'speaking' && view.reviewCount > 0}
			<a class="alt" href="/vocabulary" data-testid="plan-review">{t('Review')}</a>
		{/if}
	</div>
</section>

<style>
	.plan {
		position: relative;
		display: grid;
		align-content: space-between;
		gap: var(--space-4);
		padding: var(--space-4);
		overflow: hidden;
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius-lg);
		box-shadow: var(--c-shadow);
	}
	.plan::before {
		content: '';
		position: absolute;
		inset-inline: 0;
		inset-block-start: 0;
		block-size: 0.25rem;
		background: var(--c-accent-grad);
	}
	.plan.finished::before {
		background: linear-gradient(90deg, #168469, #68ddbb);
	}
	.top {
		display: grid;
		gap: var(--space-3);
	}
	h2 {
		margin: 0;
		font-size: 1.25rem;
		letter-spacing: -0.02em;
	}
	.steps {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.steps li {
		display: inline-flex;
		align-items: center;
		gap: var(--space-1);
		padding: 0.2rem var(--space-3);
		color: var(--c-muted);
		font-size: 0.8125rem;
		font-weight: 600;
		background: var(--c-surface-subtle);
		border: 1px solid transparent;
		border-radius: 999px;
		transition:
			background var(--duration-base) var(--ease-out),
			color var(--duration-base) var(--ease-out);
	}
	.steps li.now {
		color: var(--c-accent);
		background: var(--c-accent-soft);
		border-color: var(--c-border-strong);
	}
	.steps li.done {
		color: #168469;
		background: rgb(22 132 105 / 0.12);
	}
	
	:global(:root[data-theme='dark']) .steps li.done {
		color: #68ddbb;
		background: rgb(104 221 187 / 0.14);
	}
	.steps svg {
		inline-size: 0.95rem;
		fill: none;
		stroke: currentColor;
		stroke-width: 3;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	.lesson {
		display: flex;
		gap: var(--space-3);
		align-items: center;
		min-inline-size: 0;
	}
	.lesson img {
		flex: none;
		inline-size: 4.5rem;
		block-size: 4.5rem;
		object-fit: cover;
		border-radius: var(--radius);
		background: var(--c-surface-subtle);
	}
	.name {
		margin: 0;
		font-size: 1.0625rem;
		font-weight: 700;
		overflow-wrap: anywhere;
	}
	.meta {
		margin: var(--space-1) 0 0;
		color: var(--c-muted);
		font-size: 0.875rem;
	}
	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-3);
		align-items: center;
	}
	.cta {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: var(--space-2);
		min-block-size: 3rem;
		padding-inline: var(--space-6);
		color: var(--c-accent-text);
		font-weight: 700;
		text-decoration: none;
		background: var(--c-accent-grad);
		border-radius: var(--radius);
		box-shadow: var(--c-glow);
		transition:
			transform var(--duration-fast) var(--ease-out),
			box-shadow var(--duration-base) var(--ease-out),
			filter var(--duration-fast) var(--ease-out);
	}
	.cta:hover {
		transform: translateY(-1px);
		box-shadow: var(--c-shadow-hover);
		filter: brightness(1.06);
	}
	.cta:active {
		transform: scale(0.98);
	}
	.cta svg {
		inline-size: 1.25rem;
		fill: none;
		stroke: currentColor;
		stroke-width: 2.2;
		stroke-linecap: round;
		stroke-linejoin: round;
		transition: transform var(--duration-base) var(--ease-out);
	}
	.cta:hover svg {
		transform: translateX(3px);
	}
	:global([dir='rtl']) .cta svg {
		scale: -1 1;
	}
	.alt {
		padding: var(--space-2) var(--space-3);
		color: var(--c-link);
		font-weight: 600;
		border-radius: var(--radius);
	}
	.alt:hover {
		background: var(--c-accent-soft);
	}
	.cta:focus-visible,
	.alt:focus-visible {
		outline: 2px solid var(--c-focus);
		outline-offset: 2px;
	}
	@media (prefers-reduced-motion: reduce) {
		.cta,
		.cta svg,
		.steps li {
			transition: none;
		}
		.cta:hover,
		.cta:hover svg {
			transform: none;
		}
	}
</style>
