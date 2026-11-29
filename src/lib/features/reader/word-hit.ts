// Word hit-testing for the plain-DOM lesson text (plan 3.3): find the sentence <p>, then the word under the
// pointer with caretPositionFromPoint (fallback caretRangeFromPoint) plus the ported tokenizer.
import { generateCleanId, tokenizeText } from '../../domain/language';

export interface WordHit {
	sentenceIndex: number;
	word: string;
	cleanId: string;
	/** Viewport rectangle of the word (anchor for the card). */
	rect: DOMRect;
}

const WORD = /[\p{L}\p{N}]/u;

export function isWordToken(token: string): boolean {
	return WORD.test(token);
}

export interface Token {
	text: string;
	start: number;
	end: number;
}

/** Tokens with offsets, words only. */
export function wordTokens(text: string, lang: string): Token[] {
	const out: Token[] = [];
	let pos = 0;
	for (const t of tokenizeText(text, lang)) {
		if (isWordToken(t)) out.push({ text: t, start: pos, end: pos + t.length });
		pos += t.length;
	}
	return out;
}

function caretAt(x: number, y: number): { node: Node; offset: number } | null {
	const doc = document as Document & {
		caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
		caretRangeFromPoint?: (x: number, y: number) => Range | null;
	};
	if (doc.caretPositionFromPoint) {
		const p = doc.caretPositionFromPoint(x, y);
		return p ? { node: p.offsetNode, offset: p.offset } : null;
	}
	if (doc.caretRangeFromPoint) {
		const r = doc.caretRangeFromPoint(x, y);
		return r ? { node: r.startContainer, offset: r.startOffset } : null;
	}
	return null;
}

/** Range over [start, end) of the paragraph's single text node. */
export function rangeFor(p: HTMLElement, start: number, end: number): Range | null {
	const node = p.firstChild;
	if (!node || node.nodeType !== Node.TEXT_NODE) return null;
	const len = (node as Text).length;
	const r = document.createRange();
	r.setStart(node, Math.min(start, len));
	r.setEnd(node, Math.min(end, len));
	return r;
}

export function hitWord(x: number, y: number, root: HTMLElement, lang: string): WordHit | null {
	const caret = caretAt(x, y);
	if (!caret) return null;
	const el = caret.node.nodeType === Node.TEXT_NODE ? caret.node.parentElement : (caret.node as HTMLElement);
	const p = el?.closest<HTMLElement>('p[data-i]');
	if (!p || !root.contains(p) || caret.node.parentNode !== p) return null;
	const text = p.textContent ?? '';
	const pos = caret.offset;
	const tokens = wordTokens(text, lang);
	// Prefer the word containing the caret; a caret exactly at a word's end belongs to that word.
	const token = tokens.find((t) => pos >= t.start && pos < t.end) ?? tokens.find((t) => pos === t.end);
	if (!token) return null;
	const range = rangeFor(p, token.start, token.end);
	if (!range) return null;
	const rects = Array.from(range.getClientRects());
	const slack = 6;
	if (!rects.some((r) => x >= r.left - slack && x <= r.right + slack && y >= r.top - slack && y <= r.bottom + slack)) return null;
	const cleanId = generateCleanId(token.text);
	return { sentenceIndex: Number(p.dataset.i), word: token.text, cleanId, rect: range.getBoundingClientRect() };
}
