import { getBlogPosts } from '$lib/server/content';

export const load = async () => {
	const posts = await getBlogPosts();
	return {
		recentPosts: posts.slice(0, 3).map((p) => ({
			id: p.id,
			title: p.title,
			excerpt: p.excerpt,
			date: p.date.toISOString(),
			image: p.image
		}))
	};
};
