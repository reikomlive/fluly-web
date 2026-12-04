import { describe, expect, it } from 'vitest';
import { parsePush, pickWindow, safePath, targetFor } from '../../src/lib/sw/push';

const O = 'https://fluly.io';

describe('safePath', () => {
	it('keeps same-origin paths, query and hash', () => {
		expect(safePath('/lesson/abc?x=1#t', O)).toBe('/lesson/abc?x=1#t');
		expect(safePath('https://fluly.io/community', O)).toBe('/community');
	});
	it('rejects other origins, schemes, protocol-relative and empty values', () => {
		for (const v of ['https://evil.example/x', '//evil.example/x', 'fluly://podcast/1', 'javascript:alert(1)', '', '   ', null, 5, '\\\\evil.example']) expect(safePath(v, O)).toBeNull();
	});
});

describe('targetFor', () => {
	it('uses the first route-like field', () => {
		expect(targetFor({ route: '/premium' }, O)).toBe('/premium');
		expect(targetFor({ link: 'https://x.example/a', actionUrl: '/progress' }, O)).toBe('/progress');
	});
	it('sends chat messages to the inbox and everything else to Home', () => {
		expect(targetFor({ chatId: 'c1' }, O)).toBe('/inbox');
		expect(targetFor({}, O)).toBe('/');
	});
});

describe('parsePush', () => {
	it('reads the FCM web payload', () => {
		const r = parsePush({ notification: { title: 'Hi', body: 'There', image: 'https://i.example/a.png' }, data: { route: '/leaderboard', chatId: 'c' } }, O);
		expect(r.view).toEqual({ title: 'Hi', body: 'There', image: 'https://i.example/a.png', target: '/leaderboard' });
		expect(r.data.chatId).toBe('c');
	});
	it('tolerates missing and malformed parts', () => {
		expect(parsePush(null, O).view).toEqual({ title: 'Fluly', body: '', target: '/' });
		expect(parsePush('x', O).view.title).toBe('Fluly');
		expect(parsePush({ notification: 'no', data: [1] }, O).view).toEqual({ title: 'Fluly', body: '', target: '/' });
		expect(parsePush({ notification: { title: 5, body: null } }, O).view.title).toBe('Fluly');
	});
});

describe('pickWindow', () => {
	it('prefers a same-origin window', () => {
		const ws = [{ url: 'https://other.example/' }, { url: 'https://fluly.io/home' }, { url: 'not a url' }];
		expect(pickWindow(ws, O)).toBe(ws[1]);
		expect(pickWindow([ws[0], ws[2]], O)).toBeUndefined();
	});
});
