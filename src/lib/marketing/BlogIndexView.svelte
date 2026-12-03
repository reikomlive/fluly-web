<script lang="ts">
	// The blog index in one language (/blog, /<code>/blog), with links to the other languages.
	import Seo from '$lib/marketing/Seo.svelte';
	import LanguageMenu from '$lib/marketing/LanguageMenu.svelte';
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
        <LanguageMenu items={others.map((l) => ({ code: l.code, name: l.name, href: blogPath(l.code) }))} current={locale} label={bt('readIn')} testid="blog-languages" />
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




</style>
