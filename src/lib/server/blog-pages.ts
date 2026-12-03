// The data the blog routes hand their views, shared by the English (/blog) and translated (/<code>/blog) routes.
import { error } from '@sveltejs/kit';
import { BLOG_LOCALES, SOURCE_LOCALE } from '../blog-i18n';
import { getAllBlogPosts, getBlogPosts } from './content';

export async function blogIndexData(locale: string) {
	const posts = await getBlogPosts(locale);
	if (posts.length === 0) error(404, 'Not found');
	const all = await getAllBlogPosts();
	return {
		locale,
		posts: posts.map((p) => ({ id: p.id, title: p.title, excerpt: p.excerpt, date: p.date.toISOString(), image: p.image })),
		// languages with at least one article
		locales: BLOG_LOCALES.map((l) => l.code).filter((code) => all.some((p) => p.locale === code))
	};
}

export async function blogPostData(locale: string, slug: string) {
	const post = (await getBlogPosts(locale)).find((p) => p.id === slug);
	if (!post) error(404, 'Post not found');
	return {
		post: {
			id: post.id,
			locale: post.locale,
			locales: post.locales,
			title: post.title,
			excerpt: post.excerpt,
			date: post.date.toISOString(),
			html: post.html,
			lessons: post.lessons,
			review: post.review
		}
	};
}

/** Prerender entries: every translated language that has articles, and every translation. */
export async function translatedIndexEntries() {
	const all = await getAllBlogPosts();
	return [...new Set(all.filter((p) => p.locale !== SOURCE_LOCALE).map((p) => p.locale))].map((lang) => ({ lang }));
}
export async function translatedPostEntries() {
	return (await getAllBlogPosts()).filter((p) => p.locale !== SOURCE_LOCALE).map((p) => ({ lang: p.locale, slug: p.id }));
}
