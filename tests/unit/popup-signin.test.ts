// The Google/Apple popup must open in the same task as the tap when the Auth SDK was loaded ahead (warm), and a refused popup
// must come back as 'blocked' (a clear message and a retry), not as a generic failure.
import { describe, expect, it, vi } from 'vitest';
import { createPopupSignIn, popupOutcome } from '../../src/lib/firebase/popup-signin';

const setup = () => {
	const signInWithPopup = vi.fn(async (_auth: unknown, _p: unknown) => ({ user: 'u' }));
	let release!: () => void;
	const gate = new Promise<void>((r) => (release = r));
	const load = vi.fn(async () => {
		await gate; // a slow first download
		return { auth: { id: 'auth' }, a: { signInWithPopup } };
	});
	return { signInWithPopup, load, release, popups: createPopupSignIn(load) };
};

describe('popup sign-in', () => {
	it('after warm(), signInWithPopup is called synchronously from the tap, before any await resumes', async () => {
		const { popups, signInWithPopup, release, load } = setup();
		popups.warm();
		popups.warm();
		release();
		await new Promise((r) => setTimeout(r, 0));
		expect(load).toHaveBeenCalledTimes(1);
		const p = popups.run(() => 'provider');
		expect(signInWithPopup).toHaveBeenCalledTimes(1); // no microtask has run yet
		expect(await p).toMatchObject({ result: 'ok' });
	});

	it('without warm(), the popup is only tried after the download (the case that can be blocked)', async () => {
		const { popups, signInWithPopup, release } = setup();
		const p = popups.run(() => 'provider');
		await Promise.resolve();
		expect(signInWithPopup).not.toHaveBeenCalled();
		release();
		expect(await p).toMatchObject({ result: 'ok' });
	});

	it('auth/popup-blocked is "blocked", a closed popup is "cancelled", anything else is "error"', async () => {
		const { popups, signInWithPopup, release } = setup();
		release();
		signInWithPopup.mockRejectedValueOnce({ code: 'auth/popup-blocked' });
		expect(await popups.run(() => 1)).toEqual({ result: 'blocked' });
		signInWithPopup.mockRejectedValueOnce({ code: 'auth/popup-closed-by-user' });
		expect(await popups.run(() => 1)).toEqual({ result: 'cancelled' });
		signInWithPopup.mockRejectedValueOnce(new Error('network'));
		expect(await popups.run(() => 1)).toEqual({ result: 'error' });
		expect(popupOutcome(null)).toBe('error');
		expect(popupOutcome({ code: 'auth/cancelled-popup-request' })).toBe('cancelled');
	});
});
