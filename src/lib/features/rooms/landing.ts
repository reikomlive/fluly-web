// web_room_landing.html: the room id in the path, the platform from the user agent, the deep link of the app.
export function roomIdFromPath(path: string): string | null {
	return /^\/r\/([a-zA-Z0-9_-]+)\/?$/.exec(path)?.[1] ?? null;
}
export function platformOf(userAgent: string): 'ios' | 'android' | 'web' {
	const ua = userAgent.toLowerCase();
	if (/iphone|ipad|ipod/.test(ua)) return 'ios';
	if (/android/.test(ua)) return 'android';
	return 'web';
}
export function appLink(roomId: string, platform: 'ios' | 'android' | 'web'): string {
	return platform === 'web' ? `/speak/room/${encodeURIComponent(roomId)}` : `linguaflow://speak/room/${roomId}`;
}
