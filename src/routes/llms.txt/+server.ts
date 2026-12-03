// /llms.txt (llmstxt.org): a plain Markdown map of the site for AI assistants and answer engines: what Fluly is, the facts
// they are most often asked (price, languages, how it works) and links to the pages worth reading and citing. Built from the same
// data as the pages, so it never goes stale.
import { getCommunityPosts, getBlogPosts } from '$lib/server/content';
import { lessonDirectory } from '$lib/server/lesson-directory';
import { LANGUAGES } from '$lib/server/sitemap';
import { BLOG_LOCALES } from '$lib/blog-i18n';

export const prerender = true;

const SITE = 'https://fluly.io';
const title = (s: string) => s[0].toUpperCase() + s.slice(1);

export const GET = async () => {
	const dir = lessonDirectory();
	const total = dir.reduce((n, l) => n + l.lessons.length, 0);
	const posts = await getBlogPosts('en');
	const groups = await getCommunityPosts();
	const translated = BLOG_LOCALES.filter((l) => l.code !== 'en');

	const body = `# Fluly

> Fluly is a language learning app (iOS, Android and web at ${SITE}) that teaches through immersion: real videos, podcasts, stories and your own content (YouTube videos, films with subtitles, e-books, articles) become interactive lessons where every word is tap-to-translate, the transcript follows the audio, and saved words come back in a spaced repetition review. It supports over 300 languages, including more than 80 African languages, and is free to use, with an optional Pro plan.

Key facts:

- Method: comprehensible input and immersion (the Birkenbihl method): understand real content in context instead of drilling grammar or multiple choice. Founded by Emmanuel Mambwe.
- Lessons: ${total.toLocaleString('en')} free public lessons in ${dir.length} languages on the web, from beginner to advanced, each with a transcript and word-by-word translation.
- Features: import any content (YouTube, films with subtitles, e-books, articles); instant word and sentence translation; sentence mode; spaced repetition flashcards (like Anki, with the sentence each word came from); pronunciation practice; live voice rooms with other learners; word games; a calibrated placement test; progress and streaks.
- Price: free. Fluly Pro removes limits and ads (unlimited imports, offline access, AI practice sentences): $9.99 per month, $19.99 for 6 months, or $99.99 once for lifetime access.
- Platforms: iPhone and iPad (App Store), Android, and the web app at ${SITE}/home (no install needed).
- Community: free WhatsApp practice groups and in-app live rooms.

## Start learning

- [All free lessons by language](${SITE}/lessons): the directory of every public lesson
${dir
	.filter((l) => l.hasPage)
	.slice(0, 40)
	.map((l) => `- [Free ${l.name} lessons](${SITE}/lessons/${l.slug}): ${l.lessons.length} lessons (${l.levels.map((x) => `${x.count} ${x.level}`).join(', ')})`)
	.join('\n')}
- [The web app](${SITE}/home): personalised lesson feed, library, review and live rooms (sign-in optional for reading)

## Product

- [Features](${SITE}/features): what Fluly does and how
- [Pricing](${SITE}/pricing): Free and Pro plans
- [About](${SITE}/about): why Fluly exists and the method behind it
- [Learn more](${SITE}/learn-more)

## Language guides

${LANGUAGES.map((l) => `- [How to learn ${title(l)} by immersion](${SITE}/language/${l}): guide, [immersion plan](${SITE}/language/${l}/immersion-guide), [common mistakes](${SITE}/language/${l}/common-mistakes), [resources](${SITE}/language/${l}/resources)`).join('\n')}

## Articles

${posts.map((p) => `- [${p.title}](${SITE}/blog/${p.id}): ${p.excerpt}`).join('\n')}

Every article is also published in ${translated.length} other languages at ${SITE}/<language code>/blog/<article> (for example ${SITE}/fr/blog and ${SITE}/ja/blog), linked with hreflang.

## Practice groups

${groups.map((g) => `- [${g.title.split('|')[0].trim()}](${SITE}/community/${g.id})`).join('\n')}

## Optional

- [Sitemap](${SITE}/sitemap-index.xml)
- [Privacy policy](${SITE}/privacy)
- [Terms of service](${SITE}/terms)
`;
	return new Response(body, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
};
