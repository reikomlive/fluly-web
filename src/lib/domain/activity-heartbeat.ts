// ActivityHeartbeat (packages/shared_ui/lib/services/logger/activity_heartbeat.dart): the pure parts.

/** One beat per 15 minutes (ActivityHeartbeat.minInterval). */
export const HEARTBEAT_MIN_INTERVAL_MS = 15 * 60 * 1000;

/**
 * Where the last beat is remembered. Flutter keeps it in memory only (no preference key exists), so this key is the web's own;
 * it is stored through browserPrefs like every other preference, as `flutter.activity_heartbeat_last`.
 */
export const HEARTBEAT_PREF_KEY = 'activity_heartbeat_last';

/** Local calendar day, e.g. `2026-11-04` (dayKey). */
export function heartbeatDayKey(t: Date): string {
	return `${String(t.getFullYear()).padStart(4, '0')}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
}

/** Dart's `timeZoneOffset.inMinutes`: minutes EAST of UTC (UTC+2 is 120). JS getTimezoneOffset has the opposite sign. */
export function tzOffsetMinutes(t: Date): number {
	return -t.getTimezoneOffset() || 0;
}

export interface LastBeat {
	uid: string;
	atMs: number;
}

/** isDue: a different person, or nothing recorded, or at least the interval has passed. */
export function isHeartbeatDue(nowMs: number, last: LastBeat | null, uid: string): boolean {
	if (!last || last.uid !== uid) return true;
	return nowMs - last.atMs >= HEARTBEAT_MIN_INTERVAL_MS;
}

export function encodeLastBeat(b: LastBeat): string {
	return `${b.atMs}|${b.uid}`;
}

export function decodeLastBeat(raw: string | null): LastBeat | null {
	if (!raw) return null;
	const i = raw.indexOf('|');
	if (i < 1) return null;
	const atMs = Number(raw.slice(0, i));
	const uid = raw.slice(i + 1);
	return Number.isFinite(atMs) && uid ? { uid, atMs } : null;
}

export interface HeartbeatWrite {
	user: Record<string, unknown>;
	dayId: string;
	/** `opens` is a server-side increment(1) and the timestamps are server times; the backend adds them. */
	day: { date: string; tzOffsetMinutes: number };
}

/** The field values of both documents, minus the server-side parts (lastActiveAt, lastSeenAt, opens). */
export function buildHeartbeat(now: Date, appLocale: string | null): HeartbeatWrite {
	const tz = tzOffsetMinutes(now);
	const dayId = heartbeatDayKey(now);
	return { user: { tzOffsetMinutes: tz, ...(appLocale ? { appLocale } : {}) }, dayId, day: { date: dayId, tzOffsetMinutes: tz } };
}
