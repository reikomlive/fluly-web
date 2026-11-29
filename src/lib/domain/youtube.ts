// Port of Utils.extractYouTubeVideoId / normalizeYouTubeThumbnail / getYouTubeThumbnail
// (packages/shared_ui/lib/utils/utils.dart).

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const ID_PREFIXES = new Set(['v', 'e', 'embed', 'shorts', 'live', 'vi', 'vi_webp']);

function parseUrl(input: string): URL | null {
	try {
		const u = new URL(input);
		return u;
	} catch {
		return null;
	}
}

export function extractYouTubeVideoId(url: string | null | undefined): string | null {
	if (url === null || url === undefined || url.trim() === '') return null;
	const trimmed = url.trim();
	let uri = parseUrl(trimmed);
	// A string such as "youtube.com/watch?v=x" has no scheme: retry with https.
	if (uri === null || !/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)) {
		const retry = parseUrl('https://' + trimmed);
		if (uri === null || retry !== null) uri = retry;
	}
	if (uri === null) return null;
	if (uri.protocol !== 'https:' && uri.protocol !== 'http:') return null;

	const segments = uri.pathname === '/' ? [] : uri.pathname.split('/').slice(1);
	const host = uri.hostname;
	const isYoutube =
		host === 'youtube.com' ||
		host.endsWith('.youtube.com') ||
		host === 'youtube-nocookie.com' ||
		host.endsWith('.youtube-nocookie.com');
	const isThumbnail = host === 'ytimg.com' || host.endsWith('.ytimg.com');
	const shortLink = host === 'youtu.be' || host === 'www.youtu.be';
	let id: string | null | undefined = null;
	if (shortLink) {
		id = segments[0];
	} else if (isYoutube) {
		id = uri.searchParams.get('v');
		if (segments.length >= 2 && ID_PREFIXES.has(segments[0])) {
			id = segments[1];
		} else if (segments.length === 3 && segments[0] === 'u') {
			id = segments[2];
		}
	} else if (isThumbnail && segments.length >= 2 && (segments[0] === 'vi' || segments[0] === 'vi_webp')) {
		id = segments[1];
	}
	return id && VIDEO_ID.test(id) ? id : null;
}

export function getYouTubeThumbnail(url: string | null | undefined): string | null {
	const id = extractYouTubeVideoId(url);
	return id ? `https://i.ytimg.com/vi/${id}/mqdefault.jpg` : null;
}

export function normalizeYouTubeThumbnail(imageUrl: string | null | undefined): string {
	if (imageUrl === null || imageUrl === undefined || imageUrl.trim() === '') return '';
	const id = extractYouTubeVideoId(imageUrl);
	return id ? `https://i.ytimg.com/vi/${id}/mqdefault.jpg` : imageUrl;
}
