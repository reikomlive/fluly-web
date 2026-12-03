<script lang="ts">
	// One article in one language (/blog/<slug>, /<code>/blog/<slug>): hreflang links to its other versions, a language
	// switch, and the practice section with real lessons.
	import Seo from '$lib/marketing/Seo.svelte';
	import Cta from '$lib/marketing/Cta.svelte';
	import ArticlePractice from '$lib/marketing/ArticlePractice.svelte';
	import { BLOG_LOCALES, blogAlternates, blogLocale, blogPath, blogText } from '$lib/blog-i18n';
	import type { BlogLesson } from '$lib/server/content';

	interface Post {
		id: string;
		locale: string;
		locales: string[];
		title: string;
		excerpt: string;
		date: string;
		html: string;
		lessons: BlogLesson[];
		review: boolean;
	}
	let { post }: { post: Post } = $props();
	const bt = (k: Parameters<typeof blogText>[1]) => blogText(post.locale, k);
	const formattedDate = $derived(new Date(post.date).toLocaleDateString(blogLocale(post.locale).dateLocale, { month: 'long', day: 'numeric', year: 'numeric' }));
	const versions = $derived(BLOG_LOCALES.filter((l) => post.locales.includes(l.code)));
</script>

<Seo
	title={post.title}
	description={post.excerpt}
	isBlogPost={true}
	publishDate={new Date(post.date)}
	excerpt={post.excerpt}
	slug={blogPath(post.locale, post.id)}
	lang={post.locale}
	alternates={blogAlternates('https://fluly.io', post.locales, post.id)}
/>
<article class="blog-post">
    <header class="post-header glow-purple">
      <div class="container post-container">
        <a href={blogPath(post.locale)} class="back-link">&larr; {bt('backToBlog')}</a>
        <time datetime={post.date}>{formattedDate}</time>
        <h1>{post.title}</h1>
        {#if post.lessons.length}
          <a class="jump" href="#practice" data-testid="article-jump">{bt('jumpToPractice')} <span aria-hidden="true">&darr;</span></a>
        {/if}
        {#if versions.length > 1}
          <nav class="langs" aria-label={bt('readIn')} data-testid="article-languages">
            <span>{bt('readIn')}:</span>
            {#each versions as l (l.code)}
              <a href={blogPath(l.code, post.id)} hreflang={l.code} lang={l.code} aria-current={l.code === post.locale ? 'true' : undefined}>{l.name}</a>
            {/each}
          </nav>
        {/if}
      </div>
    </header>

    <div class="container post-container">
      <div class="post-content">
        {@html post.html}
      </div>
      {#if post.lessons.length}<ArticlePractice lessons={post.lessons} review={post.review} locale={post.locale} />{/if}
    </div>
  </article>

  <Cta />

<style>
  .post-header {
    padding: 6rem 0 4rem;
    background-color: #11102A;
    border-bottom: 1px solid var(--color-detail-indigo);
    margin-bottom: 4rem;
  }
  
  .post-container {
    max-width: 800px;
    margin: 0 auto;
  }
  
  .back-link {
    display: inline-block;
    margin-bottom: 2rem;
    color: var(--color-light-purple);
    font-weight: 600;
  }
  
  .back-link:hover {
    color: var(--color-highlight-purple);
  }
  
  .jump {
    display: inline-flex;
    gap: 0.4rem;
    margin-top: 1.5rem;
    padding: 0.5rem 1rem;
    font-size: 0.95rem;
    font-weight: 600;
    color: #fff;
    background: rgba(124, 92, 255, 0.25);
    border: 1px solid rgba(124, 92, 255, 0.5);
    border-radius: 999px;
  }

  .jump:hover {
    background: rgba(124, 92, 255, 0.4);
  }

  .post-header time {
    display: block;
    color: var(--color-brand-gold);
    margin-bottom: 1rem;
    font-weight: 600;
  }
  
  .post-header h1 {
    font-size: 3.5rem;
    margin-bottom: 0;
    line-height: 1.1;
  }
  
  .post-content {
    font-size: 1.125rem;
    color: #E2E8F0;
    line-height: 1.8;
  }
  
  /* Apply global styles to markdown content within .post-content */
  .post-content :global(h2) {
    font-size: 2rem;
    margin-top: 3rem;
    margin-bottom: 1.5rem;
    color: #FFFFFF;
  }
  
  .post-content :global(h3) {
    font-size: 1.5rem;
    margin-top: 2.5rem;
    margin-bottom: 1rem;
    color: #FFFFFF;
  }
  
  .post-content :global(p) {
    margin-bottom: 1.5rem;
  }

  .post-content :global(ul), .post-content :global(ol) {
    margin-bottom: 1.5rem;
    padding-left: 1.5rem;
  }

  .post-content :global(li) {
    margin-bottom: 0.5rem;
  }

  /* Image styles */
  .post-content :global(img) {
    width: 100%;
    border-radius: 12px;
    margin: 2rem 0;
    border: 1px solid rgba(255, 255, 255, 0.08);
  }

  .post-content :global(figure) {
    margin: 2rem 0;
  }

  .post-content :global(figcaption) {
    text-align: center;
    font-size: 0.875rem;
    color: #64748B;
    margin-top: 0.5rem;
  }
  
  @media (max-width: 768px) {
    .post-header h1 {
      font-size: 2.5rem;
    }
  }

  .langs {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: center;
    margin-top: 1.5rem;
    font-size: 0.9rem;
    color: #94a3b8;
  }

  .langs a {
    padding: 0.2rem 0.7rem;
    color: #e2e8f0;
    border: 1px solid rgba(255, 255, 255, 0.12);
    border-radius: 999px;
  }

  .langs a:hover {
    border-color: var(--color-light-purple);
  }

  .langs a[aria-current='true'] {
    color: #fff;
    background: rgba(124, 92, 255, 0.3);
    border-color: rgba(124, 92, 255, 0.6);
  }
</style>
