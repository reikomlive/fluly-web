import { blogPostData, translatedPostEntries } from '$lib/server/blog-pages';

export const entries = translatedPostEntries;
export const load = ({ params }) => blogPostData(params.lang, params.slug);
