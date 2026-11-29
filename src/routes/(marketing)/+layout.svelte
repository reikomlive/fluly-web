<script lang="ts">
	import type { Snippet } from 'svelte';
	import '$lib/marketing/global.css';
	import Header from '$lib/marketing/Header.svelte';
	import Footer from '$lib/marketing/Footer.svelte';
	import { page } from '$app/state';

	let { children }: { children: Snippet } = $props();

	// The mobile menu is the only interactivity. With csr = false it is a tiny inline script,
	// the same behaviour as the Astro header script.
	const menuScript = `
(function () {
  var menuToggle = document.getElementById('menuToggle');
  var mobileMenu = document.getElementById('mobileMenu');
  if (!menuToggle || !mobileMenu) return;
  menuToggle.addEventListener('click', function () {
    var isOpen = mobileMenu.classList.toggle('active');
    menuToggle.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
  });
  mobileMenu.querySelectorAll('a').forEach(function (link) {
    link.addEventListener('click', function () {
      mobileMenu.classList.remove('active');
      menuToggle.setAttribute('aria-expanded', 'false');
    });
  });
  var langTrigger = document.querySelector('.nav-dropdown-trigger');
  var langMenu = document.querySelector('.nav-dropdown-menu');
  if (langTrigger) langTrigger.addEventListener('click', function (e) {
    if (window.innerWidth <= 768) { e.preventDefault(); if (langMenu) langMenu.classList.toggle('open'); }
  });
})();`;
</script>

<svelte:head>
	{@html `<script type="module">${menuScript}<` + `/script>`}
</svelte:head>

<Header current={'/' + (page.url.pathname.split('/')[1] ?? '')} />
<main id="main" tabindex="-1">
	{@render children()}
</main>
<Footer />
