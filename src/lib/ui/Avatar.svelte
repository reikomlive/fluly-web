<script lang="ts">
	// A round profile picture, or the person's initials on a colour picked from their name when there is no picture (or it fails to load).
	let { name = '', src = null, size = 40 }: { name?: string; src?: string | null; size?: number } = $props();
	let broken = $state(false);
	$effect(() => {
		void src;
		broken = false;
	});

	const initials = $derived(
		(name.trim() || '?')
			.split(/\s+/)
			.slice(0, 2)
			.map((w) => [...w][0] ?? '')
			.join('')
			.toUpperCase()
	);
	// FNV-1a over the name, so similar names still get clearly different colours
	const hue = $derived([...name].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261) % 360);
</script>

<span class="av" style:--s={`${size}px`} style:--h={hue} aria-hidden="true">
	{#if src && /^(https?:|data:|blob:)/.test(src) && !broken}
		<img {src} alt="" loading="lazy" referrerpolicy="no-referrer" onerror={() => (broken = true)} />
	{:else}
		{initials}
	{/if}
</span>

<style>
	.av {
		display: inline-grid;
		flex: none;
		place-items: center;
		inline-size: var(--s);
		block-size: var(--s);
		overflow: hidden;
		font-size: calc(var(--s) * 0.38);
		font-weight: 700;
		letter-spacing: 0.02em;
		color: #fff;
		background: linear-gradient(135deg, hsl(var(--h) 70% 58%), hsl(calc(var(--h) + 40) 70% 46%));
		border-radius: 50%;
		box-shadow: 0 0 0 2px var(--c-surface);
		user-select: none;
	}
	img {
		inline-size: 100%;
		block-size: 100%;
		object-fit: cover;
	}
</style>
