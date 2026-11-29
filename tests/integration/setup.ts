// The code under test reads localStorage through browserPrefs(): give the Node process an in-memory one.
class MemoryStorage {
	private m = new Map<string, string>();
	get length() { return this.m.size; }
	key(i: number) { return [...this.m.keys()][i] ?? null; }
	getItem(k: string) { return this.m.get(k) ?? null; }
	setItem(k: string, v: string) { this.m.set(k, String(v)); }
	removeItem(k: string) { this.m.delete(k); }
	clear() { this.m.clear(); }
}
(globalThis as unknown as { localStorage: MemoryStorage }).localStorage = new MemoryStorage();
process.env.FIRESTORE_REST_BASE = `http://${process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8080'}/v1/projects/demo-fluly/databases/(default)/documents`;
