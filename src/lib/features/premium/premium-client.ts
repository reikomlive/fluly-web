// PremiumService (packages/shared_ui/lib/services/premium/premium_service.dart): every Premium change goes through the Supabase `premium` function, which checks it
// with the Firestore admin credentials; the app never writes Premium fields. Flutter sends only `Authorization: Bearer <Firebase ID token>`.
import { PUBLIC_SUPABASE_URL } from '$env/static/public';
import { getBackend } from '../../firebase/backend';

export interface PremiumResult {
	ok: boolean;
	message?: string;
	isPremium?: boolean;
}
const TRY_AGAIN = 'Something went wrong. Please try again.';

/** PremiumResult.parse: ok needs a 2xx status and `ok: true` in the body; the message of a refusal is shown to the admin. */
export function parsePremiumResult(status: number, body: unknown): PremiumResult {
	const data = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
	if (status < 200 || status >= 300 || data.ok !== true) return { ok: false, message: typeof data.message === 'string' ? data.message : TRY_AGAIN };
	const p = data.premium;
	return p && typeof p === 'object' ? { ok: true, isPremium: (p as Record<string, unknown>).isPremium === true } : { ok: true };
}

export async function callPremium(body: Record<string, unknown>, fetchFn: typeof fetch = fetch): Promise<PremiumResult> {
	try {
		const token = await (await getBackend()).getIdToken();
		if (!token) return { ok: false, message: 'Please sign in again.' };
		const res = await fetchFn(`${PUBLIC_SUPABASE_URL}/functions/v1/premium`, {
			method: 'POST',
			headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
			body: JSON.stringify(body),
			signal: AbortSignal.timeout(30_000)
		});
		return parsePremiumResult(res.status, await res.json().catch(() => null));
	} catch {
		return { ok: false, message: 'Check your connection and try again.' };
	}
}

/** Admins only; the server checks this from the sign-in token. */
export const adminSetPremium = (userId: string, grant: boolean): Promise<PremiumResult> => callPremium({ action: 'admin_set', userId, grant });
