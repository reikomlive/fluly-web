import { blogIndexData, translatedIndexEntries } from '$lib/server/blog-pages';

export const entries = translatedIndexEntries;
export const load = ({ params }) => blogIndexData(params.lang);
