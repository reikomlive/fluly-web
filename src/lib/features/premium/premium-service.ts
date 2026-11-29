// Port of PremiumService / PremiumResult (packages/shared_ui/lib/services/premium/premium_service.dart:75-146).
// All Premium changes go through the Supabase `premium` function, which checks them server-side; the web never writes Premium fields.
// Requests carry the Firebase ID token as `Authorization: Bearer <token>`. There is no purchase flow on web (Flutter has none either).

export interface PremiumResult {
	ok: boolean;
	retryable: boolean;
	hasState: boolean;
	isPremium: boolean;
	expiresAt: Date | null;
	type: string | null;
	code: string | null;
	message: string | null;
}

const TRY_AGAIN = 'Something went wrong. Please try again.';
const base = (): Omit<PremiumResult, 'ok'> => ({ retryable: false, hasState: false, isPremium: false, expiresAt: null, type: null, code: null, message: null });

/** PremiumResult.parse. A final refusal (4xx other than 401) is not retryable. */
export function parsePremiumResult(status: number, body: string): PremiumResult {
	let data: Record<string, unknown> = {};
	try {
		const decoded = JSON.parse(body);
		if (decoded && typeof decoded === 'object' && !Array.isArray(decoded)) data = decoded as Record<string, unknown>;
	} catch {
		// an unreadable reply is judged by its status code
	}
	if (status < 200 || status >= 300 || data.ok !== true) {
		const refused = status >= 400 && status < 500 && status !== 401;
		return {
			...base(),
			ok: false,
			retryable: !refused,
			code: typeof data.code === 'string' ? data.code : null,
			message: typeof data.message === 'string' ? data.message : TRY_AGAIN
		};
	}
	const premium = data.premium;
	if (!premium || typeof premium !== 'object' || Array.isArray(premium)) return { ...base(), ok: true };
	const p = premium as Record<string, unknown>;
	const exp = typeof p.expiresAt === 'string' ? new Date(p.expiresAt) : null;
	return {
		...base(),
		ok: true,
		hasState: true,
		isPremium: p.isPremium === true,
		expiresAt: exp && !Number.isNaN(exp.getTime()) ? exp : null,
		type: typeof p.type === 'string' ? p.type : null
	};
}

export interface PremiumDeps {
	baseUrl: string;
	getToken: () => Promise<string | null>;
	fetchFn?: typeof fetch;
	timeoutMs?: number;
}

export class PremiumService {
	constructor(private d: PremiumDeps) {}

	private async call(body: Record<string, unknown>): Promise<PremiumResult> {
		try {
			const token = await this.d.getToken();
			if (token === null) return { ...base(), ok: false, retryable: true, code: 'unauthorized', message: 'Please sign in again.' };
			const res = await (this.d.fetchFn ?? fetch)(`${this.d.baseUrl}/functions/v1/premium`, {
				method: 'POST',
				headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
				body: JSON.stringify(body),
				signal: AbortSignal.timeout(this.d.timeoutMs ?? 30_000)
			});
			return parsePremiumResult(res.status, await res.text());
		} catch {
			return { ...base(), ok: false, retryable: true, code: 'network', message: 'Check your connection and try again.' };
		}
	}

	/** Redeems a promo code or Gumroad key. Throws an Error carrying the message to show when the server refuses it. */
	async redeemCode(code: string): Promise<boolean> {
		const r = await this.call({ action: 'redeem', code: code.trim() });
		if (!r.ok) throw new Error(r.message ?? TRY_AGAIN);
		return r.isPremium;
	}

	/** Asks the server to re-check this user's Premium. */
	refresh(): Promise<PremiumResult> {
		return this.call({ action: 'refresh' });
	}
}
