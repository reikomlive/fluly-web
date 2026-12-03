<script lang="ts">
	import Seo from '$lib/marketing/Seo.svelte';
	import Cta from '$lib/marketing/Cta.svelte';
	import ArticlePractice from '$lib/marketing/ArticlePractice.svelte';
	let { data } = $props();
	const formattedDate = $derived(
		new Date(data.post.date).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })
	);
</script>

<Seo
	title={data.post.title}
	description={data.post.excerpt}
	isBlogPost={true}
	publishDate={new Date(data.post.date)}
	excerpt={data.post.excerpt}
	slug={data.post.id}
/>
<article class="blog-post">
    <header class="post-header glow-purple">
      <div class="container post-container">
        <a href="/blog" class="back-link">&larr; Back to blog</a>
        <time datetime={data.post.date}>{formattedDate}</time>
        <h1>{data.post.title}</h1>
        {#if data.post.lessons.length}
          <a class="jump" href="#practice" data-testid="article-jump">Practise this in a real lesson <span aria-hidden="true">&darr;</span></a>
        {/if}
      </div>
    </header>

    <div class="container post-container">
      <div class="post-content">
        {@html data.post.html}
      </div>
      {#if data.post.lessons.length}<ArticlePractice lessons={data.post.lessons} review={data.post.review} />{/if}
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
</style>
