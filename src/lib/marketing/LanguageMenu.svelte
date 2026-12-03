<script lang="ts">
	// "Read in": the languages a blog page exists in, folded into one button (a native <details>, so it works without JS on
	// the prerendered marketing pages). Each link carries hreflang and lang so search engines and screen readers read it right.
	let { items, current, label, testid }: { items: Array<{ code: string; name: string; href: string }>; current: string; label: string; testid: string } = $props();
	const here = $derived(items.find((i) => i.code === current));
</script>

<details class="lang-menu" data-testid={testid}>
	<summary aria-label="{label}: {here?.name ?? current}">
		<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" /></svg>
		<span class="label">{label}:</span>
		<span lang={current}>{here?.name ?? current}</span>
		<svg class="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
	</summary>
	<ul>
		{#each items as i (i.code)}
			<li><a href={i.href} hreflang={i.code} lang={i.code} aria-current={i.code === current ? 'true' : undefined}>{i.name}</a></li>
		{/each}
	</ul>
</details>

<style>
	.lang-menu {
		position: relative;
		display: inline-block;
		margin-top: 1.5rem;
		font-size: 0.9rem;
	}
	summary {
		display: inline-flex;
		gap: 0.45rem;
		align-items: center;
		padding: 0.45rem 0.9rem;
		color: var(--m-text);
		list-style: none;
		cursor: pointer;
		border: 1px solid rgb(var(--m-ink) / 0.16);
		border-radius: 999px;
	}
	summary::-webkit-details-marker {
		display: none;
	}
	summary:hover,
	.lang-menu[open] summary {
		border-color: var(--color-light-purple);
	}
	summary:focus-visible,
	a:focus-visible {
		outline: 2px solid var(--color-brand-gold);
		outline-offset: 2px;
	}
	.label {
		color: var(--m-muted);
	}
	svg {
		inline-size: 1rem;
		block-size: 1rem;
		fill: none;
		stroke: currentColor;
		stroke-width: 2;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	.lang-menu[open] .chev {
		transform: rotate(180deg);
	}
	ul {
		position: absolute;
		z-index: 20;
		inset-block-start: calc(100% + 0.4rem);
		inset-inline-start: 0;
		display: grid;
		grid-template-columns: repeat(3, minmax(8.5rem, 1fr));
		gap: 0.15rem;
		inline-size: max-content;
		max-inline-size: min(30rem, calc(100vw - 2rem));
		margin: 0;
		padding: 0.5rem;
		list-style: none;
		background: var(--m-bg-raised);
		border: 1px solid rgb(var(--m-ink) / 0.12);
		border-radius: 14px;
		box-shadow: 0 16px 40px rgba(0, 0, 0, 0.45);
	}
	li {
		margin: 0;
	}
	a {
		display: block;
		padding: 0.4rem 0.6rem;
		color: var(--m-text);
		white-space: nowrap;
		border-radius: 8px;
	}
	a:hover {
		background: rgb(var(--m-ink) / 0.07);
	}
	a[aria-current='true'] {
		color: var(--m-heading);
		background: rgba(124, 92, 255, 0.3);
	}
	@media (max-width: 600px) {
		ul {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
	}
</style>
