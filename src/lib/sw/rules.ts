// Pure decisions of the service worker (ARCHITECTURE.md 8.5), kept out of service-worker.ts so they can be unit tested.

export const CACHE_PREFIX = 'fluly-sk-';
export const MAX_LESSON_ENTRIES = 30;
export const MAX_CATALOG_ENTRIES = 60;
export const OFFLINE_URL = '/offline';

export const cacheNames = (version: string) => ({
	core: `${CACHE_PREFIX}core-${version}`,
	lessons: `${CACHE_PREFIX}lessons-${version}`,
	catalog: `${CACHE_PREFIX}catalog-${version}`
});

export interface Req {
	method: string;
	url: string;
	headers: { has(name: string): boolean };
}

/**
 * Only same-origin GET requests without a Range or Authorization header are ever handled. Everything else (Firestore, Auth, Supabase,
 * LiveKit, translation APIs, media ranges, any authenticated request) goes straight to the network and is never stored.
 */
export function shouldHandle(req: Req, origin: string): boolean {
	if (req.method !== 'GET') return false;
	if (req.headers.has('range') || req.headers.has('authorization')) return false;
	const url = new URL(req.url);
	if (url.origin !== origin) return false;
	if (/^\/(?:api|__)(?:\/|$)/.test(url.pathname)) return false;
	return true;
}

/** `/lesson/<id>` (the prerendered page) */
export const isLessonPage = (pathname: string) => /^\/lesson\/[^/]+$/.test(pathname);
/** `/catalog/lessons/<id>.json`: a bundled lesson's data (client side navigation to a lesson). Checked before isCatalogData. */
export const isLessonData = (pathname: string) => /^\/catalog\/lessons\/[^/]+\.json$/.test(pathname);
/** Catalog JSON worth keeping offline; the full lessons of Save & Copy (/catalog/copy/) are read once and not cached. */
export const isCatalogData = (pathname: string) => /^\/catalog\/(?!copy\/).+\.json$/.test(pathname);
export const isImmutableAsset = (pathname: string) => pathname.startsWith('/_app/immutable/');

export interface Res {
	status: number;
	type: string;
	headers: { get(name: string): string | null };
}

/** Never store non-200 or opaque responses, or anything marked private or no-store. */
export function isStorable(res: Res): boolean {
	if (res.status !== 200 || res.type === 'opaque' || res.type === 'opaqueredirect') return false;
	if (/(?:private|no-store)/i.test(res.headers.get('cache-control') ?? '')) return false;
	if (res.headers.get('set-cookie')) return false;
	return true;
}

/** Cache key for a lesson page: the path only. */
export const lessonKey = (url: URL) => new URL(url.pathname, url.origin).toString();

/** The caches to delete on activate: ours from other versions. */
export const staleCaches = (keys: readonly string[], version: string): string[] => {
	const keep = new Set(Object.values(cacheNames(version)));
	return keys.filter((k) => k.startsWith(CACHE_PREFIX) && !keep.has(k));
};

/**
 * What Settings > Clear Lesson Cache removes: the worker's runtime caches (opened lesson pages, lesson and catalog data) of any version.
 * The core precache (the app files and the offline page) stays, so the app keeps working offline; it is not lesson data.
 */
export const clearableCaches = (keys: readonly string[]): string[] =>
	keys.filter((k) => k.startsWith(`${CACHE_PREFIX}lessons-`) || k.startsWith(`${CACHE_PREFIX}catalog-`));
