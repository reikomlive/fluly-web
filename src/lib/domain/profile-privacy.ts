// Profile privacy (docs/security-fixes-2026-11.md in the monorepo). `users/{uid}` is readable by every signed-in person, so email, birth date, exact
// location, city and payout settings live in `users/{uid}/private/profile` (owner and admin only). The public document gets `coarseLocation`:
// the position snapped to a 0.2 degree grid (about 20 km).
type Raw = Record<string, unknown>;

export const PRIVATE_FIELDS = ['email', 'birthDate', 'location', 'city', 'payoutSettings'] as const;

/** snap(v) = Number((Math.round(v * 5) / 5).toFixed(1)) */
export const snap = (v: number): number => Number((Math.round(v * 5) / 5).toFixed(1));

/** Write placeholder for a GeoPoint, materialized by the backend. */
export type GeoPlaceholder = { $geo: { lat: number; lng: number } };
export const geo = (lat: number, lng: number): GeoPlaceholder => ({ $geo: { lat, lng } });
const isGeo = (v: unknown): v is GeoPlaceholder => !!v && typeof v === 'object' && '$geo' in (v as object);
const isLatLng = (v: unknown): v is { lat: number; lng: number } => !!v && typeof v === 'object' && typeof (v as Raw).lat === 'number' && typeof (v as Raw).lng === 'number';

export interface SplitFields {
	/** For `users/{uid}`. */
	public: Raw;
	/** For `users/{uid}/private/profile` (merge). */
	private: Raw;
}

/**
 * Splits fields meant for the user document. The private ones never reach the public document; a changed `location` (a GeoPoint placeholder or
 * {lat, lng}) also sets the public `coarseLocation`, and clearing it (null) clears the coarse one. Null values for the other private fields are
 * dropped on creation (`dropNulls`), so a new profile does not write empty private values.
 */
export function splitProfileFields(fields: Raw, dropNulls = false): SplitFields {
	const pub: Raw = {};
	const priv: Raw = {};
	for (const [k, v] of Object.entries(fields)) {
		if (!(PRIVATE_FIELDS as readonly string[]).includes(k)) {
			pub[k] = v;
			continue;
		}
		if (k === 'location') {
			if (v === null) {
				if (!dropNulls) {
					priv.location = null;
					pub.coarseLocation = null;
				}
				continue;
			}
			const p = isGeo(v) ? v.$geo : isLatLng(v) ? v : null;
			if (p) {
				priv.location = geo(p.lat, p.lng);
				pub.coarseLocation = geo(snap(p.lat), snap(p.lng));
			}
			continue;
		}
		if (v === null && dropNulls) continue;
		priv[k] = v;
	}
	return { public: pub, private: priv };
}

/** The own profile: private values win, the legacy public fields are the fallback until the backfill ran. */
export function overlayPrivate(publicDoc: Raw, privateDoc: Raw | null): Raw {
	if (!privateDoc) return publicDoc;
	const out: Raw = { ...publicDoc };
	for (const k of PRIVATE_FIELDS) if (privateDoc[k] !== undefined && privateDoc[k] !== null) out[k] = privateDoc[k];
	return out;
}
