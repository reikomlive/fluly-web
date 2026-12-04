<script lang="ts">
	// The AI explanation of a word card (AiWordExplianer + the card's AI tab): Meaning, Examples, Memory Tip. Loaded the first time "Explain with AI"
	// is pressed, so the word card itself carries none of it. Saved explanations cost nothing; a free person gets 5 new ones a day.
	import { explainKey, parseExplanation, saveExplanation, savedExplanation, takeFreeExplanation } from '$lib/domain/explain';
	import { localDateKey } from '$lib/domain/usage';
	import { i18n } from '$lib/state/i18n.svelte';
	import { session } from '$lib/state/session.svelte';
	import { browserPrefs } from '$lib/storage/prefs';
	import { WebToolsError, webTools } from '../web-tools/web-tools';

	let { text, target, native }: { text: string; target: string; native: string } = $props();
	const t = i18n.t;
	const sessionCache = new Map<string, string>();
	let phase = $state<'loading' | 'done' | 'limit' | 'error'>('loading');
	let answer = $state('');

	$effect(() => {
		const word = text;
		const key = explainKey(word, target, native);
		let live = true;
		void (async () => {
			phase = 'loading';
			const prefs = browserPrefs();
			const kept = sessionCache.get(key) ?? savedExplanation(prefs, key);
			if (kept) {
				answer = kept;
				phase = 'done';
				return;
			}
			if (session.profile?.isPremium !== true && !takeFreeExplanation(prefs, localDateKey())) {
				if (live) phase = 'limit';
				return;
			}
			try {
				const r = parseExplanation(await webTools('explain-word', { text: word, targetLanguage: target, nativeLanguage: native }));
				if (!live) return;
				if (r.kind !== 'text') {
					phase = 'error';
					return;
				}
				sessionCache.set(key, r.text);
				saveExplanation(prefs, key, r.text);
				answer = r.text;
				phase = 'done';
			} catch (e) {
				if (live) phase = e instanceof WebToolsError && (e.code === 'free-limit' || e.code === 'limit') ? 'limit' : 'error';
			}
		})();
		return () => (live = false);
	});
</script>

<div class="explain" aria-live="polite" aria-busy={phase === 'loading'} data-testid="explain">
	{#if phase === 'loading'}
		<span class="skeleton" aria-hidden="true"></span>
		<span class="visually-hidden">{t('Explaining...')}</span>
	{:else if phase === 'done'}
		<p class="text" data-testid="explain-text">{answer}</p>
	{:else if phase === 'limit'}
		<p data-testid="explain-limit">{t("You've used your 5 free AI explanations for today.")} <a href="/premium" data-testid="explain-upgrade">{t('Upgrade')}</a></p>
	{:else}
		<p role="alert" data-testid="explain-error">{t('The explanation service is temporarily unavailable. Please try again in a moment.')}</p>
	{/if}
</div>

<style>
	.explain {
		margin-block: var(--space-2);
		padding: var(--space-2) var(--space-3);
		font-size: 0.875rem;
		background: var(--c-surface-subtle);
		border-radius: var(--radius);
		max-block-size: 30dvh;
		overflow-y: auto;
	}
	.explain p {
		margin: 0;
	}
	.text {
		white-space: pre-line;
	}
	a {
		font-weight: 700;
		color: var(--c-accent);
	}
	.skeleton {
		display: block;
		inline-size: 70%;
		block-size: 1rem;
		border-radius: var(--radius);
		background: var(--c-border-strong);
		animation: pulse 1.2s ease-in-out infinite;
	}
	@keyframes pulse {
		50% {
			opacity: 0.4;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.skeleton {
			animation: none;
		}
	}
</style>
