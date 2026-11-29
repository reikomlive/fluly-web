import { describe, expect, it } from 'vitest';
import { BOARD_COLORS, addPoint, boardObjectToMap, cssColor, eraserHit, mergeBoard, newObjectId, newStroke, newText, parseBoardObject, textHit } from '../../src/lib/domain/whiteboard';

// a fixed-width font: 10 units per character at size 20
const measure = (line: string, size: number) => line.length * size * 0.5;

describe('whiteboard objects (WhiteboardObject.toMap / fromMap)', () => {
	it('a stroke is written in the Flutter shape', () => {
		const o = newStroke('1700000000000', [{ x: 10, y: 20 }, { x: 15.5, y: 25 }], BOARD_COLORS[1], 1_700_000_000_000);
		expect(boardObjectToMap(o)).toEqual({ type: 'stroke', createdAt: 1_700_000_000_000, color: 0xfff44336, posX: 0, posY: 0, points: [{ x: 10, y: 20 }, { x: 15.5, y: 25 }], strokeWidth: 3, text: null, fontSize: 20 });
	});
	it('a text is written with its position and size 24, no points', () => {
		const o = newText('5', { x: 1500, y: 1400 }, 'Bonjour', BOARD_COLORS[0], 9);
		expect(boardObjectToMap(o)).toMatchObject({ type: 'text', posX: 1500, posY: 1400, text: 'Bonjour', fontSize: 24, points: null, color: 0xff000000 });
	});
	it('reads Flutter documents: Timestamp createdAt, int or double numbers, defaults', () => {
		const flutter = { type: 'stroke', createdAt: { seconds: 1700000000, nanoseconds: 500_000_000 }, color: 4280391411, posX: 0.0, posY: 0, points: [{ x: 1, y: 2.5 }], strokeWidth: 3.0, text: null, fontSize: 20.0 };
		expect(parseBoardObject('a', flutter)).toEqual({ id: 'a', type: 'stroke', createdAt: 1_700_000_000_500, color: 0xff2196f3, posX: 0, posY: 0, points: [{ x: 1, y: 2.5 }], strokeWidth: 3, text: null, fontSize: 20 });
		expect(parseBoardObject('b', { type: 'text', text: 'x' })).toMatchObject({ type: 'text', color: 0xff000000, posX: 0, strokeWidth: 3, fontSize: 20, points: [] });
		expect(parseBoardObject('c', { type: 'weird' })?.type).toBe('stroke'); // orElse: stroke
		expect(parseBoardObject('d', { points: [{ x: 'no' }] })).toBeNull();
		// web output read back by the same parser (round trip)
		const o = newText('9', { x: 3, y: 4 }, 'hi', BOARD_COLORS[3], 1000);
		expect(parseBoardObject('9', boardObjectToMap(o))).toEqual(o);
	});
	it('ids are milliseconds, made unique when two objects share one', () => {
		expect(newObjectId(100, () => false)).toBe('100');
		expect(newObjectId(100, (id) => id === '100' || id === '101')).toBe('102');
	});
	it('points: tiny moves are skipped, at most 2000 per stroke', () => {
		const pts = [{ x: 0, y: 0 }];
		expect(addPoint(pts, { x: 0.2, y: 0.1 })).toBe(false);
		expect(addPoint(pts, { x: 3.14159, y: 1 })).toBe(true);
		expect(pts.at(-1)).toEqual({ x: 3.1, y: 1 });
		const many = Array.from({ length: 2000 }, (_, i) => ({ x: i, y: 0 }));
		expect(addPoint(many, { x: 5000, y: 0 })).toBe(false);
	});
	it('eraser: a stroke point within 20, or a text box grown by 20; the first match wins', () => {
		const s = newStroke('s', [{ x: 100, y: 100 }, { x: 200, y: 100 }], 0, 1);
		const tx = newText('t', { x: 500, y: 500 }, 'abcd', 0, 2); // 4 chars * 12 = 48 wide, 24 * 1.17 high
		expect(eraserHit([s, tx], { x: 110, y: 115 }, measure)?.id).toBe('s');
		expect(eraserHit([s, tx], { x: 150, y: 100 }, measure)).toBeNull(); // between points: Flutter only tests the points
		expect(eraserHit([s, tx], { x: 560, y: 530 }, measure)?.id).toBe('t');
		expect(eraserHit([s, tx], { x: 600, y: 500 }, measure)).toBeNull();
		expect(textHit([s, tx], { x: 110, y: 100 }, measure)).toBeNull(); // long press only moves texts
		expect(textHit([s, tx], { x: 490, y: 490 }, measure)?.id).toBe('t');
	});
	it('the shown list: server objects, then my pending ones; the dragged one from my copy', () => {
		const a = newText('a', { x: 0, y: 0 }, 'a', 0, 1);
		const b = newText('b', { x: 0, y: 0 }, 'b', 0, 2);
		const moved = { ...a, posX: 50 };
		expect(mergeBoard([a], [a, b], null).map((o) => o.id)).toEqual(['a', 'b']);
		expect(mergeBoard([a, b], [moved], 'a')).toEqual([b, moved]);
	});
	it('colours', () => {
		expect(cssColor(0xff000000)).toBe('rgb(0 0 0 / 1.000)');
		expect(cssColor(0xfff44336)).toBe('rgb(244 67 54 / 1.000)');
	});
});
