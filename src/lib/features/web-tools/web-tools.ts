// Client of the Supabase `web-tools` function (WebToolsService in packages/shared_ui/lib/services/web_tools_service.dart): quotas and the
// provider keys live on the server. Gateway headers as Flutter sends them, plus the Firebase ID token in X-Fluly-Firebase-Authorization.
import { PUBLIC_SUPABASE_GATEWAY_JWT, PUBLIC_SUPABASE_PUBLISHABLE_KEY, PUBLIC_SUPABASE_URL } from '$env/static/public';
import { getBackend } from '../../firebase/backend';

export class WebToolsError extends Error {
	/** `reached`: the request went to the server and this is its answer (false for "not signed in" and for network failures). */
	constructor(message: string, readonly status: number, readonly reached = status !== 0, /** The server's reason of a refusal (`free-limit`, `limit`, `busy`), when it names one. */ readonly code: string | null = null) {
		super(message);
	}
}

export async function webTools<T = Record<string, unknown>>(action: string, fields: Record<string, unknown>, fetchFn: typeof fetch = fetch): Promise<T> {
	const token = await (await getBackend()).getIdToken();
	if (!token) throw new WebToolsError('Sign in to use this feature.', 401, false);
	let res: Response;
	try {
		res = await fetchFn(`${PUBLIC_SUPABASE_URL}/functions/v1/web-tools`, {
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				apikey: PUBLIC_SUPABASE_PUBLISHABLE_KEY,
				Authorization: `Bearer ${PUBLIC_SUPABASE_GATEWAY_JWT}`,
				'X-Fluly-Firebase-Authorization': `Bearer ${token}`
			},
			body: JSON.stringify({ ...fields, action }),
			signal: AbortSignal.timeout(24_000)
		});
	} catch {
		throw new WebToolsError('The service is temporarily unavailable.', 0);
	}
	let data: unknown;
	try {
		data = await res.json();
	} catch {
		throw new WebToolsError('The service returned an invalid response.', res.status);
	}
	if (!data || typeof data !== 'object' || Array.isArray(data)) throw new WebToolsError('The service returned an invalid response.', res.status);
	if (res.status !== 200) {
		const d = data as { error?: unknown; code?: unknown };
		throw new WebToolsError(String(d.error ?? 'The service is temporarily unavailable.'), res.status, true, typeof d.code === 'string' ? d.code : null);
	}
	return data as T;
}
