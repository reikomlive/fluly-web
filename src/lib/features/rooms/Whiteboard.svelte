<script lang="ts">
	// CollaborativeWhiteboard: one person's board (rooms/{id}/whiteboards/{owner}/objects), shown to everyone; only the owner draws.
	// Pen, text and eraser, four colours, undo of my own actions, clear, long press to move a text, and zoom and pan over the 3000 x 3000 board.
	// Mouse: wheel pans, Ctrl or Cmd + wheel zooms. Touch: one finger draws (or pans when it is not my board), two fingers zoom and pan.
	import { onDestroy } from 'svelte';
	import {
		BOARD_COLORS,
		BOARD_SIZE,
		STROKE_WIDTH,
		addPoint,
		boardObjectToMap,
		cssColor,
		eraserHit,
		mergeBoard,
		newObjectId,
		newStroke,
		newText,
		parseBoardObject,
		textHit,
		type BoardObject,
		type BoardPoint
	} from '$lib/domain/whiteboard';
	import { getBackend, type Backend } from '$lib/firebase/backend';
	import { i18n } from '$lib/state/i18n.svelte';

	let { roomId, owner, me, ownerName, canClose, onclose, onfail }: { roomId: string; owner: string; me: string; ownerName: string; canClose: boolean; onclose: () => void; onfail: () => void } = $props();
	const t = i18n.t;
	const mine = $derived(owner === me);

	let server = $state.raw<BoardObject[]>([]);
	let pending = $state.raw<BoardObject[]>([]);
	let loaded = $state(false);
	const history: string[] = [];
	let tool = $state<'pen' | 'text' | 'eraser'>('pen');
	let color = $state<number>(BOARD_COLORS[0]);
	let draft: BoardPoint[] = [];
	let typing = $state<BoardPoint | null>(null);
	let typed = $state('');
	let dragging = $state<string | null>(null);
	let dragOffset = { x: 0, y: 0 };
	// view: screen = board * scale + t
	let view = $state({ scale: 1, tx: 0, ty: 0 });
	let centred = false;

	let wrap = $state<HTMLDivElement>() as unknown as HTMLDivElement;
	let canvas: HTMLCanvasElement;
	let backend: Backend | null = null;
	const all = $derived(mergeBoard(server, pending, dragging));

	const measureCtx = typeof document !== 'undefined' ? document.createElement('canvas').getContext('2d') : null;
	const font = (size: number) => `500 ${size}px Roboto, system-ui, sans-serif`;
	function measure(line: string, size: number): number {
		if (!measureCtx) return line.length * size * 0.55;
		measureCtx.font = font(size);
		return measureCtx.measureText(line).width;
	}

	$effect(() => {
		const o = owner;
		let stop = () => {};
		let off = false;
		loaded = false;
		server = [];
		void getBackend().then((b) => {
			if (off) return;
			backend = b;
			stop = b.watchBoard(
				roomId,
				o,
				(docs) => {
					server = docs.map((d) => parseBoardObject(d.id, d.data)).filter((x): x is BoardObject => x !== null);
					loaded = true;
				},
				() => (loaded = true)
			);
		});
		return () => {
			off = true;
			stop();
		};
	});

	// ---- drawing ----
	let frame = 0;
	function draw() {
		frame = 0;
		if (!canvas) return;
		const dpr = window.devicePixelRatio || 1;
		const w = wrap.clientWidth;
		const h = wrap.clientHeight;
		if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
			canvas.width = Math.round(w * dpr);
			canvas.height = Math.round(h * dpr);
		}
		if (!centred && w > 0) {
			// initState: the view starts at the centre of the board
			view = { scale: 1, tx: -(BOARD_SIZE - w) / 2, ty: -(BOARD_SIZE - h) / 2 };
			centred = true;
		}
		const ctx = canvas.getContext('2d');
		if (!ctx) return;
		ctx.setTransform(1, 0, 0, 1, 0, 0);
		ctx.fillStyle = '#e9e9e9';
		ctx.fillRect(0, 0, canvas.width, canvas.height);
		ctx.setTransform(dpr * view.scale, 0, 0, dpr * view.scale, dpr * view.tx, dpr * view.ty);
		ctx.fillStyle = '#fff';
		ctx.fillRect(0, 0, BOARD_SIZE, BOARD_SIZE);
		ctx.lineCap = 'round';
		ctx.lineJoin = 'round';
		for (const o of all) {
			if (o.type === 'stroke') stroke(ctx, o.points, cssColor(o.color), o.strokeWidth);
			else if (o.text !== null) {
				ctx.fillStyle = cssColor(o.color);
				ctx.font = font(o.fontSize);
				ctx.textBaseline = 'top';
				o.text.split('\n').forEach((line, i) => ctx.fillText(line, o.posX, o.posY + i * o.fontSize * 1.17));
			}
		}
		if (draft.length && tool === 'pen') stroke(ctx, draft, cssColor(color), STROKE_WIDTH);
	}
	function stroke(ctx: CanvasRenderingContext2D, pts: BoardPoint[], c: string, width: number) {
		// StreamWhiteboardPainter draws a line between each pair of points: a single point draws nothing
		if (pts.length < 2) return;
		ctx.strokeStyle = c;
		ctx.lineWidth = width;
		ctx.beginPath();
		ctx.moveTo(pts[0].x, pts[0].y);
		for (const p of pts.slice(1)) ctx.lineTo(p.x, p.y);
		ctx.stroke();
	}
	const redraw = () => (frame ||= requestAnimationFrame(draw));
	$effect(() => {
		void all;
		void view;
		void tool;
		void color;
		redraw();
	});
	$effect(() => {
		const ro = new ResizeObserver(redraw);
		ro.observe(wrap);
		return () => ro.disconnect();
	});
	onDestroy(() => frame && cancelAnimationFrame(frame));

	// ---- input ----
	const toBoard = (e: { clientX: number; clientY: number }): BoardPoint => {
		const r = canvas.getBoundingClientRect();
		return { x: (e.clientX - r.left - view.tx) / view.scale, y: (e.clientY - r.top - view.ty) / view.scale };
	};
	const pointers = new Map<number, { x: number; y: number }>();
	let gesture: 'none' | 'draw' | 'erase' | 'pan' | 'pinch' | 'drag' | 'tap' = 'none';
	let start = { x: 0, y: 0 };
	let pinch = { dist: 0, cx: 0, cy: 0 };
	let longPress: ReturnType<typeof setTimeout> | null = null;
	const cancelLongPress = () => {
		if (longPress) clearTimeout(longPress);
		longPress = null;
	};

	function down(e: PointerEvent) {
		if (e.button !== 0 && e.pointerType === 'mouse') return;
		canvas.setPointerCapture(e.pointerId);
		pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
		if (pointers.size === 2) {
			// two fingers: zoom and pan the view; a stroke in progress is dropped
			cancelLongPress();
			draft = [];
			gesture = 'pinch';
			const [a, b] = [...pointers.values()];
			pinch = { dist: Math.hypot(a.x - b.x, a.y - b.y), cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 };
			redraw();
			return;
		}
		if (pointers.size > 2) return;
		start = { x: e.clientX, y: e.clientY };
		if (!mine) return void (gesture = 'pan');
		if (typing) finishText();
		const p = toBoard(e);
		// _onLongPressStart: hold on a text to move it (any tool)
		longPress = setTimeout(() => {
			longPress = null;
			const hit = textHit(all, p, measure);
			if (!hit) return;
			draft = [];
			gesture = 'drag';
			dragOffset = { x: p.x - hit.posX, y: p.y - hit.posY };
			pending = [...pending.filter((o) => o.id !== hit.id), { ...hit }];
			dragging = hit.id;
		}, 500);
		if (tool === 'pen') {
			gesture = 'draw';
			draft = [];
			addPoint(draft, p);
		} else if (tool === 'eraser') {
			gesture = 'erase';
			erase(p);
		} else gesture = 'tap';
	}

	function move(e: PointerEvent) {
		const prev = pointers.get(e.pointerId);
		if (!prev) return;
		pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
		if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 8) cancelLongPress();
		if (gesture === 'pinch' && pointers.size >= 2) {
			const [a, b] = [...pointers.values()];
			const dist = Math.hypot(a.x - b.x, a.y - b.y);
			const cx = (a.x + b.x) / 2;
			const cy = (a.y + b.y) / 2;
			zoomAt(cx, cy, pinch.dist > 0 ? dist / pinch.dist : 1, cx - pinch.cx, cy - pinch.cy);
			pinch = { dist, cx, cy };
			return;
		}
		const p = toBoard(e);
		if (gesture === 'pan') {
			view = { ...view, tx: view.tx + e.clientX - prev.x, ty: view.ty + e.clientY - prev.y };
		} else if (gesture === 'draw') {
			if (addPoint(draft, p)) redraw();
		} else if (gesture === 'erase') {
			erase(p);
		} else if (gesture === 'drag' && dragging) {
			const id = dragging;
			pending = pending.map((o) => (o.id === id ? { ...o, posX: p.x - dragOffset.x, posY: p.y - dragOffset.y } : o));
		}
	}

	function up(e: PointerEvent) {
		if (!pointers.delete(e.pointerId)) return;
		cancelLongPress();
		if (gesture === 'pinch') {
			if (pointers.size === 0) gesture = 'none';
			return;
		}
		if (gesture === 'draw' && draft.length) {
			const o = newStroke(newObjectId(Date.now(), taken), draft, color, Date.now());
			draft = [];
			add(o);
		} else if (gesture === 'tap' && Math.hypot(e.clientX - start.x, e.clientY - start.y) <= 8) {
			// _onTapUp in text mode: type at this point
			typing = toBoard(e);
			typed = '';
		} else if (gesture === 'drag' && dragging) {
			const o = pending.find((x) => x.id === dragging);
			if (o) void backend?.moveBoardObject(roomId, me, o.id, o.posX, o.posY).catch(onfail);
			dragging = null;
		}
		gesture = 'none';
		redraw();
	}

	const taken = (id: string) => all.some((o) => o.id === id);
	function add(o: BoardObject) {
		pending = [...pending, o];
		history.push(o.id);
		void backend?.setBoardObject(roomId, me, o.id, boardObjectToMap(o)).catch(onfail);
	}
	function erase(p: BoardPoint) {
		const hit = eraserHit(all, p, measure);
		if (!hit) return;
		pending = pending.filter((o) => o.id !== hit.id);
		server = server.filter((o) => o.id !== hit.id);
		const i = history.indexOf(hit.id);
		if (i >= 0) history.splice(i, 1);
		void backend?.deleteBoardObject(roomId, me, hit.id).catch(onfail);
	}
	function undo() {
		const id = history.pop();
		if (!id) return;
		pending = pending.filter((o) => o.id !== id);
		server = server.filter((o) => o.id !== id);
		void backend?.deleteBoardObject(roomId, me, id).catch(onfail);
	}
	function clear() {
		pending = [];
		server = [];
		history.length = 0;
		typing = null;
		void backend?.clearBoard(roomId, me).catch(onfail);
	}
	function finishText() {
		const at = typing;
		const text = typed.trim();
		typing = null;
		typed = '';
		if (at && text) add(newText(newObjectId(Date.now(), taken), at, text, color, Date.now()));
	}

	function zoomAt(cx: number, cy: number, factor: number, dx = 0, dy = 0) {
		const r = canvas.getBoundingClientRect();
		const x = cx - r.left;
		const y = cy - r.top;
		const scale = Math.min(5, Math.max(0.1, view.scale * factor));
		const k = scale / view.scale;
		view = { scale, tx: x - (x - view.tx) * k + dx, ty: y - (y - view.ty) * k + dy };
	}
	function wheel(e: WheelEvent) {
		e.preventDefault();
		if (e.ctrlKey || e.metaKey) zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY / 200));
		else view = { ...view, tx: view.tx - e.deltaX, ty: view.ty - e.deltaY };
	}
	$effect(() => {
		canvas.addEventListener('wheel', wheel, { passive: false });
		return () => canvas.removeEventListener('wheel', wheel);
	});

	const inputPos = $derived(typing ? { left: Math.max(8, Math.min(view.tx + typing.x * view.scale, (wrap?.clientWidth ?? 300) - 220)), top: Math.max(8, view.ty + typing.y * view.scale - 20) } : null);
	const colorNames = ['Black', 'Red', 'Blue', 'Green'];
</script>

<div class="board" data-testid="rv-board" data-owner={owner}>
	<div class="top">
		<strong>{t("{name}'s Board", { name: ownerName })}</strong>
		{#if canClose}<button type="button" class="icon" onclick={onclose} aria-label={t('Stop sharing the board')} data-testid="rv-board-close">✕</button>{/if}
	</div>
	<div class="area" bind:this={wrap}>
		<canvas
			bind:this={canvas}
			class:drawable={mine}
			aria-label={mine ? t('Your whiteboard. Draw with the pointer.') : t("{name}'s Board", { name: ownerName })}
			onpointerdown={down}
			onpointermove={move}
			onpointerup={up}
			onpointercancel={up}
			data-testid="rv-board-canvas"
			data-objects={all.length}
		></canvas>
		{#if !loaded && !pending.length}<p class="loading" role="status">{t('Loading...')}</p>{/if}
		{#if typing && inputPos}
			<div class="typing" style:left="{inputPos.left}px" style:top="{inputPos.top}px">
				<!-- svelte-ignore a11y_autofocus -->
				<textarea
					bind:value={typed}
					autofocus
					rows="2"
					style:color={cssColor(color)}
					aria-label={t('Text for the board')}
					onkeydown={(e) => {
						if (e.key === 'Escape') typing = null;
						else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) finishText();
					}}
					data-testid="rv-board-text"
				></textarea>
				<div class="col">
					<button type="button" class="icon ok" onclick={finishText} aria-label={t('Add text')} data-testid="rv-board-text-ok">✓</button>
					<button type="button" class="icon no" onclick={() => (typing = null)} aria-label={t('Cancel')}>✕</button>
				</div>
			</div>
		{/if}
	</div>
	{#if mine}
		<div class="tools" role="toolbar" aria-label={t('Board tools')}>
			<button type="button" aria-pressed={tool === 'pen'} onclick={() => (tool = 'pen')} data-testid="rv-tool-pen">{t('Pen')}</button>
			<button type="button" aria-pressed={tool === 'text'} onclick={() => (tool = 'text')} data-testid="rv-tool-text">{t('Text')}</button>
			<button type="button" aria-pressed={tool === 'eraser'} onclick={() => (tool = 'eraser')} data-testid="rv-tool-eraser">{t('Eraser')}</button>
			<span class="sep" aria-hidden="true"></span>
			{#each BOARD_COLORS as c, i (c)}
				<button type="button" class="swatch" style:background={cssColor(c)} aria-pressed={color === c} aria-label={t(colorNames[i])} onclick={() => (color = c)}></button>
			{/each}
			<span class="sep" aria-hidden="true"></span>
			<button type="button" onclick={undo} data-testid="rv-tool-undo">{t('Undo')}</button>
			<button type="button" class="danger" onclick={clear} data-testid="rv-tool-clear">{t('Clear')}</button>
		</div>
	{/if}
</div>

<style>
	.board {
		display: grid;
		grid-template-rows: auto 1fr auto;
		block-size: min(70vh, 40rem);
		overflow: hidden;
		background: #fff;
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
	}
	.top,
	.tools {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		align-items: center;
		padding: var(--space-2) var(--space-3);
		color: #fff;
		background: #1e1e1e;
	}
	.top {
		justify-content: space-between;
	}
	.area {
		position: relative;
		min-block-size: 0;
		overflow: hidden;
	}
	canvas {
		display: block;
		inline-size: 100%;
		block-size: 100%;
		touch-action: none;
		cursor: grab;
	}
	canvas.drawable {
		cursor: crosshair;
	}
	.loading {
		position: absolute;
		inset: 0;
		display: grid;
		place-items: center;
		margin: 0;
		color: #555;
	}
	.typing {
		position: absolute;
		display: flex;
		gap: var(--space-1);
		align-items: flex-end;
		padding: 4px 8px;
		background: #fff;
		border: 1px solid #448aff;
		border-radius: 8px;
		box-shadow: 0 0 4px rgb(0 0 0 / 0.26);
	}
	textarea {
		min-inline-size: 8rem;
		font: 24px Roboto, system-ui, sans-serif;
		background: transparent;
		border: 0;
		resize: both;
	}
	.col {
		display: grid;
		gap: var(--space-2);
	}
	button {
		min-block-size: 2rem;
		padding: 0 var(--space-2);
		font: inherit;
		color: #ccc;
		background: transparent;
		border: 1px solid transparent;
		border-radius: 8px;
		cursor: pointer;
	}
	button[aria-pressed='true'] {
		color: #fff;
		background: rgb(255 255 255 / 0.24);
	}
	button:focus-visible {
		outline: 2px solid #fff;
	}
	.icon {
		min-inline-size: 2rem;
		color: #fff;
	}
	.ok {
		color: #2e7d32;
	}
	.no {
		color: #c62828;
	}
	.swatch {
		inline-size: 1.5rem;
		min-block-size: 1.5rem;
		padding: 0;
		border-radius: 50%;
	}
	.swatch[aria-pressed='true'] {
		border: 2px solid #fff;
	}
	.danger {
		color: #ff8a80;
	}
	.sep {
		inline-size: 1px;
		block-size: 1.25rem;
		background: rgb(255 255 255 / 0.24);
	}
</style>
