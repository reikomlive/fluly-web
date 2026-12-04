// Profile photo upload: check (1000 bytes to 10 MB), shrink big pictures on a canvas (longest side 1024 px, quality 0.85), then a one-time signed URL
// from the Supabase function `practice-upload` (kind 'profile': the bucket `profile_pictures`, `<uid>/<micros>.<ext>`), a PUT of the bytes, and
// the photoUrl on users/{uid} (and on the Firebase Auth user, as AuthUpdateUser does). Until the function is deployed the request fails and the
// person gets a plain message; nothing else on the page is affected.
import { canDownscale, checkPhoto, fitWithin, MAX_PHOTO_SIDE } from '$lib/domain/profile-photo';
import { gateway, type UploadOptions } from '$lib/features/practice/voice';
import { PUBLIC_SUPABASE_URL } from '$env/static/public';

export type PhotoErrorKind = 'type' | 'small' | 'large' | 'signed-out' | 'unavailable';
export class PhotoError extends Error {
	constructor(
		readonly kind: PhotoErrorKind,
		readonly size = 0
	) {
		super(kind);
	}
}

/** The picture to send: shrunk when it is bigger than 1024 px, otherwise (and when the browser cannot decode it) the original bytes. */
export async function preparePhoto(file: File, ext: string): Promise<{ blob: Blob; ext: string }> {
	if (!canDownscale(ext) || typeof createImageBitmap !== 'function') return { blob: file, ext };
	try {
		const bitmap = await createImageBitmap(file);
		const { width, height } = fitWithin(bitmap.width, bitmap.height, MAX_PHOTO_SIDE);
		if (width === bitmap.width && height === bitmap.height) {
			bitmap.close();
			return { blob: file, ext };
		}
		const canvas = document.createElement('canvas');
		canvas.width = width;
		canvas.height = height;
		const ctx = canvas.getContext('2d');
		if (!ctx) return { blob: file, ext };
		// keep transparency for PNG and WebP; a JPEG has none
		const type = ext === 'png' || ext === 'webp' ? 'image/webp' : 'image/jpeg';
		if (type === 'image/jpeg') {
			ctx.fillStyle = '#fff';
			ctx.fillRect(0, 0, width, height);
		}
		ctx.drawImage(bitmap, 0, 0, width, height);
		bitmap.close();
		const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, type, 0.85));
		if (!blob || blob.size === 0) return { blob: file, ext };
		// a browser that cannot write WebP answers with a PNG
		return { blob, ext: blob.type === 'image/webp' ? 'webp' : blob.type === 'image/png' ? 'png' : 'jpg' };
	} catch {
		return { blob: file, ext };
	}
}

/** Uploads the bytes through a signed URL and returns the public URL. Throws PhotoError. */
export async function uploadPhotoBytes(blob: Blob, ext: string, contentType: string, o: UploadOptions = {}): Promise<string> {
	const f = o.fetchFn ?? fetch;
	const base = o.base ?? PUBLIC_SUPABASE_URL;
	const token = await (o.getToken ?? (async () => (await (await import('../../firebase/backend')).getBackend()).getIdToken()))().catch(() => null);
	if (!token) throw new PhotoError('signed-out');
	try {
		const res = await f(`${base}/functions/v1/practice-upload`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json', ...gateway(), 'X-Fluly-Firebase-Authorization': `Bearer ${token}` },
			body: JSON.stringify({ kind: 'profile', extension: ext }),
			signal: AbortSignal.timeout(15_000)
		});
		if (!res.ok) throw new PhotoError('unavailable');
		const data = (await res.json()) as { signedUrl?: unknown; publicUrl?: unknown };
		if (typeof data.signedUrl !== 'string' || typeof data.publicUrl !== 'string') throw new PhotoError('unavailable');
		const put = await f(data.signedUrl, { method: 'PUT', headers: { ...gateway(), 'Content-Type': contentType, 'x-upsert': 'false', 'cache-control': 'max-age=86400' }, body: blob });
		if (!put.ok) throw new PhotoError('unavailable');
		return data.publicUrl;
	} catch (err) {
		if (err instanceof PhotoError) throw err;
		throw new PhotoError('unavailable');
	}
}

/** Check, shrink and upload a picked file; returns the public URL without touching the profile. Throws PhotoError. */
export async function uploadProfileImage(file: File, o: UploadOptions = {}): Promise<string> {
	const check = checkPhoto(file);
	if (!check.ok) throw new PhotoError(check.reason, check.size);
	const { blob, ext } = await preparePhoto(file, check.ext);
	const type = ext === check.ext ? check.contentType : blob.type || check.contentType;
	return uploadPhotoBytes(blob, ext, type, o);
}

/** The whole path for a picked file: rules, shrink, upload, then photoUrl on the profile document and the Auth user. Returns the new URL. Throws PhotoError. */
export async function changeProfilePhoto(file: File, uid: string, o: UploadOptions = {}): Promise<string> {
	const url = await uploadProfileImage(file, o);
	const { getBackend } = await import('$lib/firebase/backend');
	const backend = await getBackend();
	try {
		await backend.updateProfile(uid, { photoUrl: url });
	} catch {
		throw new PhotoError('unavailable');
	}
	await backend.setAuthPhotoUrl(url).catch(() => undefined);
	return url;
}
