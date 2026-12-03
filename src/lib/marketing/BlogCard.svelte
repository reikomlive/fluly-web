<script lang="ts">
	interface Props {
		title: string;
		excerpt: string;
		/** English article slug (links to /blog/<slug>); or pass `href` for another language. */
		slug?: string;
		href?: string;
		date: string;
		image?: string;
		dateLocale?: string;
		readLabel?: string;
	}
	let { title, excerpt, slug, href, date, image, dateLocale = 'en-US', readLabel = 'Read article' }: Props = $props();
	const formatted = $derived(new Date(date).toLocaleDateString(dateLocale, { month: 'long', day: 'numeric', year: 'numeric' }));
	const link = $derived(href ?? `/blog/${slug}`);
</script>

<article class="blog-card">
	<a href={link} class="card-link">
		<div class="card-image-placeholder">
			{#if image}
				<img src={image} alt={title} width="800" height="400" loading="lazy" decoding="async" class="card-image" />
			{:else}
				<span>Fluly Blog</span>
			{/if}
		</div>
		<div class="card-content">
			<time datetime={date}>{formatted}</time>
			<h3>{title}</h3>
			<p>{excerpt}</p>
			<span class="read-more">{readLabel} <span class="dir-arrow" aria-hidden="true">&rarr;</span></span>
		</div>
	</a>
</article>

<style>
  .blog-card {
    background-color: var(--m-bg-raised);
    border-radius: 16px;
    overflow: hidden;
    transition: transform 0.3s ease, box-shadow 0.3s ease;
    border: 1px solid rgb(var(--m-ink) / 0.05);
    height: 100%;
    display: flex;
    flex-direction: column;
  }
  
  .blog-card:hover {
    transform: translateY(-5px);
    box-shadow: 0 10px 30px rgba(0, 0, 0, 0.2);
  }
  
  .card-link {
    display: flex;
    flex-direction: column;
    height: 100%;
    color: inherit;
    text-decoration: none;
  }
  
  .card-image-placeholder {
    height: 200px;
    background: linear-gradient(135deg, var(--color-brand-purple), var(--color-light-purple));
    display: flex;
    align-items: center;
    justify-content: center;
    color: white;
    font-weight: bold;
    font-size: 1.25rem;
    overflow: hidden;
  }

  :global(.card-image) {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  
  .card-content {
    padding: 1.5rem;
    flex-grow: 1;
    display: flex;
    flex-direction: column;
  }
  
  time {
    font-size: 0.875rem;
    color: var(--color-brand-gold);
    display: block;
    margin-bottom: 0.5rem;
  }
  
  h3 {
    font-size: 1.25rem;
    margin-bottom: 1rem;
    color: var(--m-heading);
  }
  
  p {
    font-size: 1rem;
    color: var(--m-muted);
    margin-bottom: 1.5rem;
    flex-grow: 1;
    display: -webkit-box;
    -webkit-line-clamp: 3;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  
  .read-more {
    color: var(--color-light-purple);
    font-weight: 600;
    margin-top: auto;
  }
</style>
