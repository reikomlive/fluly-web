<script lang="ts">
  // The one site header, on marketing pages and in the app (Learn), so the site reads as one product.
  // Marketing pages ship no framework JS (csr = false): there the mobile menu is the inline script in the marketing layout.
  // In the app (inApp) this component is hydrated, so it is kept almost static to stay light on the lesson page's first
  // load: every link except Learn is a full page load (data-sveltekit-reload on the nav; marketing pages carry no app
  // code), the current tab is styled from one data attribute, and one delegated click handler runs the mobile menu.
  // Translated blog pages pass their language's labels (headerLabels in $lib/blog-i18n); the app and English pages use these.
  interface Labels { locale: string; learn: string; features: string; blog: string; blogHref: string; languages: string; community: string; pricing: string; about: string }
  const EN: Labels = { locale: 'en', learn: 'Learn', features: 'Features', blog: 'Blog', blogHref: '/blog', languages: 'Languages', community: 'Groups', pricing: 'Pricing', about: 'About' };
  let { inApp = false, current = '', labels = EN }: { inApp?: boolean; current?: string; labels?: Labels } = $props();
  // The language guide menu: names in the page's language (Intl, no strings to ship).
  const GUIDES = [['english', 'en', '🇬🇧'], ['french', 'fr', '🇫🇷'], ['spanish', 'es', '🇪🇸'], ['german', 'de', '🇩🇪'], ['italian', 'it', '🇮🇹'], ['portuguese', 'pt', '🇧🇷'], ['russian', 'ru', '🇷🇺'], ['chinese', 'zh', '🇨🇳'], ['japanese', 'ja', '🇯🇵'], ['korean', 'ko', '🇰🇷'], ['arabic', 'ar', '🇸🇦'], ['hindi', 'hi', '🇮🇳'], ['swahili', 'sw', '🇰🇪']] as const;
  const langName = (code: string) => {
    try {
      const n = new Intl.DisplayNames([labels.locale], { type: 'language' }).of(code) ?? code;
      return n[0].toLocaleUpperCase(labels.locale) + n.slice(1);
    } catch {
      return code;
    }
  };
  let open = $state(false);
  let langOpen = $state(false);
  function navClick(e: MouseEvent) {
    const a = (e.target as Element).closest('a');
    if (!a) return;
    if (a.classList.contains('nav-dropdown-trigger') && window.innerWidth <= 768) {
      e.preventDefault();
      langOpen = !langOpen;
      return;
    }
    open = false;
  }
</script>

<header class="site-header" class:in-app={inApp} class:menu-open={open} data-current={current}>
  <div class="header-content">
    <!-- The logo and (on Home) the language and level selector form the start column, so the links stay centred. -->
    <div class="brand">
      <a href="/" class="logo" data-sveltekit-reload>Fluly</a>
      {#if inApp}<div class="app-slot app-slot-start" id="learn-header-start"></div>{/if}
    </div>
    <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
    <nav class="main-nav" class:active={open} id="mobileMenu" aria-label="Site" data-sveltekit-reload onclick={navClick}>
      <ul>
        <li><a href="/home" data-sveltekit-reload="off" aria-current={inApp ? 'page' : undefined}>{labels.learn}</a></li>
        <li><a href="/features">{labels.features}</a></li>
        <li><a href={labels.blogHref}>{labels.blog}</a></li>

        <li class="nav-dropdown">
          <a href="/language" class="nav-dropdown-trigger">{labels.languages}</a>
          <ul class="nav-dropdown-menu" class:open={langOpen} role="menu">
            {#each GUIDES as [slug, code, flag] (slug)}<li role="none"><a href="/language/{slug}" role="menuitem">{flag} {langName(code)}</a></li>{/each}
          </ul>
        </li>

        <li><a href="/community">{labels.community}</a></li>
        <li><a href="/pricing">{labels.pricing}</a></li>
        <li><a href="/about">{labels.about}</a></li>
      </ul>
    </nav>
    <!-- In Learn, Home moves its own row (language, level, search, menu) in here, so the app reads as one bar (HomeHeader). -->
    {#if inApp}<div class="app-slot" id="learn-header-slot"></div>{/if}
    <button class="mobile-menu-toggle" id="menuToggle" aria-label="Menu" aria-expanded={open} onclick={() => (open = !open)}>
      <span class="hamburger-line"></span>
      <span class="hamburger-line"></span>
      <span class="hamburger-line"></span>
    </button>
  </div>
</header>

<style>
  /* ── Sticky header: the same solid brand indigo on the website and in the app, in every theme ── */
  .site-header {
    font-family: 'Inter', system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
    line-height: 1.65;
    position: sticky;
    top: 0;
    z-index: 1000;
    background-color: #1e1b4b;
    border-bottom: 1px solid rgba(255, 255, 255, 0.06);
    padding: 0.875rem 0;
    transition: background-color 0.35s ease;
  }

  /* In the app the app's own tab bar is the sticky one, so this header scrolls away with the page. */
  .site-header.in-app {
    position: relative;
    z-index: 30; /* below the app's own bars, prompts and dialogs (the marketing value 1000 would cover them) */
    background-color: #1e1b4b;
  }

  /* The open mobile menu drops over the app's tab bar (z-index 40), on a solid background. */
  .site-header.in-app.menu-open {
    z-index: 45;
  }

  .site-header.in-app .main-nav.active {
    background-color: #1e1b4b;
  }

  /* In Learn the header spans the full width (as YouTube's does), so the logo sits above the sidebar. */
  .site-header.in-app .header-content {
    max-width: none;
    padding-inline: 1.25rem;
  }
  /* Desktop Learn: the header stays at the top with a fixed height, and the sidebar fills the space under it
     (--learn-header-h is read by the app layout and LearnNav). */
  @media (min-width: 769px) {
    .site-header.in-app {
      position: sticky;
      top: 0;
      box-sizing: border-box;
      height: var(--learn-header-h, 4.125rem);
      padding-block: 0;
      display: flex;
      align-items: center;
    }
    .site-header.in-app .header-content {
      flex: 1;
    }
  }

  .app-slot {
    display: flex;
    align-items: center;
    min-width: 0;
  }
  .app-slot:empty {
    display: none;
  }
  @media (min-width: 769px) {
    .app-slot:not(.app-slot-start) {
      grid-column: 3;
      justify-self: end;
    }
  }
  @media (max-width: 768px) {
    .app-slot:not(.app-slot-start) {
      flex: 1;
      justify-content: flex-end;
      margin-inline: 0.5rem;
    }
  }
  .brand {
    display: flex;
    align-items: center;
    gap: 1.25rem;
    min-width: 0;
  }
  .brand .logo {
    flex: none;
    white-space: nowrap;
  }
  /* A hairline between the logo and the selector. */
  .brand .app-slot-start:not(:empty) {
    padding-inline-start: 1.25rem;
    border-inline-start: 1px solid rgba(255, 255, 255, 0.12);
  }
  @media (min-width: 769px) {
    .brand {
      justify-self: start;
    }
    /* Medium screens: the links tighten so the three columns still share one line. */
    .site-header.in-app .header-content:has(.app-slot-start:not(:empty)) {
      column-gap: 1.25rem;
    }
  }
  @media (min-width: 769px) and (max-width: 1180px) {
    .site-header.in-app .header-content:has(.app-slot-start:not(:empty)) .main-nav ul {
      gap: 1.15rem;
    }
    .site-header.in-app .brand {
      gap: 0.875rem;
    }
    .site-header.in-app .brand .app-slot-start:not(:empty) {
      padding-inline-start: 0.875rem;
    }
  }
  /* Too narrow to centre the links between two full side columns: one row, start to end. */
  @media (min-width: 769px) and (max-width: 1000px) {
    .site-header.in-app .header-content:has(.app-slot-start:not(:empty)) {
      display: flex;
      gap: 1rem;
    }
    .site-header.in-app .header-content:has(.app-slot-start:not(:empty)) .app-slot:not(.app-slot-start) {
      margin-inline-start: auto;
    }
    .site-header.in-app .brand {
      flex: none;
    }
  }
  @media (min-width: 769px) and (max-width: 940px) {
    .site-header.in-app .header-content:has(.app-slot-start:not(:empty)) {
      gap: 0.7rem;
      padding-inline: 0.875rem;
    }
    .site-header.in-app .header-content:has(.app-slot-start:not(:empty)) .main-nav ul {
      gap: 0.8rem;
    }
    .site-header.in-app .header-content:has(.app-slot-start:not(:empty)) .main-nav a {
      font-size: 0.875rem;
    }
    .site-header.in-app .brand {
      flex: 0 1 auto;
    }
    .site-header.in-app .main-nav {
      flex: none;
    }
  }
  @media (max-width: 768px) {
    .brand {
      gap: 0.6rem;
    }
    .brand .app-slot-start:not(:empty) {
      padding-inline-start: 0.6rem;
    }
  }

  /* The Home menu's popover opens from the header: lift the header over the app's bars while it is open. */
  .site-header.in-app:has(.app-slot [aria-expanded='true']) {
    z-index: 50;
  }

  /* ── Layout (self-contained: same box as the marketing .container, so it renders the same without global.css) ── */
  .header-content {
    max-width: 1140px;
    margin: 0 auto;
    padding: 0 1.5rem;
    box-sizing: border-box;
    display: flex;
    justify-content: space-between;
    align-items: center;
  }

  /* Desktop: logo left, menu centred (equal side columns, so the menu stays centred with nothing on the right). */
  @media (min-width: 769px) {
    .header-content {
      display: grid;
      grid-template-columns: 1fr auto 1fr;
    }
    .main-nav {
      grid-column: 2;
    }
  }

  /* ── Logo ── */
  .logo {
    position: relative;
    font-size: 1.4rem;
    font-weight: 800;
    color: var(--m-nav-ink, #ffffff);
    letter-spacing: -0.04em;
    text-decoration: none;
    transition: opacity 0.2s ease;
  }

  .logo::after {
    content: '';
    display: inline-block;
    width: 6px;
    height: 6px;
    background-color: #D97706;
    border-radius: 50%;
    margin-left: 2px;
    vertical-align: super;
    position: relative;
    top: -2px;
  }

  .logo:hover {
    opacity: 0.85;
  }

  /* ── Navigation ── */
  .main-nav ul {
    display: flex;
    align-items: center;
    list-style: none;
    gap: 2rem;
    margin: 0;
    padding: 0;
  }

  .main-nav a {
    position: relative;
    color: #94A3B8;
    font-weight: 500;
    font-size: 0.925rem;
    text-decoration: none;
    padding-bottom: 4px;
    transition: color 0.25s ease;
  }

  .main-nav a::after {
    content: '';
    position: absolute;
    bottom: 0;
    left: 50%;
    width: 0;
    height: 1.5px;
    background-color: var(--m-nav-ink, #ffffff);
    transition: width 0.3s ease, left 0.3s ease;
    border-radius: 1px;
  }

  .main-nav a:hover,
  .site-header[data-current='learn'] .main-nav > ul > li > a[href='/home'],
  .site-header[data-current='/features'] .main-nav > ul > li > a[href='/features'],
  .site-header[data-current='/blog'] .main-nav > ul > li > a[href='/blog'],
  .site-header[data-current='/community'] .main-nav > ul > li > a[href='/community'],
  .site-header[data-current='/pricing'] .main-nav > ul > li > a[href='/pricing'],
  .site-header[data-current='/about'] .main-nav > ul > li > a[href='/about'] {
    color: var(--m-nav-ink, #ffffff);
  }

  .main-nav a:hover::after,
  .site-header[data-current='learn'] .main-nav > ul > li > a[href='/home']::after,
  .site-header[data-current='/features'] .main-nav > ul > li > a[href='/features']::after,
  .site-header[data-current='/blog'] .main-nav > ul > li > a[href='/blog']::after,
  .site-header[data-current='/community'] .main-nav > ul > li > a[href='/community']::after,
  .site-header[data-current='/pricing'] .main-nav > ul > li > a[href='/pricing']::after,
  .site-header[data-current='/about'] .main-nav > ul > li > a[href='/about']::after {
    width: 100%;
    left: 0;
  }

  /* ── Languages Dropdown ── */
  .nav-dropdown {
    position: relative;
  }

  /* Suppress the underline animation on the dropdown trigger -
     it's a hub link so the hover underline still works, but we
     don't want it competing visually with the dropdown panel */
  .nav-dropdown-trigger::after {
    display: none;
  }

  .nav-dropdown-menu {
    position: absolute;
    top: calc(100% + 14px);
    left: 50%;
    transform: translateX(-50%) translateY(-6px);
    background: rgba(20, 18, 58, 0.97);
    backdrop-filter: blur(20px);
    -webkit-backdrop-filter: blur(20px);
    border: 1px solid rgba(168, 157, 255, 0.15);
    border-radius: 12px;
    padding: 0.5rem;
    min-width: 420px;
    max-width: 840px;
    max-height: calc(100vh - 120px);
    overflow-y: auto;
    list-style: none;
    margin: 0;
    box-shadow: 0 16px 40px rgba(0, 0, 0, 0.4);
    opacity: 0;
    visibility: hidden;
    transition: opacity 0.2s ease, transform 0.2s ease, visibility 0.2s;
    z-index: 1000;
    right: auto;
  }

  /* Show on hover (desktop) */
  .nav-dropdown:hover .nav-dropdown-menu,
  .nav-dropdown-menu.open {
    opacity: 1;
    visibility: visible;
    transform: translateX(-50%) translateY(0);
  }

  .nav-dropdown-menu li {
    margin: 0;
  }

  .nav-dropdown-menu a {
    display: block;
    padding: 0.6rem 1rem;
    border-radius: 8px;
    color: #CBD5E1;
    font-size: 0.9rem;
    font-weight: 500;
    text-decoration: none;
    transition: background 0.15s ease, color 0.15s ease;
    white-space: nowrap;
    padding-bottom: 0.6rem; /* override the nav a padding-bottom: 4px */
  }

  .nav-dropdown-menu a::after {
    display: none;
  }

  .nav-dropdown-menu a:hover {
    background: rgba(168, 157, 255, 0.12);
    color: var(--m-nav-ink, #ffffff);
  }

  /* ── Mobile hamburger ── */
  .mobile-menu-toggle {
    display: none;
    flex-direction: column;
    justify-content: center;
    align-items: center;
    gap: 5px;
    background: none;
    border: none;
    cursor: pointer;
    padding: 6px;
    -webkit-tap-highlight-color: transparent;
  }

  .hamburger-line {
    display: block;
    width: 22px;
    height: 2px;
    background-color: #94A3B8;
    border-radius: 2px;
    transition: background-color 0.2s ease;
  }

  .mobile-menu-toggle:hover .hamburger-line {
    background-color: var(--m-nav-ink, #ffffff);
  }

  /* ── Mobile menu styles ── */
  .main-nav.active {
    display: block !important;
    position: absolute;
    top: 100%;
    left: 0;
    right: 0;
    background-color: rgba(30, 27, 75, 0.95);
    backdrop-filter: blur(16px);
    -webkit-backdrop-filter: blur(16px);
    border-bottom: 1px solid rgba(255, 255, 255, 0.06);
    padding: 1rem 1.5rem;
    z-index: 999;
  }

  .main-nav.active ul {
    flex-direction: column;
    gap: 1rem;
  }

  .main-nav.active a {
    font-size: 1rem;
    padding: 0.5rem 0;
  }

  /* ── Responsive ── */
  @media (max-width: 768px) {
    .site-header {
      position: relative;
    }

    .main-nav {
      display: none;
    }

    .mobile-menu-toggle {
      display: flex;
    }
    /* Home has its own menu button, which also lists these links: one ☰ is enough. */
    :global(:root:has([data-testid='home-menu'])) .mobile-menu-toggle {
      display: none;
    }

    /* Mobile dropdown: render inline */
    .nav-dropdown-menu {
      position: static;
      transform: none;
      background: rgba(168, 157, 255, 0.05);
      border: 1px solid rgba(168, 157, 255, 0.1);
      border-radius: 8px;
      margin-top: 0.5rem;
      min-width: auto;
      max-width: none;
      opacity: 0;
      max-height: 0;
      overflow: hidden;
      visibility: hidden;
      transition: opacity 0.2s ease, max-height 0.25s ease, visibility 0.2s;
      box-shadow: none;
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      gap: 0.25rem;
      padding: 0.5rem;
    }

    .nav-dropdown-menu.open {
      opacity: 1;
      visibility: visible;
      max-height: 70vh;
      overflow-y: auto;
      transform: none;
    }

    .nav-dropdown-menu li {
      margin: 0;
    }

    .nav-dropdown-menu a {
      font-size: 0.8rem;
      padding: 0.4rem 0.5rem;
      padding-bottom: 0.4rem;
    }

    /* Disable CSS hover on mobile - only JS .open class applies */
    .nav-dropdown:hover .nav-dropdown-menu:not(.open) {
      opacity: 0;
      visibility: hidden;
    }
  }

  /* A dark app theme (Settings) gives the bar the page's own dark background, so bar and page are one surface (no separate near-black strip). */
  :global(:root[data-theme='dark']) .site-header:not(.in-app) {
    background-color: var(--m-bg);
  }

  /* A light app theme (the default) gives the website bar the page's own light background and dark text, like the dark themes match their page. */
  :global(:root:not([data-theme='dark'])) .site-header:not(.in-app),
  :global(:root:not([data-theme='dark'])) .site-header:not(.in-app) .main-nav.active {
    background-color: var(--m-bg);
  }
  :global(:root:not([data-theme='dark'])) .site-header:not(.in-app) {
    border-bottom: 1px solid rgb(var(--m-ink) / 0.08);
    --m-nav-ink: var(--m-heading);
  }
  :global(:root:not([data-theme='dark'])) .site-header:not(.in-app) .main-nav.active {
    border-bottom: 1px solid rgb(var(--m-ink) / 0.08);
  }
  :global(:root:not([data-theme='dark'])) .site-header:not(.in-app) .logo {
    color: var(--m-heading);
  }
  :global(:root:not([data-theme='dark'])) .site-header:not(.in-app) .brand .app-slot-start:not(:empty) {
    border-inline-start-color: rgb(var(--m-ink) / 0.12);
  }
  :global(:root:not([data-theme='dark'])) .site-header:not(.in-app) .main-nav a {
    color: var(--m-muted);
  }
  :global(:root:not([data-theme='dark'])) .site-header:not(.in-app) .main-nav a::after {
    background-color: var(--m-heading);
  }
  :global(:root:not([data-theme='dark'])) .site-header:not(.in-app) .main-nav a:hover,
  :global(:root:not([data-theme='dark'])) .site-header:not(.in-app) .main-nav > ul > li > a[aria-current='page'] {
    color: var(--m-heading);
  }
  :global(:root:not([data-theme='dark'])) .site-header:not(.in-app) .hamburger-line {
    background-color: var(--m-muted);
  }
  :global(:root:not([data-theme='dark'])) .site-header:not(.in-app) .mobile-menu-toggle:hover .hamburger-line {
    background-color: var(--m-heading);
  }
  :global(:root:not([data-theme='dark'])) .site-header:not(.in-app) .nav-dropdown-menu {
    background: var(--m-bg-raised);
    border-color: rgb(var(--m-ink) / 0.1);
  }
  :global(:root:not([data-theme='dark'])) .site-header:not(.in-app) .nav-dropdown-menu a {
    color: var(--m-muted);
  }
  :global(:root:not([data-theme='dark'])) .site-header:not(.in-app) .nav-dropdown-menu a:hover {
    background: rgb(var(--m-ink) / 0.06);
    color: var(--m-heading);
  }

  /* ── In the app: one bar with the tab row under it. Header, placeholder and tab row all use the theme's --c-bg (branded light,
     branded dark, standard light, standard dark), and the text uses the theme's text tokens, so contrast follows the theme. ── */
  .site-header.in-app,
  .site-header.in-app .main-nav.active {
    background-color: var(--c-bg);
  }
  .site-header.in-app {
    border-bottom: 0;
    /* The text switches theme at once, so the bar must too: a fading background under already-switched text reads as unreadable. */
    transition: none;
  }
  .site-header.in-app .main-nav a,
  .site-header.in-app .nav-dropdown-menu a,
  .site-header.in-app .hamburger-line {
    transition: none;
  }
  .site-header.in-app .main-nav.active {
    border-bottom: 1px solid var(--c-border);
    backdrop-filter: none;
    -webkit-backdrop-filter: none;
  }
  .site-header.in-app .logo {
    color: var(--c-text);
  }
  .site-header.in-app .brand .app-slot-start:not(:empty) {
    border-inline-start-color: var(--c-border);
  }
  .site-header.in-app .main-nav a {
    color: var(--c-muted);
  }
  .site-header.in-app .main-nav a::after {
    background-color: var(--c-text);
  }
  .site-header.in-app .main-nav a:hover,
  .site-header.in-app[data-current='learn'] .main-nav > ul > li > a[href='/home'] {
    color: var(--c-text);
  }
  .site-header.in-app .hamburger-line {
    background-color: var(--c-muted);
  }
  .site-header.in-app .mobile-menu-toggle:hover .hamburger-line {
    background-color: var(--c-text);
  }
  .site-header.in-app .nav-dropdown-menu {
    background: var(--c-surface-elevated);
    border-color: var(--c-border);
  }
  .site-header.in-app .nav-dropdown-menu a {
    color: var(--c-muted);
  }
  .site-header.in-app .nav-dropdown-menu a:hover {
    background: var(--c-accent-soft);
    color: var(--c-text);
  }
</style>
