<script lang="ts">
	// "Practise it now" under a blog post: real catalog lessons that apply what the article teaches (frontmatter `lessons`,
	// checked at build time), a live speaking room, and for the spaced-repetition post the flashcard review.
	// Links into the app load a full document (the app has its own layout and shell).
	import type { BlogLesson } from '$lib/server/content';
	import { blogText, type BlogStringKey } from '$lib/blog-i18n';

	let { lessons, review = false, locale = 'en' }: { lessons: BlogLesson[]; review?: boolean; locale?: string } = $props();
	const bt = (k: BlogStringKey, vars?: Record<string, string | number>) => blogText(locale, k, vars);
	const KIND = { video: 'kindVideo', audio: 'kindAudio', text: 'kindText' } as const;
	// Language names in the reader's language (Spanish, Español, Espagnol...).
	const names = $derived(new Intl.DisplayNames([locale], { type: 'language' }));
	const langName = (code: string, fallback: string) => {
		try {
			const n = names.of(code);
			return n ? n[0].toLocaleUpperCase(locale) + n.slice(1) : fallback;
		} catch {
			return fallback;
		}
	};
</script>

<section class="practice" id="practice" aria-labelledby="practice-h" data-testid="article-practice">
	<div class="head">
		<p class="eyebrow">{bt('practiceEyebrow')}</p>
		<h2 id="practice-h">{bt('practiceHeading')}</h2>
		<p class="lead">{bt('practiceLead')}</p>
	</div>

	<ul class="lessons" role="list">
		{#each lessons as l (l.id)}
			<li>
				<a class="lesson" href="/lesson/{encodeURIComponent(l.id)}" data-sveltekit-reload data-testid="article-lesson">
					<span class="thumb">
						{#if l.image}<img src={l.image} alt="" loading="lazy" decoding="async" width="320" height="180" referrerpolicy="no-referrer" />{/if}
						<span class="kind">{bt(KIND[l.kind])}{#if l.minutes}{` · ${bt('minutes', { n: l.minutes })}`}{/if}</span>
					</span>
					<span class="body">
						<span class="meta"><span class="lang">{langName(l.language, l.languageName)}</span><span class="lvl">{l.level}</span></span>
						<span class="title">{l.title}</span>
						<span class="go">{bt('startLesson')} <span class="dir-arrow" aria-hidden="true">&rarr;</span></span>
					</span>
				</a>
			</li>
		{/each}
	</ul>

	<div class="actions">
		<a class="action live" href="/speak" data-sveltekit-reload data-testid="article-live">
			<span class="ai" aria-hidden="true"
				><svg viewBox="0 0 24 24"><path d="M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3z" /><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" /></svg></span
			>
			<span class="at">
				<strong>{bt('liveTitle')} <span class="dot" aria-hidden="true"></span></strong>
				<span>{bt('liveText')}</span>
			</span>
			<span class="arrow dir-arrow" aria-hidden="true">&rarr;</span>
		</a>
		{#if review}
			<a class="action" href="/vocabulary" data-sveltekit-reload data-testid="article-review">
				<span class="ai" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M20 12a8 8 0 1 1-2.3-5.6M20 4v4h-4" /></svg></span>
				<span class="at">
					<strong>{bt('reviewTitle')}</strong>
					<span>{bt('reviewText')}</span>
				</span>
				<span class="arrow dir-arrow" aria-hidden="true">&rarr;</span>
			</a>
		{:else}
			<a class="action" href="/home/browse" data-sveltekit-reload data-testid="article-browse">
				<span class="ai" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M4 5h16M4 12h16M4 19h10" /></svg></span>
				<span class="at">
					<strong>{bt('browseTitle')}</strong>
					<span>{bt('browseText')}</span>
				</span>
				<span class="arrow dir-arrow" aria-hidden="true">&rarr;</span>
			</a>
		{/if}
	</div>
</section>

<style>
	.practice {
		margin: 4rem 0 2rem;
		padding: 2rem;
		background: linear-gradient(160deg, rgba(124, 92, 255, 0.14), rgb(var(--m-panel) / 0.6));
		border: 1px solid rgb(var(--m-ink) / 0.08);
		border-radius: 20px;
	}
	.eyebrow {
		margin: 0 0 0.35rem;
		font-size: 0.8rem;
		font-weight: 700;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: var(--color-brand-gold);
	}
	.practice h2 {
		margin: 0;
		font-size: 1.75rem;
		color: var(--m-heading);
	}
	.lead {
		margin: 0.5rem 0 0;
		color: var(--m-text);
		font-size: 1rem;
	}
	.lessons {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(14rem, 1fr));
		gap: 1rem;
		margin: 1.5rem 0 0;
		padding: 0;
		list-style: none;
	}
	.lessons li {
		margin: 0;
	}
	.lesson {
		display: flex;
		flex-direction: column;
		block-size: 100%;
		overflow: hidden;
		color: inherit;
		text-decoration: none;
		background: var(--m-bg-raised);
		border: 1px solid rgb(var(--m-ink) / 0.06);
		border-radius: 14px;
		transition: transform 0.2s ease,
			border-color 0.2s ease;
	}
	.lesson:hover {
		transform: translateY(-3px);
		border-color: var(--color-light-purple);
	}
	.lesson:focus-visible,
	.action:focus-visible {
		outline: 2px solid var(--color-brand-gold);
		outline-offset: 2px;
	}
	.thumb {
		position: relative;
		display: block;
		flex: none;
		overflow: hidden;
		aspect-ratio: 16 / 9;
		background: linear-gradient(135deg, var(--color-brand-purple), var(--color-light-purple));
	}
	.thumb img {
		position: absolute;
		inset: 0;
		inline-size: 100%;
		block-size: 100%;
		margin: 0;
		object-fit: cover;
		border: 0;
		border-radius: 0;
	}
	.kind {
		position: absolute;
		inset-block-end: 0.5rem;
		inset-inline-start: 0.5rem;
		padding: 0.15rem 0.5rem;
		font-size: 0.75rem;
		font-weight: 700;
		color: #fff; /* on the picture: white on a dark tag in both themes */
		background: rgba(10, 9, 30, 0.78);
		border-radius: 999px;
	}
	.body {
		display: flex;
		flex: 1;
		flex-direction: column;
		gap: 0.4rem;
		padding: 0.85rem 1rem 1rem;
	}
	.meta {
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem;
		font-size: 0.75rem;
		font-weight: 700;
	}
	.lang {
		color: var(--color-brand-gold);
	}
	.lvl {
		padding: 0 0.45rem;
		color: var(--m-text);
		background: rgb(var(--m-ink) / 0.08);
		border-radius: 999px;
	}
	.title {
		display: -webkit-box;
		overflow: hidden;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		font-size: 0.95rem;
		font-weight: 600;
		line-height: 1.35;
		color: var(--m-heading);
	}
	.go {
		margin-block-start: auto;
		padding-block-start: 0.3rem;
		font-size: 0.85rem;
		font-weight: 700;
		color: var(--color-light-purple);
	}
	.actions {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(16rem, 1fr));
		gap: 1rem;
		margin-block-start: 1rem;
	}
	.action {
		display: flex;
		gap: 0.9rem;
		align-items: center;
		padding: 1rem 1.1rem;
		color: var(--m-text);
		text-decoration: none;
		background: rgb(var(--m-ink) / 0.04);
		border: 1px solid rgb(var(--m-ink) / 0.08);
		border-radius: 14px;
		transition: border-color 0.2s ease;
	}
	.action:hover {
		border-color: var(--color-light-purple);
	}
	.action.live {
		background: linear-gradient(120deg, rgba(124, 92, 255, 0.28), rgba(124, 92, 255, 0.08));
	}
	.ai {
		display: grid;
		flex: none;
		place-items: center;
		inline-size: 2.75rem;
		block-size: 2.75rem;
		color: #fff;
		background: var(--color-brand-purple);
		border-radius: 50%;
	}
	.ai svg {
		inline-size: 1.3rem;
		block-size: 1.3rem;
		fill: none;
		stroke: currentColor;
		stroke-width: 2;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	.at {
		display: grid;
		flex: 1;
		gap: 0.15rem;
		font-size: 0.875rem;
		line-height: 1.4;
	}
	.at strong {
		display: inline-flex;
		gap: 0.45rem;
		align-items: center;
		font-size: 1rem;
		color: var(--m-heading);
	}
	.dot {
		inline-size: 0.5rem;
		block-size: 0.5rem;
		background: #22c55e;
		border-radius: 50%;
		box-shadow: 0 0 0 0 rgba(34, 197, 94, 0.6);
		animation: pulse 2s ease-out infinite;
	}
	@keyframes pulse {
		70% {
			box-shadow: 0 0 0 0.5rem rgba(34, 197, 94, 0);
		}
		100% {
			box-shadow: 0 0 0 0 rgba(34, 197, 94, 0);
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.dot {
			animation: none;
		}
		.lesson {
			transition: none;
		}
	}
	.arrow {
		flex: none;
		font-size: 1.2rem;
		color: var(--color-light-purple);
	}
	/* Phones: compact rows (thumbnail beside the text), so four lessons do not fill several screens. */
	@media (max-width: 600px) {
		.practice {
			padding: 1.25rem;
		}
		.lessons {
			grid-template-columns: 1fr;
			gap: 0.75rem;
		}
		.lesson {
			flex-direction: row;
		}
		.thumb {
			inline-size: 7.5rem;
			aspect-ratio: auto;
			min-block-size: 5.5rem;
		}
		.kind {
			inset-block-end: 0.35rem;
			inset-inline-start: 0.35rem;
			font-size: 0.7rem;
		}
		.body {
			padding: 0.65rem 0.8rem;
			gap: 0.25rem;
		}
		.title {
			font-size: 0.9rem;
		}
		.go {
			font-size: 0.8rem;
		}
		.practice h2 {
			font-size: 1.4rem;
		}
	}
</style>
