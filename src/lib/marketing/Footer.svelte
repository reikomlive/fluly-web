<script lang="ts">
	import { blogPath, blogText, type BlogStringKey } from '$lib/blog-i18n';
	let { locale = 'en' }: { locale?: string } = $props();
	const bt = (k: BlogStringKey) => blogText(locale, k);
	const currentYear = new Date().getFullYear();
</script>

<footer class="site-footer">
  <div class="footer-inner">
    <!-- ── Top grid ── -->
    <div class="footer-grid">
      <!-- Brand column -->
      <div class="footer-brand">
        <a href="/" class="footer-logo">
          fluly<span class="logo-dot">.</span>
        </a>
        <p class="footer-tagline">
          {bt('footerTagline')}
        </p>
        <div class="social-links">
          <a href="#" class="social-icon" aria-label="Twitter">
            <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
              <circle cx="10" cy="10" r="9" stroke="currentColor" stroke-width="1.5"/>
              <text x="10" y="14" text-anchor="middle" fill="currentColor" font-size="10" font-family="sans-serif">𝕏</text>
            </svg>
          </a>
          <a href="#" class="social-icon" aria-label="Instagram">
            <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
              <circle cx="10" cy="10" r="9" stroke="currentColor" stroke-width="1.5"/>
              <circle cx="10" cy="10" r="3.5" stroke="currentColor" stroke-width="1.3"/>
              <circle cx="14.5" cy="5.5" r="1" fill="currentColor"/>
            </svg>
          </a>
          <a href="#" class="social-icon" aria-label="LinkedIn">
            <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
              <circle cx="10" cy="10" r="9" stroke="currentColor" stroke-width="1.5"/>
              <text x="10" y="14" text-anchor="middle" fill="currentColor" font-size="10" font-weight="700" font-family="sans-serif">in</text>
            </svg>
          </a>
          <a href="#" class="social-icon" aria-label="TikTok">
            <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
              <circle cx="10" cy="10" r="9" stroke="currentColor" stroke-width="1.5"/>
              <text x="10" y="14" text-anchor="middle" fill="currentColor" font-size="9" font-family="sans-serif">♪</text>
            </svg>
          </a>
        </div>
      </div>

      <!-- Product column -->
      <div class="footer-col">
        <h4 class="footer-heading">{bt('footerProduct')}</h4>
        <ul>
          <li><a href="/lessons">{bt('footerLessons')}</a></li>
          <li><a href="/#features">{bt('navFeatures')}</a></li>
          
        
          <li><a href="/pricing">{bt('navPricing')}</a></li>
        
        </ul>
      </div>

      <!-- Resources column -->
      <div class="footer-col">
        <h4 class="footer-heading">{bt('footerResources')}</h4>
        <ul>
          <li><a href={blogPath(locale)}>{bt('navBlog')}</a></li>
          <li><a href="mailto:reikomlive@gmail.com">{bt('footerContact')}</a></li>
          <li><a href="/community">{bt('navCommunity')}</a></li>
     
        </ul>
      </div>

      <!-- Legal column -->
      <div class="footer-col">
        <h4 class="footer-heading">{bt('footerLegal')}</h4>
        <ul>
          <li><a href="/privacy">{bt('footerPrivacy')}</a></li>
          <li><a href="/terms">{bt('footerTerms')}</a></li>
          <li><a href="/cookies">{bt('footerCookies')}</a></li>
        </ul>
      </div>
    </div>

    <!-- ── Divider ── -->
    <hr class="footer-divider" />

    <!-- ── Bottom bar ── -->
    <div class="footer-bottom">
      <p class="copyright">© {currentYear} fluly. {bt('footerRights')}</p>
      <p class="made-with">{bt('footerMadeWith')}</p>
    </div>
  </div>
</footer>

<style>
  /* ── Footer base ── */
  .site-footer {
    background: var(--m-bg-deep);
    color: var(--m-muted);
    padding: 4.5rem 1.5rem 2rem;
  }

  .footer-inner {
    max-width: 1100px;
    margin: 0 auto;
  }

  /* ── Top grid: 4 columns ── */
  .footer-grid {
    display: grid;
    grid-template-columns: 1.6fr 1fr 1fr 1fr;
    gap: 3rem 2.5rem;
  }

  /* ── Brand column ── */
  .footer-logo {
    font-size: 1.45rem;
    font-weight: 800;
    color: var(--m-heading);
    text-decoration: none;
    display: inline-block;
    margin-bottom: 0.75rem;
  }

  .logo-dot {
    color: #D97706;
  }

  .footer-tagline {
    font-size: 0.92rem;
    line-height: 1.55;
    color: var(--m-muted);
    margin-bottom: 1.25rem;
    max-width: 240px;
  }

  /* Social icons */
  .social-links {
    display: flex;
    gap: 0.65rem;
  }

  .social-icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    color: var(--m-muted);
    transition: color 0.2s ease;
  }

  .social-icon:hover {
    color: var(--m-accent-2);
  }

  /* ── Link columns ── */
  .footer-heading {
    font-size: 0.8rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.1em;
    color: var(--m-muted);
    margin: 0 0 1.25rem;
  }

  .footer-col ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 0.7rem;
  }

  .footer-col a {
    color: var(--m-muted);
    text-decoration: none;
    font-size: 0.9rem;
    transition: color 0.2s ease;
  }

  .footer-col a:hover {
    color: var(--m-accent-2);
  }

  /* ── Divider ── */
  .footer-divider {
    border: none;
    border-top: 1px solid rgba(148, 163, 184, 0.1);
    margin: 3rem 0 1.5rem;
  }

  /* ── Bottom bar ── */
  .footer-bottom {
    display: flex;
    justify-content: space-between;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.5rem;
  }

  .copyright {
    font-size: 0.82rem;
    color: var(--m-muted);
    margin: 0;
  }

  .made-with {
    font-size: 0.82rem;
    color: var(--m-muted);
    margin: 0;
  }

  /* ── Responsive ── */

  /* Tablet: 2×2 grid for link cols, brand stays full-width */
  @media (max-width: 768px) {
    .footer-grid {
      grid-template-columns: 1fr 1fr;
      gap: 2.5rem 2rem;
    }

    .footer-brand {
      grid-column: 1 / -1;
    }
  }

  /* Mobile: single column */
  @media (max-width: 480px) {
    .footer-grid {
      grid-template-columns: 1fr;
      gap: 2rem;
    }

    .footer-bottom {
      flex-direction: column;
      align-items: flex-start;
      gap: 0.35rem;
    }
  }
</style>
