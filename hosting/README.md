# Proposed Hosting changes (not applied)

`hosting/firebase.proposed.json` is a proposal. The repo's `firebase.json`, `.firebaserc` and `.firebase/` are untouched,
and nothing here has been deployed or checked against a real Hosting site.

## Diff against the current `firebase.json`

| Setting (site `fluuuly`, https://fluly.io) | Current (Astro) | Proposed |
| --- | --- | --- |
| `public` | `dist` | `hosting/public` (assembled by `npm run merge-into-hosting`) |
| `cleanUrls`, `trailingSlash` | `true`, `false` | unchanged |
| `rewrites` | none | `/lesson/**` to Cloud Run service `fluly-web` in `europe-west1` |
| `redirects` | none | `/lesson` to `/` (301) |
| `headers` | none | immutable cache for `/_app/immutable/**`, short cache for lessons, security headers |
| `app` target (`build/web`) | unchanged | unchanged |

## How it works

1. `npm run build` builds the catalog (`FLULY_CODEBASE_DIR`), prerenders every marketing page and every bundled
   `/lesson/<id>` page (5,732), and writes the Node server to `build/`.
2. `npm run merge-into-hosting` copies `build/client` and `build/prerendered` into `hosting/public`.
3. Hosting serves static files first (`cleanUrls` maps `/lesson/<id>` to `lesson/<id>.html`). Only paths with no static file
   (Firestore lessons, unknown ids) hit the `/lesson/**` rewrite, which runs the SSR service.
4. The Cloud Run image (`Dockerfile`) holds no credentials. It reads public Firestore documents through the REST API,
   unauthenticated, so the Firestore rules stay the only authority.

## Browser-only parameterised routes use a static shell

`/profile/:userId`, `/profile-details/:userId` and `/playlist/:type` have no data to prerender and need no server: Hosting rewrites them to the
prerendered `/_shell.html` (an empty SvelteKit page with `ssr = false`), and the client router resolves the real URL. No Cloud Run request. `tests/unit/shell.test.ts`
checks the shell is in the merged output and that these rewrites point at it, not at `run`.

## `__data.json` for in-app lesson navigation

Opening a lesson from the app (home, library, the now-playing bar) is a client-side transition so audio keeps playing. SvelteKit
requests `/lesson/<id>/__data.json` for it. `merge-into-hosting` copies those files for every prerendered lesson, so Hosting serves them
statically and Cloud Run is not hit; the `/lesson/**/__data.json` header rule above sets cache and content type. (Marketing pages never request
one.) A unit test (`tests/unit/merge-hosting.test.ts`) checks that the merged output contains a lesson's `__data.json`.
The publish rule that makes `lesson/<id>.html` and the `lesson/<id>/` folder coexist under `cleanUrls` is part of what the preview channel must confirm.

## Not verified (needs a deploy to a preview channel)

- That static files win over the `run` rewrite for `/lesson/**` with `cleanUrls: true` (assumption A4).
- Ids that contain a dot (for example `story_en_0265_tell-me.now-happy-and-sad`) or non-ASCII letters: the static file names
  exist and the Node server serves them, but Hosting's handling is untested. If Hosting does not match them, they fall through to the
  `run` rewrite, and the image includes the catalog (`.catalog/`), so SSR serves them too.
- Cloud Run deploy, region, min instances, and the CDN cache behaviour.

## Transition (documented only)

The Flutter app stays at app.fluly.io. Old `app.fluly.io/lesson/*` and `fluly.co/lesson/*` links should 301 to
`fluly.io/lesson/*`. That is a Flutter-side hosting change and needs approval. It is not part of this proposal.
