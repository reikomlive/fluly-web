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

export class WordHighlighter {
	private visible = new Set<HTMLElement>();
	private observer: IntersectionObserver | null = null;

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
					if (e.isIntersecting) this.visible.add(e.target as HTMLElement);
					else this.visible.delete(e.target as HTMLElement);
				}
				this.refresh();
			},
			{ rootMargin: '400px 0px' }
		);
		this.root.querySelectorAll<HTMLElement>('p[data-i]').forEach((p) => this.observer?.observe(p));
	}

	/** The paragraphs were replaced (new sentences): observe the new ones. */
	rescan(): void {
		this.observer?.disconnect();
		this.visible.clear();
		this.root.querySelectorAll<HTMLElement>('p[data-i]').forEach((p) => this.observer?.observe(p));
	}

	refresh(): void {
		if (!highlightsSupported()) return;
		const registry = (CSS as unknown as { highlights: Registry }).highlights;
		const H = (globalThis as unknown as { Highlight: HighlightCtor }).Highlight;
		const byStatus: Range[][] = [[], [], [], [], [], []];
		const map = this.statuses();
		for (const p of this.visible) {
			const text = p.textContent ?? '';
			for (const t of wordTokens(text, this.lang)) {
				const id = generateCleanId(t.text);
				if (id === '') continue;
				const status = wordStatus(map.get(id));
				if (status === 5) continue; // Known: no tint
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
		this.visible.clear();
		if (highlightsSupported()) {
			const registry = (CSS as unknown as { highlights: Registry }).highlights;
			for (let s = 0; s <= 5; s++) registry.delete(HIGHLIGHT_PREFIX + s);
		}
	}
}
