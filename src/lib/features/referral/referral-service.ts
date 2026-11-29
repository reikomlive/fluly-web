// Port of ReferralService (packages/shared_ui/lib/services/growth/referral_service.dart): a client of the Supabase `referral` function,
// which owns codes and rewards. The request is exactly Flutter's: POST /functions/v1/referral, `Authorization: Bearer <Firebase ID token>`,
// body {action: "code"} or {action: "redeem", code}. The function is deployed with --no-verify-jwt (docs/retention_rollout.md) and checks the
// Firebase token itself, so the web needs no Supabase key (see backend-patches/README.md, "referral function").

export type ReferralOutcome = 'success' | 'invalid' | 'own' | 'tooOld' | 'already' | 'limit' | 'error';

/** The `reason` values of referral_core.ts RedeemResult mapped as ReferralService.redeem does; anything else is an error. */
export function outcomeFromReply(body: unknown): ReferralOutcome {
	const d = body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
	if (d.ok === true) return 'success';
	switch (d.reason) {
		case 'invalid':
			return 'invalid';
		case 'self':
			return 'own';
		case 'too_old':
			return 'tooOld';
		case 'already':
			return 'already';
		case 'limit':
			return 'limit';
		default:
			return 'error';
	}
}

export interface ReferralDeps {
	baseUrl: string;
	getToken: () => Promise<string | null>;
	fetchFn?: typeof fetch;
	timeoutMs?: number;
}

export class ReferralService {
	constructor(private d: ReferralDeps) {}

	private async call(body: Record<string, unknown>): Promise<Record<string, unknown>> {
		const token = await this.d.getToken();
		if (token === null) throw new Error('Not signed in');
		const res = await (this.d.fetchFn ?? fetch)(`${this.d.baseUrl}/functions/v1/referral`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
			body: JSON.stringify(body),
			signal: AbortSignal.timeout(this.d.timeoutMs ?? 30_000)
		});
		const data: unknown = await res.json();
		if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Bad reply');
		return data as Record<string, unknown>;
	}

	/** This person's code (created on first use), or null when the function refused. Throws on a network or token problem, as Flutter's does. */
	async myCode(): Promise<string | null> {
		const r = await this.call({ action: 'code' });
		return r.ok === true && typeof r.code === 'string' ? r.code : null;
	}

	/** Never throws: every failure is the `error` outcome. The code is sent as typed after trimming, the server normalises it. */
	async redeem(code: string): Promise<ReferralOutcome> {
		try {
			return outcomeFromReply(await this.call({ action: 'redeem', code }));
		} catch {
			return 'error';
		}
	}
}
