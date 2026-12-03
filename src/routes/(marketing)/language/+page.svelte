<script lang="ts">
	import Seo from '$lib/marketing/Seo.svelte';
	import Cta from '$lib/marketing/Cta.svelte';
	const title = "Learn Languages Through Immersion";
	const description = "Choose a language and discover how to achieve fluency faster through the immersion method. Stop studying textbooks and start experiencing.";
</script>

<Seo title={title} description={description} isBlogPost={false} slug="/language" />

  <article class="blog-post">
    <header class="post-header glow-purple">
      <div class="container post-container">
        <h1>{title}</h1>
        <p style="color: var(--m-muted); font-size: 1.2rem; margin-top: 1rem;">
          Select a language below to access tailored immersion guides, resources, and common pitfalls to avoid. More languages are added regularly!
          Or jump straight in: <a href="/lessons" style="color: var(--m-accent-2); font-weight: 600;">browse free lessons in every language</a>.
        </p>
      </div>
    </header>

    <div class="container post-container">
      <div class="post-content">
        <div class="language-grid">
          <a href="/language/english" class="language-card">
            <span class="flag">🇬🇧</span>
            <h2>English</h2>
            <p>Overcome phrasal verbs, connected speech, and unpredictable pronunciation.</p>
          </a>
          <a href="/language/french" class="language-card">
            <span class="flag">🇫🇷</span>
            <h2>French</h2>
            <p>Master liaisons, nasal vowels, and real-world conversation.</p>
          </a>
          <a href="/language/spanish" class="language-card">
            <span class="flag">🇪🇸</span>
            <h2>Spanish</h2>
            <p>Master the subjunctive, ser vs estar, and real-world regional fluency.</p>
          </a>
          <a href="/language/german" class="language-card">
            <span class="flag">🇩🇪</span>
            <h2>German</h2>
            <p>Conquer case endings, compound nouns, and verb-final sentences through immersion.</p>
          </a>
          <a href="/language/italian" class="language-card">
            <span class="flag">🇮🇹</span>
            <h2>Italian</h2>
            <p>Navigate pronunciation rules, verb conjugations, and regional accents.</p>
          </a>
          <a href="/language/portuguese" class="language-card">
            <span class="flag">🇧🇷</span>
            <h2>Portuguese</h2>
            <p>Understand Brazilian vs European Portuguese and nasal vowel sounds.</p>
          </a>
          <a href="/language/russian" class="language-card">
            <span class="flag">🇷🇺</span>
            <h2>Russian</h2>
            <p>Master Cyrillic script, case systems, and guttural consonants.</p>
          </a>
          <a href="/language/chinese" class="language-card">
            <span class="flag">🇨🇳</span>
            <h2>Chinese</h2>
            <p>Learn how to naturally acquire Chinese by immersing yourself in tones and characters.</p>
          </a>
          <a href="/language/japanese" class="language-card">
            <span class="flag">🇯🇵</span>
            <h2>Japanese</h2>
            <p>Overcome kanji anxiety, pitch accent confusion, and grammar hurdles.</p>
          </a>
          <a href="/language/korean" class="language-card">
            <span class="flag">🇰🇷</span>
            <h2>Korean</h2>
            <p>Build fluency through Hangul, formal speech levels, and real-world media.</p>
          </a>
          <a href="/language/arabic" class="language-card">
            <span class="flag">🇸🇦</span>
            <h2>Arabic</h2>
            <p>Navigate Modern Standard Arabic and regional dialects through immersion.</p>
          </a>
          <a href="/language/hindi" class="language-card">
            <span class="flag">🇮🇳</span>
            <h2>Hindi</h2>
            <p>Master Devanagari script, verb conjugations, and cultural nuances.</p>
          </a>
          <a href="/language/swahili" class="language-card">
            <span class="flag">🇰🇪</span>
            <h2>Swahili</h2>
            <p>Build fluency through bantu grammar patterns and East African media.</p>
          </a>
        </div>
      </div>
    </div>
  </article>

  <Cta />

<style>
  .post-header {
    padding: 6rem 0 4rem;
    background-color: var(--m-bg-deep);
    border-bottom: 1px solid var(--m-bg-raised);
    margin-bottom: 4rem;
    text-align: center;
  }
  
  .post-container {
    max-width: 800px;
    margin: 0 auto;
  }
  
  .post-header h1 {
    font-size: 3.5rem;
    margin-bottom: 0;
    line-height: 1.1;
  }
  
  .language-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
    gap: 1.5rem;
    margin-top: 2rem;
    margin-bottom: 4rem;
  }

  .language-card {
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    background: rgba(168, 157, 255, 0.05);
    border: 1px solid rgba(168, 157, 255, 0.1);
    border-radius: 12px;
    padding: 1.75rem 1.5rem;
    text-decoration: none;
    transition: all 0.3s ease;
  }

  .language-card:hover {
    background: rgba(168, 157, 255, 0.1);
    border-color: rgba(168, 157, 255, 0.2);
    transform: translateY(-4px);
  }

  .language-card .flag {
    font-size: 3rem;
    margin-bottom: 0.75rem;
    line-height: 1;
  }

  .language-card h2 {
    font-size: 1.5rem;
    color: var(--m-heading);
    margin-bottom: 0.5rem;
    margin-top: 0;
  }

  .language-card p {
    color: var(--m-muted);
    margin: 0;
    font-size: 0.95rem;
    line-height: 1.4;
  }

  @media (max-width: 768px) {
    .post-header h1 {
      font-size: 2.5rem;
    }

    .language-grid {
      grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
      gap: 1rem;
    }

    .language-card {
      padding: 1.25rem 1rem;
    }

    .language-card .flag {
      font-size: 2.5rem;
      margin-bottom: 0.5rem;
    }

    .language-card h2 {
      font-size: 1.25rem;
      margin-bottom: 0.25rem;
    }

    .language-card p {
      font-size: 0.85rem;
    }
  }
</style>
