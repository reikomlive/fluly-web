import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Backend } from '../../src/lib/firebase/backend';
import { XpBuffer } from '../../src/lib/features/vocab/xp-buffer';

const fakeBackend = () => {
	const sdk: Array<[string, number]> = [];
	const unload: Array<[string, number, string]> = [];
	const b = {
		getIdToken: async () => 'tok',
		addXp: vi.fn(async (u: string, n: number) => void sdk.push([u, n])),
		addXpOnUnload: vi.fn((u: string, n: number, t: string) => (unload.push([u, n, t]), Promise.resolve(true)))
	} as unknown as Backend;
	return { b, sdk, unload };
};

beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }));
afterEach(() => vi.useRealTimers());

describe('XpBuffer on hide and unload', () => {
	it('sends pending XP with a keepalive request, once, even when visibilitychange and pagehide both fire', async () => {
		const { b, sdk, unload } = fakeBackend();
		const buf = new XpBuffer(async () => b, 'u1');
		buf.add(5);
		buf.add(3);
		await vi.advanceTimersByTimeAsync(0); // the token is fetched ahead while XP is pending
		buf.flushOnUnload(); // visibilitychange: hidden
		buf.flushOnUnload(); // pagehide
		await vi.advanceTimersByTimeAsync(0);
		expect(unload).toEqual([['u1', 8, 'tok']]);
		expect(sdk).toEqual([]);
		await buf.flush(); // the 5 minute timer or an unmount afterwards
		expect(sdk).toEqual([]);
		await vi.advanceTimersByTimeAsync(10 * 60 * 1000);
		expect(unload).toHaveLength(1);
	});

	it('the keepalive request is made inside the event handler (no await before it)', async () => {
		const { b } = fakeBackend();
		const buf = new XpBuffer(async () => b, 'u1');
		buf.add(2);
		await vi.advanceTimersByTimeAsync(0);
		buf.flushOnUnload();
		expect(b.addXpOnUnload).toHaveBeenCalledTimes(1);
	});

	it('a timer flush already in flight is not sent again by the unload flush', async () => {
		const { b, sdk, unload } = fakeBackend();
		let finish!: () => void;
		(b.addXp as ReturnType<typeof vi.fn>).mockImplementation(() => new Promise<void>((r) => (finish = r)));
		const buf = new XpBuffer(async () => b, 'u1');
		buf.add(4);
		await vi.advanceTimersByTimeAsync(0);
		const inFlight = buf.flush();
		await vi.advanceTimersByTimeAsync(0);
		buf.flushOnUnload();
		finish();
		await inFlight;
		expect(unload).toEqual([]);
		expect(sdk).toEqual([]);
		expect(b.addXp).toHaveBeenCalledTimes(1);
	});

	it('without a token at hand it falls back to the ordinary write; a refused keepalive request is put back for the next flush', async () => {
		const noToken = fakeBackend();
		(noToken.b.getIdToken as unknown) = async () => null;
		const a = new XpBuffer(async () => noToken.b, 'u1');
		a.add(6);
		await vi.advanceTimersByTimeAsync(0);
		a.flushOnUnload();
		await vi.advanceTimersByTimeAsync(0);
		expect(noToken.sdk).toEqual([['u1', 6]]);

		const refused = fakeBackend();
		(refused.b.addXpOnUnload as ReturnType<typeof vi.fn>).mockResolvedValueOnce(false);
		const c = new XpBuffer(async () => refused.b, 'u2');
		c.add(7);
		await vi.advanceTimersByTimeAsync(0);
		c.flushOnUnload();
		await flushPromisesFake();
		await c.flush();
		expect(refused.sdk).toEqual([['u2', 7]]);
	});

	it('a uid function is read at flush time, and nothing is sent for a guest', async () => {
		const { b, unload, sdk } = fakeBackend();
		let uid: string | null = null;
		const buf = new XpBuffer(async () => b, () => uid);
		buf.add(3);
		await vi.advanceTimersByTimeAsync(0);
		buf.flushOnUnload();
		await buf.flush();
		expect([...unload, ...sdk]).toEqual([]);
		uid = 'u9';
		buf.flushOnUnload();
		expect(unload).toEqual([['u9', 3, 'tok']]);
	});
});
async function flushPromisesFake() {
	await vi.advanceTimersByTimeAsync(0);
}
