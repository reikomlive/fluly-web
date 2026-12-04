/// <reference types="@sveltejs/kit" />
/// <reference lib="webworker" />
// Offline and caching (ARCHITECTURE.md 8.5), first registered on fluly.io (no earlier worker to replace).
//  - precache: the build's immutable app files and the offline page
//  - lesson pages the person opened (last 30): network first, cached copy when offline; lesson data (/catalog/lessons/*.json): stale while revalidate
//  - /catalog/*.json: stale while revalidate
//  - navigations: network first, then the cached lesson, then the offline page
//  - never handled or stored: non-GET, Range, any request with Authorization, anything cross-origin (Firestore, Auth, Supabase, LiveKit, translation, media)
//  - never calls skipWaiting by itself: a new version waits until the page asks (the "Reload to update" prompt) or all tabs close
import { build, version } from '$service-worker';
import {
	MAX_CATALOG_ENTRIES, MAX_LESSON_ENTRIES, OFFLINE_URL, cacheNames, isCatalogData, isImmutableAsset, isLessonData, isLessonPage, isStorable, lessonKey, shouldHandle, staleCaches
} from '$lib/sw/rules';
import { parsePush, pickWindow, safePath } from '$lib/sw/push';

const sw = self as unknown as ServiceWorkerGlobalScope;
const names = cacheNames(version);

sw.addEventListener('install', (event) => {
	event.waitUntil(caches.open(names.core).then((c) => c.addAll([...build, OFFLINE_URL])));
});

sw.addEventListener('activate', (event) => {
	event.waitUntil(
		(async () => {
			for (const key of staleCaches(await caches.keys(), version)) await caches.delete(key);
			await sw.clients.claim();
		})()
	);
});

sw.addEventListener('message', (event) => {
	if ((event.data as { type?: string } | null)?.type === 'SKIP_WAITING') void sw.skipWaiting();
});

/** Keeps the newest `max` entries (insertion order is age order; a refreshed entry is deleted and added again). */
async function remember(cacheName: string, key: string, response: Response, max: number): Promise<void> {
	if (!isStorable(response)) return;
	try {
		const cache = await caches.open(cacheName);
		await cache.delete(key);
		await cache.put(key, response);
		const keys = await cache.keys();
		for (const old of keys.slice(0, Math.max(0, keys.length - max))) await cache.delete(old);
	} catch {
		// the browser may decline storage
	}
}

async function navigate(request: Request, url: URL): Promise<Response> {
	try {
		const response = await fetch(request);
		if (isLessonPage(url.pathname)) void remember(names.lessons, lessonKey(url), response.clone(), MAX_LESSON_ENTRIES);
		return response;
	} catch {
		if (isLessonPage(url.pathname)) {
			const cached = await caches.match(lessonKey(url), { cacheName: names.lessons });
			if (cached) return cached;
		}
		return (await caches.match(OFFLINE_URL, { cacheName: names.core })) ?? Response.error();
	}
}

async function staleWhileRevalidate(request: Request, cacheName: string, max: number, event: FetchEvent): Promise<Response> {
	const cached = await caches.match(request, { cacheName });
	const network = fetch(request).then((res) => {
		void remember(cacheName, request.url, res.clone(), max);
		return res;
	});
	if (cached) {
		event.waitUntil(network.catch(() => undefined));
		return cached;
	}
	return network;
}

sw.addEventListener('fetch', (event) => {
	const request = event.request;
	if (!shouldHandle(request, sw.location.origin)) return;
	const url = new URL(request.url);
	if (request.mode === 'navigate') {
		event.respondWith(navigate(request, url));
	} else if (isImmutableAsset(url.pathname)) {
		event.respondWith(caches.match(request, { cacheName: names.core }).then((hit) => hit ?? fetch(request)));
	} else if (isLessonData(url.pathname)) {
		event.respondWith(staleWhileRevalidate(request, names.lessons, MAX_LESSON_ENTRIES * 2, event));
	} else if (isCatalogData(url.pathname)) {
		event.respondWith(staleWhileRevalidate(request, names.catalog, MAX_CATALOG_ENTRIES, event));
	}
});

// Push alerts (FCM web push, the same payload the Flutter app's firebase-messaging-sw.js shows): a notification when the browser delivers one,
// and a click focuses a window of the app (or opens one) at the route named in the payload's data.
sw.addEventListener('push', (event) => {
	let json: unknown = null;
	try {
		json = event.data ? event.data.json() : null;
	} catch {
		json = null;
	}
	const { view, data } = parsePush(json, sw.location.origin);
	event.waitUntil(
		sw.registration.showNotification(view.title, {
			body: view.body,
			icon: '/favicon.svg',
			...(view.image ? { image: view.image } : {}),
			data: { ...data, target: view.target }
		})
	);
});

sw.addEventListener('notificationclick', (event) => {
	event.notification.close();
	const target = safePath((event.notification.data as { target?: unknown } | null)?.target, sw.location.origin) ?? '/';
	event.waitUntil(
		(async () => {
			const windows = await sw.clients.matchAll({ type: 'window', includeUncontrolled: true });
			const existing = pickWindow(windows, sw.location.origin);
			if (existing) {
				try {
					const focused = await existing.focus();
					if (target !== '/') await focused.navigate(target);
					return;
				} catch {
					// an uncontrolled window cannot be navigated: open a new one instead
				}
			}
			await sw.clients.openWindow(target);
		})()
	);
});
