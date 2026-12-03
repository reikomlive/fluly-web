<script lang="ts">
	import Seo from '$lib/marketing/Seo.svelte';
	let { data } = $props();
</script>

<svelte:head>
	<!-- /community is the Groups page (the WhatsApp groups) for everyone. Only an old app link to a post or lesson discussion
	     (/community?post=... or ?lesson=..., Flutter's /community) goes on to the in-app feed for signed-in people. Same inline hint
	     check as the landing page: no framework JS, runs before first paint. -->
	{@html `<script>(function(){try{if(/[?&](post|lesson)=/.test(location.search)&&localStorage.getItem('fluly_web.signed_in')==='1'){location.replace('/community/feed'+location.search);}}catch(e){}})();<` + `/script>`}
</svelte:head>

<Seo title="Language Learning WhatsApp Groups | Join Our Community" description="Join active WhatsApp groups for learning languages with native speakers. Practice your target language daily with real people in supportive language learning communities." />
<main class="community-container">

    <!-- Hero -->
    <section class="communities-hero">
      <div class="container">
        <span class="hero-badge">Community</span>
        <h1>Learn Languages on WhatsApp with Our Community</h1>
        <p class="lead">
          Join active <strong>WhatsApp groups for language learning</strong> where you can practice your target language daily with native speakers and learners worldwide. Find your language community, practice real conversations, and accelerate your fluency on WhatsApp.
        </p>
      </div>
    </section>

    <!-- Communities List -->
    <section class="communities-section">
      <div class="container">
        {#if data.communities.length > 0}
          <div class="communities-grid">
            {#each data.communities as community (community.id)}
              <a href={`/community/${community.id}`} class="community-card">
                <div class="community-card__header">
                  <h3>{community.title}</h3>
                  <span class="language-tag">{community.language}</span>
                </div>
                <p class="community-card__description">
                  {community.description}
                </p>
                {#if community.whatsappLink}
                  <div class="community-card__cta">
                    💬 Join on WhatsApp →
                  </div>
                {/if}
              </a>
            {/each}
          </div>
        {:else}
          <div class="no-communities">
            <p>Communities coming soon! Check back later.</p>
          </div>
        {/if}
      </div>
    </section>

  </main>

<style>
  .community-container {
    background-color: var(--m-bg);
    color: var(--m-text);
  }

  .container {
    max-width: 1100px;
    margin: 0 auto;
    padding: 0 1.5rem;
  }

  /* -------------------------------------------------- */
  /*  HERO                                              */
  /* -------------------------------------------------- */
  .communities-hero {
    padding: 8rem 1.5rem 5rem;
    text-align: center;
    background: linear-gradient(160deg, var(--m-bg-raised) 0%, var(--m-bg) 100%);
    border-bottom: 1px solid rgb(var(--m-ink) / 0.06);
  }

  .hero-badge {
    display: inline-block;
    font-size: 0.75rem;
    font-weight: 700;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--m-accent-2);
    background: rgba(91,82,240,0.12);
    border: 1px solid rgba(91,82,240,0.22);
    border-radius: 9999px;
    padding: 0.35rem 1rem;
    margin-bottom: 1.5rem;
  }

  .communities-hero h1 {
    font-size: 3rem;
    font-weight: 800;
    line-height: 1.1;
    letter-spacing: -0.02em;
    margin-bottom: 1.5rem;
    color: var(--m-heading);
    max-width: 800px;
    margin-left: auto;
    margin-right: auto;
  }

  .lead {
    font-size: 1.2rem;
    max-width: 680px;
    margin: 0 auto;
    color: var(--m-muted);
    line-height: 1.8;
  }

  /* -------------------------------------------------- */
  /*  COMMUNITIES GRID                                  */
  /* -------------------------------------------------- */
  .communities-section {
    padding: 5rem 1.5rem;
    min-height: 60vh;
  }

  .communities-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
    gap: 2rem;
  }

  .community-card {
    background: rgba(91, 82, 240, 0.06);
    border: 1px solid rgba(91, 82, 240, 0.18);
    border-radius: 16px;
    padding: 2rem;
    text-decoration: none;
    color: inherit;
    transition: all 0.3s ease;
    display: flex;
    flex-direction: column;
    gap: 1rem;
  }

  .community-card:hover {
    background: rgba(91, 82, 240, 0.12);
    border-color: rgba(91, 82, 240, 0.35);
    transform: translateY(-4px);
    box-shadow: 0 12px 24px rgba(91, 82, 240, 0.15);
  }

  .community-card__header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
  }

  .community-card h3 {
    font-size: 1.5rem;
    font-weight: 700;
    color: var(--m-heading);
    margin: 0;
  }

  .language-tag {
    display: inline-block;
    background: rgba(252, 211, 77, 0.15);
    color: var(--m-gold-text);
    padding: 0.25rem 0.75rem;
    border-radius: 999px;
    font-size: 0.75rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    white-space: nowrap;
  }

  .community-card__description {
    color: var(--m-muted);
    line-height: 1.6;
    margin: 0;
    flex-grow: 1;
  }

  .community-card__cta {
    color: var(--color-light-purple, #7C6FFF);
    font-weight: 600;
    display: flex;
    align-items: center;
    gap: 0.5rem;
    transition: gap 0.3s ease;
  }

  .community-card:hover .community-card__cta {
    gap: 0.75rem;
  }

  .no-communities {
    text-align: center;
    padding: 3rem;
    color: var(--m-muted);
    font-size: 1.1rem;
  }

  /* -------------------------------------------------- */
  /*  RESPONSIVE                                        */
  /* -------------------------------------------------- */
  @media (max-width: 768px) {
    .communities-hero h1 {
      font-size: 2rem;
    }

    .lead {
      font-size: 1rem;
    }

    .communities-grid {
      grid-template-columns: 1fr;
    }
  }
</style>
