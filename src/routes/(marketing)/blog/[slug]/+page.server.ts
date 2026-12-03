import { getBlogPosts } from '$lib/server/content';
import { blogPostData } from '$lib/server/blog-pages';

export const entries = async () => (await getBlogPosts('en')).map((p) => ({ slug: p.id }));

export const load = ({ params }) => blogPostData('en', params.slug);
