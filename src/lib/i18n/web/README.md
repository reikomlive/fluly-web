# Web-only translation overlay

`<code>.json` holds the translations of strings that only the web app uses. The shared Flutter files
(`apps/fluly/assets/translations/*.json`) are used by mobile and are never edited from this repository.

- Keys are the English source strings, exactly as in the shared files. `en` needs no file.
- `scripts/prune-translations.ts` merges these files into `src/lib/i18n/locales/<code>.json` (the shared file wins when it has the key).
- `tests/unit/i18n-keys.test.ts` fails when a key used in the code is missing from a locale in both places, or when a translation changes the `{placeholders}`.

## These are machine translations

Every file here was produced by the assistant, not by a professional translator, and has **not** been reviewed by a native speaker.
Please have each locale reviewed before relying on it for marketing or legal text. Review hints:

- Product and plan names (Fluly, Premium, Gumroad, YouTube, XP, Pre-A1 to C2) are kept as is on purpose.
- Strings with `{placeholders}` must keep every placeholder; the test checks this.
- Arabic is right to left: the app sets `dir="rtl"` for `ar` and the layout uses logical CSS properties only.
- Gender and politeness: informal "you" is used where the language has one (German "du", French "vous" for the formal app voice as in the shared files).
