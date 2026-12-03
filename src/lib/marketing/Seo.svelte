<script lang="ts">
	// Port of src/layouts/Layout.astro <head>: title, description, canonical, Open Graph, Twitter and
	// the schema.org JSON-LD (SoftwareApplication always, BlogPosting for posts and language guides).
	import { page } from '$app/state';

	interface Props {
		title: string;
		description?: string;
		isBlogPost?: boolean;
		publishDate?: Date;
		excerpt?: string;
		slug?: string;
		/** The page language (BCP 47), for og:locale and the article's inLanguage. */
		lang?: string;
		/** hreflang links to the page in other languages (each version lists every version, itself included, and x-default). */
		alternates?: Array<{ hreflang: string; href: string }>;
	}

	const SITE = 'https://fluly.io';
	let {
		title,
		description = 'Fluly - Learn a Language faster than traditional methods. Fast results and efficiency.',
		isBlogPost = false,
		publishDate,
		excerpt,
		slug,
		lang = 'en',
		alternates = []
	}: Props = $props();
	const OG_LOCALES: Record<string, string> = { en: 'en_US', de: 'de_DE', es: 'es_ES', fr: 'fr_FR', it: 'it_IT', pt: 'pt_BR' };
	const ogLocale = $derived(OG_LOCALES[lang] ?? lang.replace('-', '_'));

	const siteTitle = $derived(`${title} | Fluly`);
	const blogPostUrl = $derived(
		isBlogPost && slug ? (slug.startsWith('/') ? `${SITE}${slug}` : `${SITE}/blog/${slug}`) : null
	);
	const publishDateISO = $derived(publishDate?.toISOString() ?? null);
	let canonicalPath = $derived(
		page.url.pathname.length > 1 && page.url.pathname.endsWith('/') ? page.url.pathname.slice(0, -1) : page.url.pathname
	);
	const canonicalURL = $derived(new URL(canonicalPath, SITE).href);
	// Astro.url for the root is "https://fluly.io/".
	const ogUrl = $derived(`${SITE}${page.url.pathname}`);

	const softwareApplication = {
		'@context': 'https://schema.org',
		'@type': 'SoftwareApplication',
		name: 'Fluly',
		operatingSystem: 'iOS, Android, Web',
		applicationCategory: 'EducationApplication',
		description: 'Learn any language through real movies, books and podcasts using the immersion method',
		url: 'https://fluly.io',
		image: 'https://fluly.io/images/fluly-home-lessons.webp',
		screenshot: [
			'https://fluly.io/images/fluly-home-lessons.webp',
			'https://fluly.io/images/instant-definitions.webp',
			'https://fluly.io/images/practice-speaking.webp',
			'https://fluly.io/images/vocabulary-quiz.webp'
		],
		offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' }
	};

	const blogPosting = $derived(
		isBlogPost && blogPostUrl && publishDateISO
			? {
					'@context': 'https://schema.org',
					'@type': 'BlogPosting',
					headline: title,
					description: excerpt || description,
					image: 'https://fluly.io/images/fluly-home-lessons.webp',
					datePublished: publishDateISO,
					url: blogPostUrl,
					inLanguage: lang,
					author: { '@type': 'Organization', name: 'Fluly', url: 'https://fluly.io' },
					publisher: { '@type': 'Organization', name: 'Fluly', url: 'https://fluly.io' }
				}
			: null
	);

	// "<" is escaped so the JSON can never close the script element.
	const json = (o: unknown) => JSON.stringify(o).replace(/</g, '\\u003c');
</script>

<svelte:head>
	<title>{siteTitle}</title>
	<meta name="description" content={description} />
	<link rel="canonical" href={canonicalURL} />
	{#each alternates as a (a.hreflang)}<link rel="alternate" hreflang={a.hreflang} href={a.href} />{/each}
	<link rel="icon" type="image/svg+xml" href="/favicon.svg" />

	<meta property="og:type" content="website" />
	<meta property="og:locale" content={ogLocale} />
	{#each alternates.filter((a) => a.hreflang !== lang && a.hreflang !== 'x-default') as a (a.hreflang)}<meta property="og:locale:alternate" content={OG_LOCALES[a.hreflang] ?? a.hreflang} />{/each}
	<meta property="og:url" content={ogUrl} />
	<meta property="og:title" content={siteTitle} />
	<meta property="og:description" content={description} />

	<meta property="twitter:card" content="summary_large_image" />
	<meta property="twitter:url" content={ogUrl} />
	<meta property="twitter:title" content={siteTitle} />
	<meta property="twitter:description" content={description} />

	{@html `<script type="application/ld+json">${json(softwareApplication)}</script>`}
	{#if blogPosting}
		{@html `<script type="application/ld+json">${json(blogPosting)}</script>`}
	{/if}
</svelte:head>
