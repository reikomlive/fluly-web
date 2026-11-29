// Nearby (LocationService.getNearbyUsers, packages/shared_ui/lib/services/people/location_service.dart), with the privacy rules of the
// November 2026 security fixes: only the public `coarseLocation` (a 0.2 degree grid, about 20 km) is queried, plus the legacy `location`
// of accounts the backfill has not reached. Positions of other people are used for the box test inside the backend and are never returned:
// the result is a list of PersonCards. The person's own position is snapped to the grid before it is used or stored, so no precise
// location is ever stored or shown by the web.
import { toPersonCard, type PersonCard } from './people';
import { snap } from './profile-privacy';

type Raw = Record<string, unknown>;
export interface LatLng {
	lat: number;
	lng: number;
}
export interface Box {
	minLat: number;
	maxLat: number;
	minLng: number;
	maxLng: number;
}

export const NEARBY_RADIUS_KM = 300;
/** The query limits of Flutter: 60 per box query, 40 for the country fallback. */
export const NEARBY_BOX_LIMIT = 60;
export const NEARBY_COUNTRY_LIMIT = 40;

/** A GeoPoint as the web sees it ({latitude, longitude}), as the SDK's private fields, or {lat, lng}. */
export function geoOf(v: unknown): LatLng | null {
	if (!v || typeof v !== 'object') return null;
	const o = v as Raw;
	const lat = typeof o.latitude === 'number' ? o.latitude : typeof o._lat === 'number' ? o._lat : typeof o.lat === 'number' ? o.lat : null;
	const lng = typeof o.longitude === 'number' ? o.longitude : typeof o._long === 'number' ? o._long : typeof o.lng === 'number' ? o.lng : null;
	return lat === null || lng === null || !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180 ? null : { lat, lng };
}

export const snapPoint = (p: LatLng): LatLng => ({ lat: snap(p.lat), lng: snap(p.lng) });

/** The centre of the person's search: the public coarse position, else the snapped legacy or private position. Never an unsnapped value. */
export function coarseCenter(doc: Raw): LatLng | null {
	const coarse = geoOf(doc.coarseLocation);
	if (coarse) return snapPoint(coarse);
	const exact = geoOf(doc.location);
	return exact ? snapPoint(exact) : null;
}

/** latDelta = radius / 111; lngDelta = radius / (111 cos(lat)) as in Flutter (which uses a Taylor approximation of cos). Clamped to valid GeoPoint ranges. */
export function boundingBox(center: LatLng, radiusKm: number = NEARBY_RADIUS_KM): Box {
	const latDelta = radiusKm / 111;
	const lngDelta = radiusKm / (111 * Math.max(0.01, Math.cos((center.lat * Math.PI) / 180)));
	return { minLat: Math.max(-90, center.lat - latDelta), maxLat: Math.min(90, center.lat + latDelta), minLng: center.lng - lngDelta, maxLng: center.lng + lngDelta };
}

/** Firestore filters on the latitude range only (one inequality field); the longitude is tested here. */
export const inBox = (p: LatLng, b: Box) => p.lat >= b.minLat && p.lat <= b.maxLat && p.lng >= b.minLng && p.lng <= b.maxLng;

export interface UserDoc {
	id: string;
	data: Raw;
}

const keep = (d: UserDoc, me: string, blocked: readonly string[]) => d.id !== me && !blocked.includes(d.id);

/** Documents of one box query on `field`: not me, not blocked, with a position inside the box. */
export function inBoxCards(docs: readonly UserDoc[], field: 'coarseLocation' | 'location', box: Box, me: string, blocked: readonly string[]): PersonCard[] {
	return docs
		.filter((d) => {
			if (!keep(d, me, blocked)) return false;
			const p = geoOf(d.data[field]);
			return p !== null && inBox(p, box);
		})
		.map((d) => toPersonCard(d.id, d.data));
}

/** The country fallback: not me, not blocked. PeopleScreen then keeps only people who have a position (`coarseLocation ?? location != null`). */
export function countryCards(docs: readonly UserDoc[], me: string, blocked: readonly string[]): PersonCard[] {
	return docs.filter((d) => keep(d, me, blocked) && (geoOf(d.data.coarseLocation) !== null || geoOf(d.data.location) !== null)).map((d) => toPersonCard(d.id, d.data));
}

export function mergeById(lists: readonly PersonCard[][]): PersonCard[] {
	const byId = new Map<string, PersonCard>();
	for (const list of lists) for (const c of list) if (!byId.has(c.id)) byId.set(c.id, c);
	return [...byId.values()];
}

export interface NearbyQuery {
	me: string;
	blocked: readonly string[];
	center: LatLng | null;
	countryCode: string | null;
}

/** The two reads of the algorithm, so the real backend (Firestore) and the fake share the decision: boxes first, the country when they are empty. */
export interface NearbySource {
	box(field: 'coarseLocation' | 'location', box: Box): Promise<UserDoc[]>;
	country(code: string): Promise<UserDoc[]>;
}

export async function nearbyPeople(q: NearbyQuery, src: NearbySource): Promise<PersonCard[]> {
	if (q.center) {
		const box = boundingBox(q.center);
		const lists = await Promise.all((['coarseLocation', 'location'] as const).map((f) => src.box(f, box).then((docs) => inBoxCards(docs, f, box, q.me, q.blocked)).catch(() => [])));
		const found = mergeById(lists);
		if (found.length > 0) return found;
	}
	// Flutter falls back to the country 'US' when the person has none; the web asks for a country instead.
	if (!q.countryCode) return [];
	try {
		return countryCards(await src.country(q.countryCode), q.me, q.blocked);
	} catch {
		return [];
	}
}
