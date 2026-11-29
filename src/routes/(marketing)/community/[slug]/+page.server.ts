import { error } from '@sveltejs/kit';
import { getCommunityPosts } from '$lib/server/content';

export const entries = async () => (await getCommunityPosts()).map((p) => ({ slug: p.id }));

export const load = async ({ params }) => {
	const post = (await getCommunityPosts()).find((p) => p.id === params.slug);
	if (!post) error(404, 'Community not found');
	return { post };
};
