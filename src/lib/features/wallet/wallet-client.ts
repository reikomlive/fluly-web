// Client of the Supabase `wallet` function (apps/fluly/supabase/functions/wallet in the monorepo), which owns every coin change.
// Off unless PUBLIC_WALLET_FUNCTION is exactly "true": until the function is deployed the web keeps Flutter's client-side wallet writes.
// Sends only `Authorization: Bearer <Firebase ID token>`, like the `premium` function (verify_jwt = false); no key or secret.
import { stateFromMap, type StreakMap, type StreakState } from '$lib/domain/streak';

export const isWalletFunctionEnabled = (value: string | undefined): boolean => value === 'true';

export interface WalletRepair {
	ok: boolean;
	/** When ok is false: not_repairable | not_enough_coins | unauthorized | temporary | network | ... */
	code?: string;
	state?: StreakState;
	cost?: number;
	/** The balance after the action, as the server wrote it. */
	coins?: number;
	isPremium?: boolean;
}

export interface WalletClaim {
	credited: number;
	coins: number;
}

export interface WalletApi {
	repairStreak(i: { requestId: string; timeZoneId: string }): Promise<WalletRepair>;
	/** Credits streak coins the server has not paid yet; null when the call failed (it is safe to retry later). */
	claimStreakCoins(): Promise<WalletClaim | null>;
}

const rec = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

export function parseRepair(status: number, body: unknown): WalletRepair {
	const d = rec(body);
	if (status < 200 || status >= 300 || d.ok !== true) return { ok: false, code: typeof d.code === 'string' ? d.code : status >= 500 ? 'temporary' : 'error', coins: num(d.coins) };
	const state = d.state && typeof d.state === 'object' ? stateFromMap(d.state as StreakMap) : undefined;
	if (!state || num(d.cost) === undefined || num(d.coins) === undefined) return { ok: false, code: 'bad_response' };
	return { ok: true, state, cost: num(d.cost), coins: num(d.coins), isPremium: d.isPremium === true };
}

export function parseClaim(status: number, body: unknown): WalletClaim | null {
	const d = rec(body);
	if (status < 200 || status >= 300 || d.ok !== true) return null;
	const credited = num(d.credited);
	const coins = num(d.coins);
	return credited === undefined || coins === undefined ? null : { credited, coins };
}

export function createWalletClient(o: { baseUrl: string; getToken: () => Promise<string | null>; fetchFn?: typeof fetch; timeoutMs?: number }): WalletApi {
	const call = async (body: Record<string, unknown>): Promise<{ status: number; body: unknown }> => {
		const token = await o.getToken();
		if (!token) return { status: 401, body: { ok: false, code: 'unauthorized' } };
		const res = await (o.fetchFn ?? fetch)(`${o.baseUrl}/functions/v1/wallet`, {
			method: 'POST',
			headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
			body: JSON.stringify(body),
			signal: AbortSignal.timeout(o.timeoutMs ?? 30_000)
		});
		return { status: res.status, body: await res.json().catch(() => null) };
	};
	return {
		async repairStreak(i) {
			try {
				const r = await call({ action: 'streak_repair', requestId: i.requestId, timeZoneId: i.timeZoneId });
				return parseRepair(r.status, r.body);
			} catch {
				return { ok: false, code: 'network' };
			}
		},
		async claimStreakCoins() {
			try {
				const r = await call({ action: 'streak_claim' });
				return parseClaim(r.status, r.body);
			} catch {
				return null;
			}
		}
	};
}

/** A request id for one repair tap: a retry of the same tap sends the same id, so the server never charges twice. */
export const newRequestId = (): string => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`);
