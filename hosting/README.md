# Hosting config (applied to `firebase.json`, not deployed)

`hosting/firebase.proposed.json` is now copied verbatim into the repo's `firebase.json` (a unit test keeps them equal). `.firebaserc` and `.firebase/` are untouched. Deploy with `firebase deploy --only hosting:fluuuly` after `npm run build && npm run merge-into-hosting`, preview channel first.
`firebase.preview.json` is the same site config for the preview channel of site `fluuuly` (a unit test keeps their rewrites and
headers identical). Nothing here has been deployed to production.

The web is **plain static Firebase Hosting**. There is no Cloud Run service, no Cloud Function and no other Google Cloud compute
for it: the build uses `@sveltejs/adapter-static`, and the only server code Fluly runs is in Supabase Edge Functions (monorepo).

## Diff against the current `firebase.json`

| Setting (site `fluuuly`, https://fluly.io) | Current (Astro) | Proposed |
| --- | --- | --- |
| `public` | `dist` | `hosting/public` (assembled by `npm run merge-into-hosting`) |
| `cleanUrls`, `trailingSlash` | `true`, `false` | unchanged |
| `rewrites` | none | browser-rendered paths to the static `/_shell.html`: `/profile/**`, `/profile-details/**`, `/playlist/**`, `/quiz/**`, `/speak/room/**`, `/r/**` and `/lesson/**` (files only, no `run` or `function`) |
| `redirects` | none | `/lesson` to `/` (301) |
| `headers` | none | immutable cache for `/_app/immutable/**`, short cache for `/lesson/**` and `/catalog/lessons/**`, security headers (`nosniff`, `Referrer-Policy`, `X-Frame-Options: SAMEORIGIN`) |
| `app` target (`build/web`) | present | removed: `build/web` is the Flutter Web build, which is not in this repo, so a plain `firebase deploy --only hosting` would have failed or targeted `fluly-app` |
| HTML cache | Hosting default | `regex` header: every clean URL and `.html` outside `/_app/`, `/lesson/`, `/catalog/` gets `max-age=0, s-maxage=3600`, so browsers revalidate after a deploy (a `**/*.@(html)` source never matches clean URLs) |

## How it works

1. `npm run build` builds the catalog (`FLULY_CODEBASE_DIR`) and prerenders every marketing page, every bundled `/lesson/<id>`
   page (5,732) and, for each, its data file `/catalog/lessons/<id>.json`. Output: `build/prerendered` (pages, lesson JSON,
   `_app/env.js`) and `build/client` (JS, CSS, `static/`).
2. `npm run merge-into-hosting` copies both into `hosting/public` (skipping `__data.json` and precompressed copies) and writes
   `_app/env.js` from the `PUBLIC_` variables (`$env/dynamic/public`; the app does not start without it).
3. Hosting serves static files first (`cleanUrls` maps `/lesson/<id>` to `lesson/<id>.html`), so a bundled lesson is its
   prerendered HTML with the text in it, exactly as before.
4. Any other `/lesson/<id>` (AI stories from the story creator, community and shared lessons, unknown ids) has no file and hits the
   `/lesson/**` rewrite: Hosting returns `/_shell.html` with status 200, the client router resolves `/lesson/<id>`, and the
   lesson route's universal load reads it from Firestore **in the browser**, through the unauthenticated REST API with the public
   key: `lessons/{id}`, then `generated_lessons/{id}` only when `isPublic` is true. That is exactly what an anonymous visitor may
   read today, so the Firestore rules stay the only authority. The page shows a loading state, then the lesson, "This lesson was
   not found." or an outage message with Try again. The three non-lesson states carry `noindex`. A signed-in user's own
   `users/{uid}/lessons/{id}` is still tried from the not-found state, as before.

`npm run preview` assembles `hosting/public` and serves it with `scripts/serve-hosting.mjs` on port 4176.

## In-app navigation to a lesson

Opening a lesson from the app (home, library, the story creator's `goto`, the now-playing bar) is a client-side transition so audio
keeps playing. The lesson route has **no server `load`** (its `+page.server.ts` only holds `prerender` and `entries`), so SvelteKit
never requests `/lesson/<id>/__data.json`, which a static host could only answer with the HTML shell. Instead the universal load
(`+page.ts`) fetches `/catalog/lessons/<id>.json`: a static file for a bundled lesson, a real 404 for anything else (that path is
outside `/lesson/**`, so no rewrite turns the 404 into HTML), and on that 404 it reads Firestore. The service worker caches these
JSON files like it cached `__data.json` before.

Why this and not a client-side catalog manifest: a manifest of 5,732 ids would add to every first load (or need its own request
before each navigation), and every link and `goto` would have to consult it. The 404 of the JSON file is the manifest, it costs
nothing for bundled lessons, and it works the same for direct loads and in-app navigation.

## Checked locally

`scripts/serve-hosting.mjs` serves a folder under this config's rules, in Hosting's documented order (redirects, static files with
`cleanUrls` and `trailingSlash`, file rewrites, 404, headers). The e2e suite runs against it, and `tests/unit/hosting-rules.test.ts`
checks what the rules mean for lesson URLs, ids with dots and accents included. It is a stand-in, not Hosting itself.

## Not verified (needs a deploy to the preview channel)

- That Hosting matches ids that contain a dot (for example `story_en_0265_tell-me.now-happy-and-sad`) or non-ASCII letters to their
  static `.html` files. If it does not, those URLs fall through to the shell, and the browser still renders the lesson from its
  bundled `/catalog/lessons/<id>.json` (without the text in the initial HTML). The preview should confirm a few of them.
- The CDN cache behaviour of the shell response for `/lesson/**`.

## Transition (documented only)

The Flutter app stays at app.fluly.io. Old `app.fluly.io/lesson/*` and `fluly.co/lesson/*` links should 301 to
`fluly.io/lesson/*`. That is a Flutter-side hosting change and needs approval. It is not part of this proposal.
