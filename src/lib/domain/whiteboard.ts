// WhiteboardObject / DrawPoint (blocs/speak/whiteboard_models.dart), WhiteboardService and the hit tests of CollaborativeWhiteboard.
// Objects live in rooms/{roomId}/whiteboards/{ownerUid}/objects/{id}; only the owner may write them (firestore.rules), everyone signed in reads them.
// Coordinates are in board units of the 3000 x 3000 virtual canvas, the same on every screen, so web and mobile drawings line up.
type Raw = Record<string, unknown>;

export const BOARD_SIZE = 3000;
/** _strokeWidth, the text size of _finalizeText, and the eraser and long-press margins. */
export const STROKE_WIDTH = 3;
export const TEXT_SIZE = 24;
export const HIT_RADIUS = 20;
/** Colors.black, Colors.red, Colors.blue, Colors.green as `toARGB32()`. */
export const BOARD_COLORS = [0xff000000, 0xfff44336, 0xff2196f3, 0xff4caf50] as const;

export interface BoardPoint {
	x: number;
	y: number;
}
export interface BoardObject {
	id: string;
	type: 'stroke' | 'text';
	/** ms; stored as a Firestore Timestamp (Flutter casts it `as Timestamp`). */
	createdAt: number;
	color: number;
	posX: number;
	posY: number;
	points: BoardPoint[];
	strokeWidth: number;
	text: string | null;
	fontSize: number;
}

const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

/** WhiteboardObject.fromMap, with the same defaults. A malformed object is dropped (null) instead of breaking the board. */
export function parseBoardObject(id: string, m: Raw): BoardObject | null {
	const c = m.createdAt;
	const createdAt = typeof c === 'number' ? c : c && typeof c === 'object' && typeof (c as { seconds?: unknown }).seconds === 'number' ? (c as { seconds: number; nanoseconds?: number }).seconds * 1000 + Math.floor(((c as { nanoseconds?: number }).nanoseconds ?? 0) / 1e6) : 0;
	const points: BoardPoint[] = [];
	if (Array.isArray(m.points)) {
		for (const p of m.points) {
			if (!p || typeof p !== 'object') return null;
			const { x, y } = p as Raw;
			if (typeof x !== 'number' || typeof y !== 'number') return null;
			points.push({ x, y });
		}
	}
	return {
		id,
		type: m.type === 'text' ? 'text' : 'stroke',
		createdAt,
		color: typeof m.color === 'number' ? m.color >>> 0 : BOARD_COLORS[0],
		posX: num(m.posX, 0),
		posY: num(m.posY, 0),
		points,
		strokeWidth: num(m.strokeWidth, 3),
		text: typeof m.text === 'string' ? m.text : null,
		fontSize: num(m.fontSize, 20)
	};
}

/** WhiteboardObject.toMap (without the id, which is the document id). `createdAt` is ms here; the backend writes it as a Timestamp. */
export function boardObjectToMap(o: BoardObject): Raw {
	return {
		type: o.type,
		createdAt: o.createdAt,
		color: o.color,
		posX: o.posX,
		posY: o.posY,
		points: o.type === 'stroke' ? o.points.map((p) => ({ x: p.x, y: p.y })) : null,
		strokeWidth: o.strokeWidth,
		text: o.text,
		fontSize: o.fontSize
	};
}

/** Object ids are `DateTime.now().millisecondsSinceEpoch.toString()`; the web adds one when two objects would share a millisecond. */
export function newObjectId(now: number, taken: (id: string) => boolean): string {
	let n = now;
	while (taken(String(n))) n++;
	return String(n);
}

/** Points closer than half a unit to the last one add nothing; at most 2000 points per stroke keep a document far below Firestore's 1 MiB. */
export function addPoint(points: BoardPoint[], p: BoardPoint): boolean {
	const last = points.at(-1);
	if (points.length >= 2000 || (last && Math.abs(last.x - p.x) < 0.5 && Math.abs(last.y - p.y) < 0.5)) return false;
	points.push({ x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 });
	return true;
}

export const newStroke = (id: string, points: BoardPoint[], color: number, now: number): BoardObject => ({ id, type: 'stroke', createdAt: now, color, posX: 0, posY: 0, points: points.slice(), strokeWidth: STROKE_WIDTH, text: null, fontSize: 20 });
export const newText = (id: string, at: BoardPoint, text: string, color: number, now: number): BoardObject => ({ id, type: 'text', createdAt: now, color, posX: at.x, posY: at.y, points: [], strokeWidth: 3, text, fontSize: TEXT_SIZE });

/** Text size as Flutter's TextPainter lays it out (Roboto w500): `measure` gives a line's width; the line height is about 1.17 em. */
export function textBox(o: BoardObject, measure: (line: string, fontSize: number) => number): { x: number; y: number; w: number; h: number } {
	const lines = (o.text ?? '').split('\n');
	return { x: o.posX, y: o.posY, w: Math.max(0, ...lines.map((l) => measure(l, o.fontSize))), h: lines.length * o.fontSize * 1.17 };
}

const inBox = (b: { x: number; y: number; w: number; h: number }, p: BoardPoint, pad: number) => p.x >= b.x - pad && p.x <= b.x + b.w + pad && p.y >= b.y - pad && p.y <= b.y + b.h + pad;

/** _checkEraserHit: the first object (in drawing order) with a stroke point within 20 units, or a text box grown by 20. */
export function eraserHit(objects: BoardObject[], p: BoardPoint, measure: (line: string, fontSize: number) => number): BoardObject | null {
	for (const o of objects) {
		if (o.type === 'stroke') {
			if (o.points.some((q) => Math.hypot(q.x - p.x, q.y - p.y) <= HIT_RADIUS)) return o;
		} else if (o.text !== null && inBox(textBox(o, measure), p, HIT_RADIUS)) return o;
	}
	return null;
}

/** _onLongPressStart: the first text object whose box grown by 20 contains the point. */
export function textHit(objects: BoardObject[], p: BoardPoint, measure: (line: string, fontSize: number) => number): BoardObject | null {
	return objects.find((o) => o.type === 'text' && o.text !== null && inBox(textBox(o, measure), p, HIT_RADIUS)) ?? null;
}

/** The StreamBuilder merge: server objects, then my pending ones not on the server yet; the object being dragged is shown from my copy. */
export function mergeBoard(server: BoardObject[], pending: BoardObject[], dragging: string | null): BoardObject[] {
	const ids = new Set(server.map((o) => o.id));
	return [...server.filter((o) => o.id !== dragging), ...pending.filter((o) => o.id === dragging || !ids.has(o.id))];
}

/** ARGB32 to a CSS colour. */
export function cssColor(argb: number): string {
	const v = argb >>> 0;
	return `rgb(${(v >>> 16) & 255} ${(v >>> 8) & 255} ${v & 255} / ${(((v >>> 24) & 255) / 255).toFixed(3)})`;
}
