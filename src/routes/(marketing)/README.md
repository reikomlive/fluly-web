# (marketing)

The marketing site: landing page, features, pricing, about, blog, community, language guides and legal pages.
The group folder does not appear in URLs.

- Everything here is prerendered with `csr = false`: the HTML ships with no framework JavaScript. The only script is the small
  inline mobile-menu handler in `+layout.svelte`.
- Content comes from Markdown in `content/blog` and `content/community` (rendered at build time by `src/lib/server/content.ts`).
- URL parity with the previous Astro site is checked by `npm run test:parity` (baseline in `tests/parity/`).
- Slice 1 keeps `/` on the landing page for this site (fluly.io). The Flutter app stays on app.fluly.io.
