// Pure helpers of the service worker's push handling, kept out of service-worker.ts so they can be unit tested.
// FCM delivers a web push as JSON: {notification: {title, body, image}, data: {...}} (the shape send-push posts to FCM).

export interface PushView {
	title: string;
	body: string;
	image?: string;
	/** Same-origin path to open when the notification is clicked ('/' when the payload names none). */
	target: string;
}

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

/** A same-origin path (with query and hash) from a route-like value, or null for anything else (other origins, schemes such as fluly://, protocol-relative URLs). */
export function safePath(value: unknown, origin: string): string | null {
	const raw = str(value);
	if (!raw || raw.startsWith('//') || raw.startsWith('\\')) return null;
	try {
		const url = new URL(raw, origin);
		if (url.origin !== origin) return null;
		return url.pathname + url.search + url.hash;
	} catch {
		return null;
	}
}

const ROUTE_FIELDS = ['route', 'link', 'path', 'url', 'actionUrl', 'click_action'] as const;

/** Where a click goes: the first route-like field that is a same-origin path; a chat message goes to the inbox; else Home. */
export function targetFor(data: Record<string, unknown>, origin: string): string {
	for (const f of ROUTE_FIELDS) {
		const p = safePath(data[f], origin);
		if (p) return p;
	}
	if (str(data.chatId)) return '/inbox';
	return '/';
}

/** Reads the event payload, tolerating missing or malformed parts. `json` is the parsed event data (or null when there is none or it is not JSON). */
export function parsePush(json: unknown, origin: string): { view: PushView; data: Record<string, unknown> } {
	const root = json && typeof json === 'object' && !Array.isArray(json) ? (json as Record<string, unknown>) : {};
	const n = root.notification && typeof root.notification === 'object' ? (root.notification as Record<string, unknown>) : {};
	const rawData = root.data && typeof root.data === 'object' && !Array.isArray(root.data) ? (root.data as Record<string, unknown>) : {};
	const data: Record<string, unknown> = { ...rawData };
	const image = str(n.image);
	return {
		view: { title: str(n.title) || 'Fluly', body: str(n.body), ...(image ? { image } : {}), target: targetFor(data, origin) },
		data
	};
}

/** The window to reuse on a click: the first same-origin one. */
export function pickWindow<T extends { url: string }>(windows: readonly T[], origin: string): T | undefined {
	return windows.find((w) => {
		try {
			return new URL(w.url).origin === origin;
		} catch {
			return false;
		}
	});
}
