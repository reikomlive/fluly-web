<script lang="ts">
	// The Smart Lesson Finder button of the Home (smart_lesson_fab.dart): a round button that can be dragged and moved with the arrow keys.
	// Only the button is here; the sheet, the scoring, the tips and the speaking nudge are loaded the first time it is used.
	import type { Component } from 'svelte';
	import type { LessonCard } from '$lib/domain/card';
	import type { VocabularyItem } from '$lib/domain/vocabulary';
	import { i18n } from '$lib/state/i18n.svelte';
	import type { Learner } from './learner.svelte';

	let { learner, cards, vocab, seen, inferredLevel }: { learner: Learner; cards: readonly LessonCard[]; vocab: ReadonlyMap<string, VocabularyItem> | null; seen: ReadonlySet<string>; inferredLevel: string | null } = $props();
	const t = i18n.t;
	const SIZE = 56;
	const GAP = 8;
	const STEP = 16;

	let Layer = $state<Component<any> | null>(null);
	let open = $state(false);
	let btn: HTMLButtonElement;
	// null: the stylesheet's corner above the Import pill. Otherwise a pixel position, set by moving the button.
	let pos = $state<{ x: number; y: number } | null>(null);
	let dragging = $state(false);
	let drag: { id: number; sx: number; sy: number; ox: number; oy: number; moved: boolean } | null = null;
	let suppress = false;

	async function show() {
		Layer ??= (await import('./LessonFinderLayer.svelte')).default;
		open = true;
	}

	/** The things the button must not cover: the Import pill, the now-playing bar and the daily reminder. */
	function obstacles(): DOMRect[] {
		return ['[data-testid="import-fab"]', '[data-testid="now-playing"]', '[data-testid="daily-reminder"]']
			.map((s) => document.querySelector(s))
			.filter((e): e is Element => !!e)
			.map((e) => e.getBoundingClientRect())
			.filter((r) => r.width > 0);
	}
	const hit = (x: number, y: number, r: DOMRect) => x < r.right + GAP && x + SIZE > r.left - GAP && y < r.bottom + GAP && y + SIZE > r.top - GAP;

	function place(x: number, y: number): { x: number; y: number } {
		const maxX = window.innerWidth - SIZE - 4;
		const maxY = window.innerHeight - SIZE - 4;
		let p = { x: Math.min(maxX, Math.max(4, x)), y: Math.min(maxY, Math.max(4, y)) };
		for (const r of obstacles()) if (hit(p.x, p.y, r)) p = { x: p.x, y: Math.max(4, r.top - GAP - SIZE) };
		return p;
	}

	function down(e: PointerEvent) {
		if (e.button !== 0 || e.pointerType === 'mouse' && e.buttons !== 1) return;
		const r = btn.getBoundingClientRect();
		drag = { id: e.pointerId, sx: e.clientX, sy: e.clientY, ox: r.left, oy: r.top, moved: false };
		btn.setPointerCapture(e.pointerId);
	}
	function move(e: PointerEvent) {
		if (!drag || e.pointerId !== drag.id) return;
		const dx = e.clientX - drag.sx;
		const dy = e.clientY - drag.sy;
		if (!drag.moved && Math.hypot(dx, dy) < 6) return;
		drag.moved = true;
		dragging = true;
		pos = { x: Math.min(window.innerWidth - SIZE - 4, Math.max(4, drag.ox + dx)), y: Math.min(window.innerHeight - SIZE - 4, Math.max(4, drag.oy + dy)) };
	}
	function up(e: PointerEvent) {
		if (!drag || e.pointerId !== drag.id) return;
		if (drag.moved && pos) {
			// like the app, it settles on the nearer side edge; and steps out of the way of what is there
			suppress = true;
			setTimeout(() => (suppress = false), 0);
			pos = place(pos.x + SIZE / 2 < window.innerWidth / 2 ? 12 : window.innerWidth - SIZE - 12, pos.y);
		}
		drag = null;
		dragging = false;
	}
	function click(e: MouseEvent) {
		if (suppress) return e.preventDefault();
		void show();
	}
	function key(e: KeyboardEvent) {
		const d: Record<string, [number, number]> = { ArrowLeft: [-STEP, 0], ArrowRight: [STEP, 0], ArrowUp: [0, -STEP], ArrowDown: [0, STEP] };
		if (e.key === 'Home') {
			pos = null;
			e.preventDefault();
		} else if (d[e.key]) {
			const r = btn.getBoundingClientRect();
			const next = place(r.left + d[e.key][0], r.top + d[e.key][1]);
			pos = next;
			e.preventDefault();
		}
	}
	function resize() {
		if (pos) pos = place(pos.x, pos.y);
	}
</script>

<svelte:window onresize={resize} />

<button
	bind:this={btn}
	type="button"
	class="finder"
	class:moved={pos !== null}
	class:dragging
	style:left={pos ? `${pos.x}px` : undefined}
	style:top={pos ? `${pos.y}px` : undefined}
	aria-label={t('Smart Lesson Finder')}
	aria-haspopup="dialog"
	onclick={click}
	onkeydown={key}
	onpointerdown={down}
	onpointermove={move}
	onpointerup={up}
	onpointercancel={up}
	data-testid="finder-fab"
>
	<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9zM19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z" /></svg>
</button>

{#if Layer}
	<Layer {learner} {cards} {vocab} {seen} {inferredLevel} bind:open moved={pos !== null} onreset={() => ((pos = null), btn?.focus())} opener={() => btn} />
{/if}

<style>
	.finder {
		position: fixed;
		z-index: 23;
		inset-block-end: calc(5.25rem + env(safe-area-inset-bottom));
		inset-inline-end: calc(1.25rem + env(safe-area-inset-right));
		display: grid;
		place-items: center;
		inline-size: 3.5rem;
		block-size: 3.5rem;
		padding: 0;
		color: var(--c-accent-text);
		background: var(--c-accent-grad, var(--c-accent));
		border: 0;
		border-radius: 50%;
		box-shadow: 0 6px 18px color-mix(in srgb, var(--c-accent) 35%, transparent);
		cursor: grab;
		touch-action: none;
		transition: box-shadow var(--duration-fast) var(--ease-out);
	}
	/* Above the Import pill (bottom right) and, when it is showing, the now-playing bar that lifts the pill. */
	:global(:root:has([data-testid='now-playing'])) .finder:not(.moved) {
		inset-block-end: calc(9.25rem + env(safe-area-inset-bottom));
	}
	:global(:root:has([data-testid='daily-reminder'], [data-testid='rem-hint'])) .finder:not(.moved) {
		display: none;
	}
	@media (min-width: 769px) {
		.finder:not(.moved) {
			inset-block-end: calc(5.75rem + env(safe-area-inset-bottom));
			inset-inline-end: 1.75rem;
		}
	}
	.moved {
		inset: auto;
	}
	.dragging {
		cursor: grabbing;
		box-shadow: 0 12px 28px color-mix(in srgb, var(--c-accent) 50%, transparent);
	}
	.finder:hover {
		box-shadow: 0 10px 24px color-mix(in srgb, var(--c-accent) 45%, transparent);
	}
	.finder:focus-visible {
		outline: 2px solid var(--c-focus);
		outline-offset: 3px;
	}
	svg {
		inline-size: 1.6rem;
		block-size: 1.6rem;
		fill: currentColor;
		stroke: currentColor;
		stroke-width: 1.2;
		stroke-linejoin: round;
	}
</style>
