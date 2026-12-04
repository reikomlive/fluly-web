import { describe, expect, it } from 'vitest';
import {
	buildHeartbeat,
	decodeLastBeat,
	encodeLastBeat,
	heartbeatDayKey,
	HEARTBEAT_MIN_INTERVAL_MS,
	isHeartbeatDue,
	tzOffsetMinutes
} from '../../src/lib/domain/activity-heartbeat';

describe('activity heartbeat', () => {
	it('day key is the local calendar day, zero padded', () => {
		expect(heartbeatDayKey(new Date(2026, 0, 4, 23, 59))).toBe('2026-01-04');
		expect(heartbeatDayKey(new Date(2026, 10, 14, 0, 0))).toBe('2026-11-14');
		expect(heartbeatDayKey(new Date(987, 5, 7))).toBe('0987-06-07');
	});

	it('offset is minutes east of UTC (Dart sign), the opposite of getTimezoneOffset', () => {
		const t = new Date(2026, 5, 1);
		expect(tzOffsetMinutes(t)).toBe(-t.getTimezoneOffset() || 0);
		const fake = { getTimezoneOffset: () => -120 } as Date;
		expect(tzOffsetMinutes(fake)).toBe(120);
		expect(tzOffsetMinutes({ getTimezoneOffset: () => 300 } as Date)).toBe(-300);
		expect(Object.is(tzOffsetMinutes({ getTimezoneOffset: () => 0 } as Date), 0)).toBe(true);
	});

	it('is due with no record, for another person, and from 15 minutes on', () => {
		const at = 1_000_000;
		expect(isHeartbeatDue(at, null, 'u1')).toBe(true);
		expect(isHeartbeatDue(at + 1, { uid: 'u2', atMs: at }, 'u1')).toBe(true);
		expect(isHeartbeatDue(at + HEARTBEAT_MIN_INTERVAL_MS - 1, { uid: 'u1', atMs: at }, 'u1')).toBe(false);
		expect(isHeartbeatDue(at + HEARTBEAT_MIN_INTERVAL_MS, { uid: 'u1', atMs: at }, 'u1')).toBe(true);
		expect(isHeartbeatDue(at - 5, { uid: 'u1', atMs: at }, 'u1')).toBe(false);
	});

	it('stores the last beat and ignores garbage', () => {
		expect(decodeLastBeat(encodeLastBeat({ uid: 'a|b', atMs: 42 }))).toEqual({ uid: 'a|b', atMs: 42 });
		for (const bad of [null, '', 'x', '|u', 'abc|u', '5|']) expect(decodeLastBeat(bad)).toBeNull();
	});

	it('builds both documents; the locale is left out when unknown', () => {
		const t = new Date(2026, 10, 4, 12);
		const w = buildHeartbeat(t, 'fr');
		expect(w.dayId).toBe('2026-11-04');
		expect(w.day).toEqual({ date: '2026-11-04', tzOffsetMinutes: tzOffsetMinutes(t) });
		expect(w.user).toEqual({ tzOffsetMinutes: tzOffsetMinutes(t), appLocale: 'fr' });
		expect('appLocale' in buildHeartbeat(t, null).user).toBe(false);
	});
});
