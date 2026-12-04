import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { wordStatus } from '../../src/lib/features/reader/highlights';

const css = readFileSync('src/lib/styles/tokens.css', 'utf8');

type Rgba = [number, number, number, number];
function parse(v: string): Rgba {
	const hex = /^#([0-9a-f]{6})$/i.exec(v.trim());
	if (hex) return [parseInt(hex[1].slice(0, 2), 16), parseInt(hex[1].slice(2, 4), 16), parseInt(hex[1].slice(4), 16), 1];
	const m = /rgba?\(([^)]+)\)/.exec(v)!;
	const [r, g, b, a] = m[1].split(',').map(Number);
	return [r, g, b, a ?? 1];
}
function over(top: Rgba, bg: Rgba): Rgba {
	const a = top[3];
	return [top[0] * a + bg[0] * (1 - a), top[1] * a + bg[1] * (1 - a), top[2] * a + bg[2] * (1 - a), 1];
}
function lum([r, g, b]: Rgba): number {
	const f = (c: number) => ((c /= 255) <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
	return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}
function contrast(a: Rgba, b: Rgba): number {
	const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
	return (hi + 0.05) / (lo + 0.05);
}
function vars(selector: string): Record<string, string> {
	const at = css.indexOf(selector + ' {');
	expect(at).toBeGreaterThanOrEqual(0);
	const body = css.slice(at, css.indexOf('}', at));
	const out: Record<string, string> = {};
	for (const m of body.matchAll(/(--c-[\w-]+):\s*([^;]+);/g)) out[m[1]] = m[2];
	return out;
}

describe('wordStatus', () => {
	it('a word that was never saved is status 0 (blue), values are clamped', () => {
		expect(wordStatus(undefined)).toBe(0);
		expect(wordStatus(NaN)).toBe(0);
		expect(wordStatus(3)).toBe(3);
		expect(wordStatus(9)).toBe(5);
		expect(wordStatus(-2)).toBe(0);
	});
});

describe('word tint contrast (WCAG AA 4.5:1 for the text on its tint)', () => {
	const themes: [string, string, string, string][] = [
		['light', ':root', '--c-bg', '--c-text'],
		['explicit dark', ":root[data-theme='dark']", '--c-bg', '--c-text'],
		['standard light', ":root[data-theme-style='standardLight']", '--c-bg', '--c-text'],
		['standard dark', ":root[data-theme-style='standardDark']", '--c-bg', '--c-text'],
		['reader sepia', ":root:has(.shell.reading)[data-reader-theme='sepia']", '--c-bg', '--c-text'],
		['reader dark', ":root:has(.shell.reading)[data-reader-theme='dark']", '--c-bg', '--c-text'],
		['reader light', ":root:has(.shell.reading)[data-reader-theme='light']", '--c-bg', '--c-text']
	];
	for (const [name, selector, bgKey, textKey] of themes) {
		it(name, () => {
			const at = css.indexOf(selector + ' {');
			const body = css.slice(at, css.indexOf('}', at));
			const v = vars(selector);
			const prop = (k: string) => (k.startsWith('--') ? v[k] : new RegExp(`${k}:\\s*([^;]+);`).exec(body)![1]);
			const bg = parse(prop(bgKey));
			const text = parse(prop(textKey));
			// status 0: the page text colour on the blue tint
			expect(contrast(text, over(parse(v['--c-word-0']), bg))).toBeGreaterThanOrEqual(4.5);
			// statuses 1 to 4: the dark word text on the yellow to orange tints
			for (const s of [1, 2, 3, 4]) {
				expect(contrast(parse(v['--c-word-text']), over(parse(v[`--c-word-${s}`]), bg))).toBeGreaterThanOrEqual(4.5);
			}
		});
	}
});
