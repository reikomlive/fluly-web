import { describe, expect, it, vi } from 'vitest';
import { cleanLessonIds, mergeVisiblePlaylistOrder, moveTarget, movePlaylistItem } from '../../src/lib/domain/playlist';
import { createWriteQueue, removeLesson, replaceOrder } from '../../src/lib/features/playlist/playlist-editor';

// The first six cases are packages/shared_ui/test/playlist_ordering_test.dart, case by case.
describe('movePlaylistItem / mergeVisiblePlaylistOrder (playlist_ordering.dart)', () => {
	it('moves an item to the requested final index', () => {
		expect(movePlaylistItem(['a', 'b', 'c', 'd'], 1, 3)).toEqual(['a', 'c', 'd', 'b']);
		expect(movePlaylistItem(['a', 'b', 'c', 'd'], 3, 0)).toEqual(['d', 'a', 'b', 'c']);
	});
	it('preserves unavailable lesson IDs during visible reordering', () => {
		expect(mergeVisiblePlaylistOrder(['a', 'missing-1', 'b', 'c', 'missing-2'], ['a', 'b', 'c'], ['c', 'a', 'b'])).toEqual(['c', 'missing-1', 'a', 'b', 'missing-2']);
	});
	it('rejects an incomplete visible order', () => {
		expect(mergeVisiblePlaylistOrder(['a', 'b', 'c'], ['a', 'b', 'c'], ['a', 'c'])).toEqual(['a', 'b', 'c']);
	});
	it('out of range or equal indexes change nothing, and the input is never mutated', () => {
		const src = ['a', 'b', 'c'];
		expect(movePlaylistItem(src, 1, 1)).toEqual(src);
		expect(movePlaylistItem(src, -1, 1)).toEqual(src);
		expect(movePlaylistItem(src, 0, 3)).toEqual(src);
		expect(movePlaylistItem(src, 3, 0)).toEqual(src);
		movePlaylistItem(src, 0, 2);
		expect(src).toEqual(['a', 'b', 'c']);
	});
	it('rejects duplicates and ids that were not visible', () => {
		expect(mergeVisiblePlaylistOrder(['a', 'b', 'c'], ['a', 'b'], ['a', 'a'])).toEqual(['a', 'b', 'c']);
		expect(mergeVisiblePlaylistOrder(['a', 'b', 'c'], ['a', 'b'], ['a', 'c'])).toEqual(['a', 'b', 'c']);
	});
	it('an unavailable id stays where it was, even at the ends', () => {
		expect(mergeVisiblePlaylistOrder(['x', 'a', 'b', 'y'], ['a', 'b'], ['b', 'a'])).toEqual(['x', 'b', 'a', 'y']);
	});
});

describe('menu actions (_showLessonOptions)', () => {
	it('top, up, down and bottom give the final index; nothing moves from the edge', () => {
		expect(moveTarget('moveTop', 3, 5)).toBe(0);
		expect(moveTarget('moveUp', 3, 5)).toBe(2);
		expect(moveTarget('moveDown', 3, 5)).toBe(4);
		expect(moveTarget('moveBottom', 1, 5)).toBe(4);
		expect(moveTarget('moveTop', 0, 5)).toBeNull();
		expect(moveTarget('moveUp', 0, 5)).toBeNull();
		expect(moveTarget('moveDown', 4, 5)).toBeNull();
		expect(moveTarget('moveBottom', 4, 5)).toBeNull();
		expect(moveTarget('moveDown', 9, 5)).toBeNull();
	});
});

describe('replacePlaylistLessonOrder / removeLessonFromPlaylist inputs', () => {
	it('ids are trimmed, de-duplicated (first wins) and blanks dropped', () => {
		expect(cleanLessonIds(['b', ' a ', 'a', '', '  ', 'b'])).toEqual(['b', 'a']);
	});
	const backend = () => ({ replacePlaylistLessonOrder: vi.fn(async () => {}), removeLessonFromPlaylist: vi.fn(async () => {}) });
	it('writes the cleaned order; blank uid or playlist id is a silent no-op', async () => {
		const b = backend();
		await replaceOrder(b, 'u1', 'p1', [' b', 'a', 'b']);
		expect(b.replacePlaylistLessonOrder).toHaveBeenCalledWith('u1', 'p1', ['b', 'a']);
		await replaceOrder(b, ' ', 'p1', ['a']);
		await replaceOrder(b, 'u1', '', ['a']);
		expect(b.replacePlaylistLessonOrder).toHaveBeenCalledTimes(1);
	});
	it('remove sends the exact id; blank arguments are a no-op', async () => {
		const b = backend();
		await removeLesson(b, 'u1', 'p1', 'a');
		expect(b.removeLessonFromPlaylist).toHaveBeenCalledWith('u1', 'p1', 'a');
		await removeLesson(b, 'u1', 'p1', ' ');
		await removeLesson(b, '', 'p1', 'a');
		expect(b.removeLessonFromPlaylist).toHaveBeenCalledTimes(1);
	});
});

describe('write queue (_queuePlaylistWrite)', () => {
	it('runs writes strictly in order, even when an earlier one is slower', async () => {
		const log: string[] = [];
		const pending: number[] = [];
		const q = createWriteQueue((n) => pending.push(n), () => log.push('error'));
		const slow = q(async () => {
			await new Promise((r) => setTimeout(r, 20));
			log.push('first');
		});
		const fast = q(async () => void log.push('second'));
		expect(await Promise.all([slow, fast])).toEqual([true, true]);
		expect(log).toEqual(['first', 'second']);
		expect(pending).toEqual([1, 2, 1, 0]);
	});
	it('a failed write reports once, resolves false and does not stop the next one', async () => {
		const log: string[] = [];
		const q = createWriteQueue(() => {}, () => log.push('error'));
		const bad = q(async () => {
			throw new Error('denied');
		});
		const good = q(async () => void log.push('ran'));
		expect(await bad).toBe(false);
		expect(await good).toBe(true);
		expect(log).toEqual(['error', 'ran']);
	});
});
