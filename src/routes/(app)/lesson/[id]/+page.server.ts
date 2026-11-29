import { getCatalogIds } from '$lib/server/catalog';

// Every bundled lesson is prerendered to static HTML. Only page options and entries live here: there is no server `load`, so
// in-app navigation never requests /lesson/<id>/__data.json (a static host has none for a Firestore lesson). The data comes
// from the universal load in +page.ts, which reads the bundled JSON or, in the browser, Firestore.
export const prerender = true;

export const entries = () => getCatalogIds().map((id) => ({ id }));
