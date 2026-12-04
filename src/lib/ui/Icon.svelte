<script lang="ts">
	import './ui.css';
	type Name =
		| 'play'
		| 'pause'
		| 'prev'
		| 'next'
		| 'close'
		| 'keyboard'
		| 'volume'
		| 'heart'
		| 'comment'
		| 'mic'
		| 'stop'
		| 'trash'
		| 'flag'
		| 'bookmark'
		| 'send'
		| 'plus'
		| 'check'
		| 'pen'
		| 'eye'
		| 'search'
		| 'back'
		| 'refresh'
		| 'chat'
		| 'share';
	let { name, flip = false, size = 24, filled = false }: { name: Name; flip?: boolean; size?: number; filled?: boolean } = $props();

	const paths: Record<Name, string> = {
		play: 'M8 5v14l11-7z',
		pause: 'M6 5h4v14H6zM14 5h4v14h-4z',
		prev: 'M6 6h2v12H6zM9.5 12 18 18V6z',
		next: 'M16 6h2v12h-2zM6 18l8.5-6L6 6z',
		close: 'M6 6l12 12M18 6 6 18',
		keyboard: 'M3 6h18v12H3zM6 9h2M10 9h2M14 9h2M6 13h12',
		volume: 'M4 9v6h4l5 4V5L8 9zM16 8a5 5 0 0 1 0 8',
		heart: 'M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z',
		comment: 'M7.9 20A9 9 0 1 0 4 16.1L2 22Z',
		mic: 'M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3ZM19 10v2a7 7 0 0 1-14 0v-2M12 19v3',
		stop: 'M7 7h10v10H7z',
		trash: 'M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2',
		flag: 'M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1zM4 22v-7',
		bookmark: 'm19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z',
		send: 'm22 2-7 20-4-9-9-4ZM22 2 11 13',
		plus: 'M12 5v14M5 12h14',
		check: 'M20 6 9 17l-5-5',
		pen: 'M12 20h9M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z',
		eye: 'M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7ZM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6',
		search: 'M11 3a8 8 0 1 0 0 16 8 8 0 0 0 0-16ZM21 21l-4.3-4.3',
		back: 'M19 12H5M12 19l-7-7 7-7',
		refresh: 'M21 12a9 9 0 1 1-2.64-6.36M21 3v6h-6',
		chat: 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z',
		share: 'M12 15V3M8 7l4-4 4 4M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7'
	};
	// The first icons are filled shapes; the rest are line icons (a heart, bookmark or stop square can be filled on demand).
	const solid = new Set<Name>(['play', 'pause', 'prev', 'next']);
	const isSolid = $derived(solid.has(name) || (filled && (name === 'heart' || name === 'bookmark' || name === 'stop')));
</script>

<svg
	class={flip ? 'flip-rtl' : undefined}
	width={size}
	height={size}
	viewBox="0 0 24 24"
	aria-hidden="true"
	focusable="false"
	fill={isSolid ? 'currentColor' : 'none'}
	stroke={solid.has(name) ? 'none' : 'currentColor'}
	stroke-width="2"
	stroke-linecap="round"
	stroke-linejoin="round"
>
	<path d={paths[name]} />
</svg>
