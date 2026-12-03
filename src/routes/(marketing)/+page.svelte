<script lang="ts">
	import Seo from '$lib/marketing/Seo.svelte';
	import Hero from '$lib/marketing/Hero.svelte';
	import Features from '$lib/marketing/Features.svelte';
	import BlogCard from '$lib/marketing/BlogCard.svelte';
	import Cta from '$lib/marketing/Cta.svelte';
	let { data } = $props();
</script>

<svelte:head>
	<!-- Signed-in people who arrive from outside (a typed address, a bookmark, another site) skip the landing page. A link
	     inside Fluly ("Fluly home", the logo, "Go to Fluly") has a same-site referrer and shows the page they asked for.
	     Reads only the non-sensitive hint written at sign-in and removed at sign-out (no uid, no token) and runs before
	     first paint. Old app links /?tab=X always move to /home?tab=X. -->
	{@html `<script>(function(){try{var q=location.search,t=/[?&]tab=/.test(q),o=document.referrer.indexOf(location.origin+'/')===0;if(t||(!o&&localStorage.getItem('fluly_web.signed_in')==='1')){location.replace('/home'+(t?q:''));}}catch(e){}})();<` + `/script>`}
</svelte:head>

<Seo title="Learn any Language Fast & Free | Immersion Method" />
<Hero />
  <Features />
  
  <section class="blog-preview">
    <div class="container">
      <div class="section-header">
        <h2>Latest from the Blog</h2>
        <a href="/blog" class="view-all">View all articles &rarr;</a>
      </div>
      
      <div class="blog-grid">
        {#each data.recentPosts as post (post.id)}
          <BlogCard title={post.title} excerpt={post.excerpt} slug={post.id} date={post.date} image={post.image} />
        {/each}
      </div>
    </div>
  </section>
  
  <Cta />

<style>
  .blog-preview {
    background-color: #151336;
  }
  
  .section-header {
    display: flex;
    justify-content: space-between;
    align-items: flex-end;
    margin-bottom: 3rem;
  }
  
  .section-header h2 {
    font-size: 2.5rem;
    margin-bottom: 0;
  }
  
  .view-all {
    font-weight: 600;
    color: var(--color-light-purple);
  }
  
  .view-all:hover {
    color: var(--color-highlight-purple);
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
    .section-header {
      flex-direction: column;
      align-items: flex-start;
      gap: 1rem;
    }
    .blog-grid {
      grid-template-columns: 1fr;
    }
  }
</style>
