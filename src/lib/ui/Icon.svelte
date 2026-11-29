<script lang="ts">
	import './ui.css';
	type Name = 'play' | 'pause' | 'prev' | 'next' | 'close' | 'keyboard' | 'volume';
	let { name, flip = false }: { name: Name; flip?: boolean } = $props();

	const paths: Record<Name, string> = {
		play: 'M8 5v14l11-7z',
		pause: 'M6 5h4v14H6zM14 5h4v14h-4z',
		prev: 'M6 6h2v12H6zM9.5 12 18 18V6z',
		next: 'M16 6h2v12h-2zM6 18l8.5-6L6 6z',
		close: 'M6 6l12 12M18 6 6 18',
		keyboard: 'M3 6h18v12H3zM6 9h2M10 9h2M14 9h2M6 13h12',
		volume: 'M4 9v6h4l5 4V5L8 9zM16 8a5 5 0 0 1 0 8'
	};
	const stroked = new Set<Name>(['close', 'keyboard', 'volume']);
</script>

<svg
	class={flip ? 'flip-rtl' : undefined}
	width="24"
	height="24"
	viewBox="0 0 24 24"
	aria-hidden="true"
	focusable="false"
	fill={stroked.has(name) ? 'none' : 'currentColor'}
	stroke={stroked.has(name) ? 'currentColor' : 'none'}
	stroke-width="2"
	stroke-linecap="round"
	stroke-linejoin="round"
>
	<path d={paths[name]} />
</svg>
