// Profile photo rules of HybridStorageService.uploadProfilePicture: 1000 bytes up to 10 MB, a content type by file extension.
// The web also shrinks big pictures before uploading (longest side 1024 px), which Flutter's pickers do at 800 px.
export const MIN_PHOTO_BYTES = 1000;
export const MAX_PHOTO_BYTES = 10 * 1024 * 1024;
export const MAX_PHOTO_SIDE = 1024;

const TYPES: Record<string, string> = {
	jpg: 'image/jpeg',
	jpeg: 'image/jpeg',
	png: 'image/png',
	webp: 'image/webp',
	gif: 'image/gif',
	// only Safari can hand these over; the server accepts them as they are
	heic: 'image/heic',
	heif: 'image/heif'
};
const BY_MIME: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/heic': 'heic', 'image/heif': 'heif' };

/** The lower-case extension (no dot) the file is uploaded with: from its name, else from its MIME type; null when it is not a supported picture. */
export function photoExtension(name: string, mime = ''): string | null {
	const dot = name.lastIndexOf('.');
	const ext = dot >= 0 ? name.slice(dot + 1).toLowerCase() : '';
	if (ext in TYPES) return ext;
	return ext === '' ? (BY_MIME[mime.toLowerCase()] ?? null) : null;
}

export const photoContentType = (ext: string): string => TYPES[ext] ?? 'image/jpeg';

export type PhotoCheck = { ok: true; ext: string; contentType: string } | { ok: false; reason: 'type' | 'small' | 'large'; size: number };

export function checkPhoto(file: { name: string; type?: string; size: number }): PhotoCheck {
	const ext = photoExtension(file.name, file.type);
	if (!ext) return { ok: false, reason: 'type', size: file.size };
	if (file.size < MIN_PHOTO_BYTES) return { ok: false, reason: 'small', size: file.size };
	if (file.size > MAX_PHOTO_BYTES) return { ok: false, reason: 'large', size: file.size };
	return { ok: true, ext, contentType: photoContentType(ext) };
}

/** The size that fits within max on the longest side, keeping the aspect ratio; unchanged when it already fits. */
export function fitWithin(width: number, height: number, max = MAX_PHOTO_SIDE): { width: number; height: number } {
	const longest = Math.max(width, height);
	if (longest <= max) return { width, height };
	const k = max / longest;
	return { width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)) };
}

/** Pictures the canvas is asked to shrink: not animated GIFs, and not HEIC/HEIF (only Safari reads them, and it keeps them as they are). */
export const canDownscale = (ext: string): boolean => ext === 'jpg' || ext === 'jpeg' || ext === 'png' || ext === 'webp';
