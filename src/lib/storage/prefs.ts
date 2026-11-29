// The ONLY module that knows how Flutter's shared_preferences lays out values in
// web localStorage (assumption A2): key prefix "flutter." and JSON-encoded values
// (strings are stored with their JSON quotes, string lists as JSON arrays).
// If Phase 0 shows a different layout, change this file only.

export interface PrefsStore {
	getString(key: string): string | null;
	setString(key: string, value: string): void;
	getInt(key: string): number | null;
	setInt(key: string, value: number): void;
	getBool(key: string): boolean | null;
	setBool(key: string, value: boolean): void;
	getDouble(key: string): number | null;
	setDouble(key: string, value: number): void;
	getStringList(key: string): string[] | null;
	setStringList(key: string, value: string[]): void;
	remove(key: string): void;
}

export const FLUTTER_PREFIX = 'flutter.';

interface RawStorage {
	getItem(key: string): string | null;
	setItem(key: string, value: string): void;
	removeItem(key: string): void;
}

export class FlutterPrefs implements PrefsStore {
	constructor(
		private readonly storage: RawStorage,
		private readonly prefix: string = FLUTTER_PREFIX
	) {}

	private read(key: string): unknown {
		try {
			const raw = this.storage.getItem(this.prefix + key);
			return raw === null ? undefined : JSON.parse(raw);
		} catch {
			return undefined;
		}
	}

	private write(key: string, value: unknown): void {
		try {
			this.storage.setItem(this.prefix + key, JSON.stringify(value));
		} catch {
			// Private mode or quota: preferences are a convenience, never fatal.
		}
	}

	getString(key: string): string | null {
		const v = this.read(key);
		return typeof v === 'string' ? v : null;
	}
	setString(key: string, value: string): void {
		this.write(key, value);
	}
	getInt(key: string): number | null {
		const v = this.read(key);
		return typeof v === 'number' && Number.isInteger(v) ? v : null;
	}
	setInt(key: string, value: number): void {
		this.write(key, value);
	}
	getBool(key: string): boolean | null {
		const v = this.read(key);
		return typeof v === 'boolean' ? v : null;
	}
	setBool(key: string, value: boolean): void {
		this.write(key, value);
	}
	// dart2js numbers are JS numbers, so a double 1.0 is stored as the JSON number 1 and read back the same way.
	getDouble(key: string): number | null {
		const v = this.read(key);
		return typeof v === 'number' && Number.isFinite(v) ? v : null;
	}
	setDouble(key: string, value: number): void {
		this.write(key, value);
	}
	getStringList(key: string): string[] | null {
		const v = this.read(key);
		return Array.isArray(v) && v.every((e) => typeof e === 'string') ? (v as string[]) : null;
	}
	setStringList(key: string, value: string[]): void {
		this.write(key, value);
	}
	remove(key: string): void {
		try {
			this.storage.removeItem(this.prefix + key);
		} catch {
			// ignore
		}
	}
}

/** In-memory store for tests and for environments without localStorage. */
export class MemoryPrefs implements PrefsStore {
	readonly map = new Map<string, unknown>();
	getString(key: string): string | null {
		const v = this.map.get(key);
		return typeof v === 'string' ? v : null;
	}
	setString(key: string, value: string): void {
		this.map.set(key, value);
	}
	getInt(key: string): number | null {
		const v = this.map.get(key);
		return typeof v === 'number' ? v : null;
	}
	setInt(key: string, value: number): void {
		this.map.set(key, value);
	}
	getBool(key: string): boolean | null {
		const v = this.map.get(key);
		return typeof v === 'boolean' ? v : null;
	}
	setBool(key: string, value: boolean): void {
		this.map.set(key, value);
	}
	getDouble(key: string): number | null {
		const v = this.map.get(key);
		return typeof v === 'number' ? v : null;
	}
	setDouble(key: string, value: number): void {
		this.map.set(key, value);
	}
	getStringList(key: string): string[] | null {
		const v = this.map.get(key);
		return Array.isArray(v) ? (v as string[]) : null;
	}
	setStringList(key: string, value: string[]): void {
		this.map.set(key, value);
	}
	remove(key: string): void {
		this.map.delete(key);
	}
}

let cached: PrefsStore | null = null;

/** Browser-only singleton. Falls back to memory when localStorage is unavailable. */
export function browserPrefs(): PrefsStore {
	if (cached) return cached;
	try {
		const probe = '__fluly_probe__';
		globalThis.localStorage.setItem(probe, '1');
		globalThis.localStorage.removeItem(probe);
		cached = new FlutterPrefs(globalThis.localStorage);
	} catch {
		cached = new MemoryPrefs();
	}
	return cached;
}
