import { describe, expect, it } from 'vitest';
import { knownStats, lessonWordIds } from '../../src/lib/domain/known-words';

describe('% known on lesson cards', () => {
	it('lists distinct reader clean ids in order, without punctuation-only tokens', () => {
		expect(lessonWordIds('Le chat, le CHAT - et l’oiseau... 1989!', 'fr')).toEqual(['le', 'chat', 'et', 'l’oiseau', '1989']);
	});
	it('reads Chinese one character at a time, as the reader does', () => {
		expect(lessonWordIds('我爱你。我', 'zh')).toEqual(['我', '爱', '你']);
	});
	it('keeps every distinct word of a long lesson (no 300 word cap)', () => {
		const text = Array.from({ length: 1200 }, (_, i) => `w${i}`).join(' ') + ' w0 w1';
		expect(lessonWordIds(text, 'en')).toHaveLength(1200);
	});
	it('counts status above 0 as known and floors the percent like toInt()', () => {
		const status: Record<string, number> = { le: 1, chat: 5, et: 0 };
		expect(knownStats(['le', 'chat', 'et'], (w) => status[w] ?? 0)).toEqual({ percent: 66, ratio: 2 / 3, newCount: 1, knownCount: 2 });
		expect(knownStats([], () => 1)).toBeNull();
	});
});
