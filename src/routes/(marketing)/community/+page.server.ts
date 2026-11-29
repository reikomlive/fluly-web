import { getCommunityPosts } from '$lib/server/content';

export const load = async () => ({
	communities: (await getCommunityPosts()).map(({ html: _html, ...rest }) => rest)
});
