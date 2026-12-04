// The IndexedDB side of offline audio. Same database, version, store and record shape as Flutter Web: database `fluly_offline_audio_v1`,
// object store `audio` with no key path, one Blob per download under the download id (audioDownloadId).
import { DB_NAME, STORE_NAME } from './keys';

let db: Promise<IDBDatabase> | null = null;

function request<T>(r: IDBRequest<T>): Promise<T> {
	return new Promise((resolve, reject) => {
		r.onsuccess = () => resolve(r.result);
		r.onerror = () => reject(r.error ?? new Error('Browser storage request failed.'));
	});
}

function done(tx: IDBTransaction): Promise<void> {
	return new Promise((resolve, reject) => {
		tx.oncomplete = () => resolve();
		tx.onerror = () => reject(tx.error ?? new Error('Browser storage transaction failed.'));
		tx.onabort = () => reject(tx.error ?? new Error('Browser storage transaction was canceled.'));
	});
}

export function openStore(): Promise<IDBDatabase> {
	db ??= new Promise<IDBDatabase>((resolve, reject) => {
		const open = indexedDB.open(DB_NAME, 1);
		open.onupgradeneeded = () => {
			if (!open.result.objectStoreNames.contains(STORE_NAME)) open.result.createObjectStore(STORE_NAME);
		};
		open.onsuccess = () => resolve(open.result);
		open.onerror = () => reject(open.error ?? new Error('Browser storage is unavailable.'));
	}).catch((e) => {
		db = null; // try again next time (private windows can refuse once)
		throw e;
	});
	return db;
}

export async function readBlob(key: string): Promise<Blob | null> {
	const d = await openStore();
	const v = await request(d.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).get(key));
	return v instanceof Blob ? v : null;
}

export async function writeBlob(key: string, blob: Blob): Promise<void> {
	const d = await openStore();
	const tx = d.transaction(STORE_NAME, 'readwrite');
	const finished = done(tx);
	tx.objectStore(STORE_NAME).put(blob, key);
	await finished;
}

export async function deleteBlob(key: string): Promise<void> {
	const d = await openStore();
	const tx = d.transaction(STORE_NAME, 'readwrite');
	const finished = done(tx);
	tx.objectStore(STORE_NAME).delete(key);
	await finished;
}
