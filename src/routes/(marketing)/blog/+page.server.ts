import { getBlogPosts } from '$lib/server/content';

export const load = async () => ({
	posts: (await getBlogPosts()).map((p) => ({
		id: p.id,
		title: p.title,
		excerpt: p.excerpt,
		date: p.date.toISOString(),
		image: p.image
	}))
});
