import { describe, expect, it } from 'vitest';
import { autoMarkTargets, parseAutoMarkMode, shouldAutoMark } from '../../src/lib/domain/auto-mark';

describe('auto-mark (_handleSwipeMarking)', () => {
	it('the mode names are the AutoMarkMode enum names; anything else is Off', () => {
		expect(['off', 'unknownOnly', 'learningAndNew', 'all'].map(parseAutoMarkMode)).toEqual(['off', 'unknownOnly', 'learningAndNew', 'all']);
		expect(parseAutoMarkMode('nope')).toBe('off');
		expect(parseAutoMarkMode(null)).toBe('off');
		expect(parseAutoMarkMode(undefined)).toBe('off');
	});

	it('which statuses each mode marks', () => {
		const marked = (mode: Parameters<typeof shouldAutoMark>[0]) => [0, 1, 2, 3, 4, 5].filter((s) => shouldAutoMark(mode, s));
		expect(marked('off')).toEqual([]);
		expect(marked('unknownOnly')).toEqual([0]);
		expect(marked('learningAndNew')).toEqual([0, 1, 2]);
		expect(marked('all')).toEqual([0, 1, 2, 3, 4]);
	});

	const vocab: Record<string, { status: number; translation: string }> = {
		hello: { status: 0, translation: 'hola' },
		world: { status: 3, translation: 'mundo' },
		again: { status: 1, translation: 'otra vez' },
		blank: { status: 0, translation: '' },
		known: { status: 5, translation: 'sabido' }
	};
	const lookup = (id: string) => vocab[id];
	const ids = (mode: Parameters<typeof shouldAutoMark>[0], text: string) => autoMarkTargets(text, 'en', mode, lookup).map((t) => t.cleanId);

	it('only saved words with a usable translation are marked: an unseen word has none, so Flutter writes nothing for it', () => {
		expect(ids('all', 'Hello world, and a stranger.')).toEqual(['hello', 'world']);
		expect(ids('all', 'blank blank')).toEqual([]);
	});

	it('the mode narrows the words', () => {
		const text = 'Hello world again, known blank!';
		expect(ids('off', text)).toEqual([]);
		expect(ids('unknownOnly', text)).toEqual(['hello']);
		expect(ids('learningAndNew', text)).toEqual(['hello', 'again']);
		expect(ids('all', text)).toEqual(['hello', 'world', 'again']);
	});

	it('a repeated word is marked once, as written (trimmed), with its stored translation', () => {
		const t = autoMarkTargets('Hello hello HELLO', 'en', 'all', lookup);
		expect(t).toEqual([{ cleanId: 'hello', word: 'Hello', translation: 'hola' }]);
	});
});
