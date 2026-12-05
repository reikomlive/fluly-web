// Saved-word colouring with the CSS Custom Highlight API over Range objects, only for visible sentences
// (IntersectionObserver), so a 2,000-sentence transcript never gets 2,000 x N spans.
import { generateCleanId } from '../../domain/language';
import { rangeFor, wordTokens } from './word-hit';

type HighlightCtor = new (...ranges: Range[]) => unknown;
type Registry = Map<string, unknown>;

export const HIGHLIGHT_PREFIX = 'fluly-w';

export function highlightsSupported(): boolean {
	return typeof CSS !== 'undefined' && 'highlights' in CSS && typeof (globalThis as { Highlight?: unknown }).Highlight === 'function';
}

/** A word that is not in the vocabulary map is new (status 0, tinted blue like Flutter); statuses are clamped to 0..5. */
export function wordStatus(raw: number | undefined): number {
	return raw === undefined || !Number.isFinite(raw) ? 0 : Math.min(5, Math.max(0, Math.trunc(raw)));
}

/** Flutter's word chip (interactive_text_display.dart): padding 4 across and 2 up and down, radius 4. */
export const CHIP_PAD_X = 4;
export const CHIP_PAD_Y = 2;
const GAP = 1;

interface Box {
	x: number;
	y: number;
	w: number;
	h: number;
}
interface Chip {
	id: string;
	boxes: Box[];
	els: HTMLElement[];
}
interface Geo {
	text: string;
	size: string;
	layer: HTMLElement;
	chips: Chip[];
	cursor: HTMLElement[];
}

/** Rounded boxes for a run of words, from their client rects. The text is never touched: the boxes live in an absolutely positioned layer
 *  behind it, so a status change repaints a box and reflows nothing. Neighbours on a line shrink their padding so two boxes never overlap
 *  (translucent tints would double up there). All boxes of a paragraph share one height (the shortest glyph run plus the padding), centred on
 *  the word, and never taller than the line minus a gap so lines of boxes keep clear space between them (Flutter's runSpacing). */
export function chipBoxes(rects: DOMRect[][], origin: { left: number; top: number }, lineHeight: number): Box[][] {
	const flat: { r: DOMRect; w: number; padL: number; padR: number }[] = [];
	let hmin = Infinity;
	rects.forEach((rs, w) => {
		for (const r of rs) {
			if (r.width <= 0 || r.height <= 0) continue;
			flat.push({ r, w, padL: CHIP_PAD_X, padR: CHIP_PAD_X });
			hmin = Math.min(hmin, r.height);
		}
	});
	let h = hmin + 2 * CHIP_PAD_Y;
	if (Number.isFinite(lineHeight) && lineHeight > 0) h = Math.min(h, Math.max(hmin, lineHeight - 2 * GAP - 4));
	for (let i = 1; i < flat.length; i++) {
		const a = flat[i - 1];
		const b = flat[i];
		const overlap = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
		if (overlap < Math.min(a.r.height, b.r.height) / 2) continue; // another line
		const space = Math.max(b.r.left - a.r.right, a.r.left - b.r.right);
		const pad = Math.max(0, Math.min(CHIP_PAD_X, (space - GAP) / 2));
		if (b.r.left >= a.r.left) {
			a.padR = Math.min(a.padR, pad);
			b.padL = Math.min(b.padL, pad);
		} else {
			a.padL = Math.min(a.padL, pad);
			b.padR = Math.min(b.padR, pad);
		}
	}
	const out: Box[][] = rects.map(() => []);
	for (const f of flat) {
		out[f.w].push({
			x: f.r.left - f.padL - origin.left,
			y: f.r.top + f.r.height / 2 - h / 2 - origin.top,
			w: f.r.width + f.padL + f.padR,
			h
		});
	}
	return out;
}

function chipEl(b: Box, status: string): HTMLElement {
	const el = document.createElement('i');
	el.dataset.s = status;
	el.style.cssText = `left:${b.x.toFixed(2)}px;top:${b.y.toFixed(2)}px;width:${b.w.toFixed(2)}px;height:${b.h.toFixed(2)}px`;
	return el;
}

export class WordHighlighter {
	private visible = new Set<HTMLElement>();
	private observer: IntersectionObserver | null = null;
	private resizer: ResizeObserver | null = null;
	private geo = new WeakMap<HTMLElement, Geo>();
	private cursor: { p: HTMLElement; start: number; end: number } | null = null;
	private frame = 0;
	private onFonts = () => {
		this.geo = new WeakMap();
		this.schedule();
	};

	constructor(
		private root: HTMLElement,
		private lang: string,
		private statuses: () => ReadonlyMap<string, number>
	) {}

	start(): void {
		if (!highlightsSupported()) return;
		this.observer = new IntersectionObserver(
			(entries) => {
				for (const e of entries) {
					const p = e.target as HTMLElement;
					if (e.isIntersecting) {
						this.visible.add(p);
						this.resizer?.observe(p);
					} else {
						this.visible.delete(p);
						this.resizer?.unobserve(p);
						// Far from the screen: drop its chips, so a 5000-word lesson holds only the words near the viewport.
						if (this.cursor?.p !== p) {
							p.querySelector(':scope > .wb')?.remove();
							this.geo.delete(p);
						}
					}
				}
				this.refresh();
			},
			{ rootMargin: '400px 0px' }
		);
		// A new width, font size or line height re-wraps the words: measure them again (the first callback after observe() finds the size unchanged).
		this.resizer = new ResizeObserver(() => this.schedule());
		this.root.querySelectorAll<HTMLElement>('p[data-i]').forEach((p) => this.observer?.observe(p));
		document.fonts?.addEventListener?.('loadingdone', this.onFonts);
		void document.fonts?.ready.then(this.onFonts);
	}

	/** The paragraphs were replaced (new sentences): observe the new ones. */
	rescan(): void {
		this.observer?.disconnect();
		this.resizer?.disconnect();
		this.visible.clear();
		this.geo = new WeakMap();
		this.root.querySelectorAll<HTMLElement>('p[data-i]').forEach((p) => this.observer?.observe(p));
	}

	private schedule(): void {
		if (this.frame) return;
		this.frame = requestAnimationFrame(() => {
			this.frame = 0;
			this.refresh();
		});
	}

	/** The keyboard word cursor: a box above the tint, drawn like the tints. Null clears it. */
	setCursor(p: HTMLElement | null, start = 0, end = 0): void {
		const old = this.cursor?.p;
		this.cursor = p ? { p, start, end } : null;
		if (old && old !== p) this.drawCursor(old);
		if (p) this.drawCursor(p);
	}

	private layerOf(p: HTMLElement): HTMLElement {
		let layer = p.querySelector<HTMLElement>(':scope > .wb');
		if (!layer) {
			layer = document.createElement('span');
			layer.className = 'wb';
			layer.setAttribute('aria-hidden', 'true');
			p.appendChild(layer);
		}
		return layer;
	}

	private measure(p: HTMLElement, text: string, size: string): Geo | null {
		const tokens = wordTokens(text, this.lang);
		const ranges = tokens.map((t) => rangeFor(p, t.start, t.end));
		if (ranges.some((r) => !r)) return null;
		const pr = p.getBoundingClientRect();
		const origin = { left: pr.left + p.clientLeft, top: pr.top + p.clientTop };
		const lineHeight = parseFloat(getComputedStyle(p).lineHeight);
		const boxes = chipBoxes(
			ranges.map((r) => Array.from(r!.getClientRects())),
			origin,
			lineHeight
		);
		const layer = this.layerOf(p);
		layer.replaceChildren();
		const chips: Chip[] = tokens.map((t, i) => ({ id: generateCleanId(t.text), boxes: boxes[i], els: [] }));
		const frag = document.createDocumentFragment();
		for (const c of chips) {
			if (c.id === '') continue;
			for (const b of c.boxes) {
				const el = chipEl(b, '5');
				c.els.push(el);
				frag.appendChild(el);
			}
		}
		layer.appendChild(frag);
		return { text, size, layer, chips, cursor: [] };
	}

	private sizeOf(p: HTMLElement): string {
		return `${p.clientWidth}x${p.clientHeight}`;
	}

	private geometry(p: HTMLElement): Geo | null {
		const text = p.textContent ?? '';
		const cached = this.geo.get(p);
		const size = this.sizeOf(p);
		if (cached && cached.layer.isConnected && cached.text === text && cached.size === size) return cached;
		const fresh = this.measure(p, text, size);
		if (fresh) this.geo.set(p, fresh);
		else this.geo.delete(p);
		return fresh;
	}

	private drawCursor(p: HTMLElement): void {
		const g = this.geometry(p);
		if (!g) return;
		for (const el of g.cursor) el.remove();
		g.cursor = [];
		if (this.cursor?.p !== p) return;
		const r = rangeFor(p, this.cursor.start, this.cursor.end);
		if (!r) return;
		const pr = p.getBoundingClientRect();
		const rects = Array.from(r.getClientRects());
		const lineHeight = parseFloat(getComputedStyle(p).lineHeight);
		const [boxes] = chipBoxes([rects], { left: pr.left + p.clientLeft, top: pr.top + p.clientTop }, lineHeight);
		for (const b of boxes) {
			const el = chipEl(b, 'c');
			g.cursor.push(el);
			g.layer.appendChild(el);
		}
	}

	refresh(): void {
		if (!highlightsSupported()) return;
		const registry = (CSS as unknown as { highlights: Registry }).highlights;
		const H = (globalThis as unknown as { Highlight: HighlightCtor }).Highlight;
		const byStatus: Range[][] = [[], [], [], [], [], []];
		const map = this.statuses();
		const paragraphs = new Set(this.visible);
		if (this.cursor) paragraphs.add(this.cursor.p);
		// Measure every stale paragraph first (reads), then paint (writes), so layout is computed once.
		const geos: [HTMLElement, Geo][] = [];
		for (const p of paragraphs) {
			const g = this.geometry(p);
			if (g) geos.push([p, g]);
		}
		for (const [p, g] of geos) {
			for (const c of g.chips) {
				if (c.id === '') continue;
				const status = wordStatus(map.get(c.id));
				const s = String(status);
				for (const el of c.els) if (el.dataset.s !== s) el.dataset.s = s;
			}
			if (this.cursor?.p === p && g.cursor.length === 0) this.drawCursor(p);
		}
		for (const p of this.visible) {
			const text = p.textContent ?? '';
			const g = this.geo.get(p);
			if (!g) continue;
			const tokens = wordTokens(text, this.lang);
			for (const t of tokens) {
				const status = wordStatus(map.get(generateCleanId(t.text)));
				// Only the text colour comes from the highlight (dark text on the yellow tints); the box is the layer's.
				if (status === 5 || status === 0 || generateCleanId(t.text) === '') continue;
				const r = rangeFor(p, t.start, t.end);
				if (r) byStatus[status].push(r);
			}
		}
		for (let s = 0; s <= 5; s++) {
			const name = HIGHLIGHT_PREFIX + s;
			if (byStatus[s].length > 0) registry.set(name, new H(...byStatus[s]));
			else registry.delete(name);
		}
	}

	destroy(): void {
		this.observer?.disconnect();
		this.resizer?.disconnect();
		if (this.frame) cancelAnimationFrame(this.frame);
		document.fonts?.removeEventListener?.('loadingdone', this.onFonts);
		this.visible.clear();
		if (highlightsSupported()) {
			const registry = (CSS as unknown as { highlights: Registry }).highlights;
			for (let s = 0; s <= 5; s++) registry.delete(HIGHLIGHT_PREFIX + s);
		}
	}
}
