import { error } from '@sveltejs/kit';
import { getBlogPosts } from '$lib/server/content';

export const entries = async () => (await getBlogPosts()).map((p) => ({ slug: p.id }));

export const load = async ({ params }) => {
	const post = (await getBlogPosts()).find((p) => p.id === params.slug);
	if (!post) error(404, 'Post not found');
	return { post: { id: post.id, title: post.title, excerpt: post.excerpt, date: post.date.toISOString(), html: post.html, lessons: post.lessons, review: post.review } };
};
