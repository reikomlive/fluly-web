<script lang="ts">
	// The blog index in one language (/blog, /<code>/blog), with links to the other languages.
	import Seo from '$lib/marketing/Seo.svelte';
	import BlogCard from '$lib/marketing/BlogCard.svelte';
	import { BLOG_LOCALES, blogAlternates, blogLocale, blogPath, blogText } from '$lib/blog-i18n';

	interface Post {
		id: string;
		title: string;
		excerpt: string;
		date: string;
		image?: string;
	}
	let { posts, locale, locales }: { posts: Post[]; locale: string; locales: string[] } = $props();
	const bt = (k: Parameters<typeof blogText>[1]) => blogText(locale, k);
	const others = $derived(BLOG_LOCALES.filter((l) => locales.includes(l.code)));
</script>

<Seo title={bt('blogSeoTitle')} description={bt('blogSeoDescription')} lang={locale} alternates={blogAlternates('https://fluly.io', locales)} />
<div class="blog-header glow-purple">
    <div class="container">
      <h1>{bt('blogHeading')}</h1>
      <p>{bt('blogIntro')}</p>
      {#if others.length > 1}
        <nav class="langs" aria-label={bt('readIn')} data-testid="blog-languages">
          {#each others as l (l.code)}
            <a href={blogPath(l.code)} hreflang={l.code} lang={l.code} aria-current={l.code === locale ? 'true' : undefined}>{l.name}</a>
          {/each}
        </nav>
      {/if}
    </div>
  </div>

  <section class="blog-list">
    <div class="container">
      <div class="blog-grid">
        {#each posts as post (post.id)}
          <BlogCard title={post.title} excerpt={post.excerpt} href={blogPath(locale, post.id)} date={post.date} image={post.image} dateLocale={blogLocale(locale).dateLocale} readLabel={bt('readArticle')} />
        {/each}
      </div>
    </div>
  </section>

<style>
  .blog-header {
    padding: 6rem 0 4rem;
    text-align: center;
    border-bottom: 1px solid var(--color-detail-indigo);
  }
  
  .blog-header h1 {
    font-size: 3.5rem;
    margin-bottom: 1rem;
  }
  
  .blog-header p {
    font-size: 1.25rem;
    color: #CBD5E1;
    max-width: 600px;
    margin: 0 auto;
  }
  
  .blog-list {
    background-color: var(--color-deep-indigo);
  }
  
  .blog-grid {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 2rem;
  }
  
  @media (max-width: 992px) {
    .blog-grid {
      grid-template-columns: repeat(2, 1fr);
    }
  }
  
  @media (max-width: 768px) {
    .blog-grid {
      grid-template-columns: 1fr;
    }
  }

  .langs {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: center;
    margin-top: 1.5rem;
    justify-content: center;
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
