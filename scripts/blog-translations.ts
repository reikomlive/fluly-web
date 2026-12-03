// Blog translations: what is missing or outdated, and filling it in with Claude.
//
//   npm run blog:status                          every language: each article ok / missing / outdated
//   npm run blog:translate -- --lang ja          Japanese: the page text (src/lib/blog-locales/ja.json, made the first time)
//                                                and every article that is missing or outdated
//   npm run blog:translate -- --lang de --slug mastering-pronunciation --force    redo one article
//   npm run blog:translate -- --all              every configured language
//   npm run blog:mark -- --lang de [--slug ...]  after translating or fixing a file by hand: record that it matches the current
//                                                English article (sets `source`)
//
// A translation is content/blog/<slug>/<lang>.md with `title`, `excerpt` and `source` (the fingerprint of the English
// article it came from; src/lib/server/blog-source.ts). The build publishes every translation and links the versions to
// each other with hreflang, so a person searching in that language finds the article in their language.
//
// Credentials: ANTHROPIC_API_KEY, or a profile from `ant auth login`. Each article is one request (a few cents).
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import Anthropic from '@anthropic-ai/sdk';
import matter from 'gray-matter';
import { blogSourceHash } from '../src/lib/server/blog-source';

const root = resolve(import.meta.dirname, '..');
const BLOG = join(root, 'content/blog');
const LOCALES = join(root, 'src/lib/blog-locales');
const MODEL = 'claude-opus-5-5';

interface Source {
	slug: string;
	title: string;
	excerpt: string;
	body: string;
	hash: string;
}

function sources(): Source[] {
	return readdirSync(BLOG, { withFileTypes: true })
		.filter((d) => d.isDirectory() && existsSync(join(BLOG, d.name, 'index.md')))
		.map((d) => {
			const { data, content } = matter(readFileSync(join(BLOG, d.name, 'index.md'), 'utf8'));
			const title = String(data.title ?? '');
			const excerpt = String(data.excerpt ?? '');
			return { slug: d.name, title, excerpt, body: content, hash: blogSourceHash(title, excerpt, content) };
		})
		.sort((a, b) => a.slug.localeCompare(b.slug));
}

const configured = () =>
	readdirSync(LOCALES)
		.filter((f) => f.endsWith('.json') && f !== 'en.json')
		.map((f) => f.slice(0, -5))
		.sort();

type State = 'ok' | 'missing' | 'outdated';
function stateOf(s: Source, lang: string): State {
	const file = join(BLOG, s.slug, `${lang}.md`);
	if (!existsSync(file)) return 'missing';
	return matter(readFileSync(file, 'utf8')).data.source === s.hash ? 'ok' : 'outdated';
}

function status(): void {
	const list = sources();
	for (const lang of configured()) {
		const states = list.map((s) => [s.slug, stateOf(s, lang)] as const);
		const todo = states.filter(([, st]) => st !== 'ok');
		console.log(`${lang}: ${states.length - todo.length}/${states.length} up to date`);
		for (const [slug, st] of todo) console.log(`  ${st.padEnd(8)} ${slug}`);
	}
}

// ---- Claude ----

const client = new Anthropic();

const SYSTEM = `You translate articles of Fluly, a language-learning app, for its multilingual blog.

Write the way a skilled native writer of the target language would: natural, idiomatic and warm, keeping the author's voice
(first person, short punchy sentences, direct address). Readers find these articles by searching in their own language, so
prefer the words and phrases native speakers actually search for (for example the usual local term for "spaced repetition"
or "comprehensible input"), while staying faithful to the meaning. Do not add or drop ideas.

Keep unchanged: Markdown structure (headings, lists, bold, italics, line breaks), every URL and link target, image paths such
as ./image.webp, product and brand names (Fluly, Anki, Duolingo, LingQ, Readlang, Language Reactor, Pimsleur, Memrise,
Busuu, YouTube, Netflix, Spotify, Viki, Animelon, Disney Plus, Apple Podcasts, YouTube Music), people's names, and example
sentences that are deliberately in another language. Translate image alt text, captions and link text.`;

async function ask(prompt: string): Promise<string> {
	const stream = client.beta.messages.stream({
		model: MODEL,
		max_tokens: 32000,
		thinking: { type: 'adaptive' },
		output_config: { effort: 'high' },
		betas: ['server-side-fallback-2026-07-01'],
		fallbacks: 'default',
		system: SYSTEM,
		messages: [{ role: 'user', content: prompt }]
	});
	const message = await stream.finalMessage();
	if (message.stop_reason === 'refusal') throw new Error('the model declined this request');
	if (message.stop_reason === 'max_tokens') throw new Error('the answer was cut off (max_tokens)');
	return message.content
		.flatMap((b) => (b.type === 'text' ? [b.text] : []))
		.join('')
		.trim();
}

/** The answer between <file> tags (the model may say a word before or after it). */
const between = (text: string, tag: string) => {
	const m = new RegExp(`<${tag}>\\n?([\\s\\S]*?)\\n?</${tag}>`).exec(text);
	if (!m) throw new Error(`no <${tag}> in the answer`);
	return m[1];
};

async function translateLocale(lang: string): Promise<void> {
	const file = join(LOCALES, `${lang}.json`);
	if (existsSync(file)) return;
	const en = JSON.parse(readFileSync(join(LOCALES, 'en.json'), 'utf8')) as { strings: Record<string, string> };
	const answer = await ask(
		`Target language: BCP 47 code "${lang}".\n\nReturn JSON inside <json></json> with: "name" (the language's own name for ` +
			`itself, e.g. "Deutsch"), "dir" ("ltr" or "rtl"), "dateLocale" (the BCP 47 locale for dates, e.g. "de-DE"), and "strings": ` +
			`these blog page texts translated (keep {n} placeholders):\n\n${JSON.stringify(en.strings, null, 2)}`
	);
	const parsed = JSON.parse(between(answer, 'json')) as { name: string; dir: string; dateLocale: string; strings: Record<string, string> };
	const missing = Object.keys(en.strings).filter((k) => typeof parsed.strings?.[k] !== 'string');
	if (missing.length || !parsed.name || !['ltr', 'rtl'].includes(parsed.dir)) throw new Error(`incomplete locale answer for ${lang}: ${missing.join(', ')}`);
	writeFileSync(file, JSON.stringify({ name: parsed.name, dir: parsed.dir, dateLocale: parsed.dateLocale, strings: parsed.strings }, null, '\t') + '\n');
	console.log(`  wrote src/lib/blog-locales/${lang}.json (${parsed.name})`);
}

async function translateArticle(s: Source, lang: string, name: string): Promise<void> {
	const answer = await ask(
		`Translate this article into ${name} (${lang}). Return the title inside <title></title>, the one-sentence excerpt inside ` +
			`<excerpt></excerpt>, and the Markdown body inside <file></file>.\n\n<title>${s.title}</title>\n<excerpt>${s.excerpt}</excerpt>\n<file>\n${s.body.trim()}\n</file>`
	);
	const out = matter.stringify(`\n${between(answer, 'file').trim()}\n`, {
		title: between(answer, 'title').trim(),
		excerpt: between(answer, 'excerpt').trim(),
		source: s.hash
	});
	writeFileSync(join(BLOG, s.slug, `${lang}.md`), out);
	console.log(`  wrote content/blog/${s.slug}/${lang}.md`);
}

async function translate(langs: string[], slug: string | null, force: boolean): Promise<void> {
	const list = sources().filter((s) => !slug || s.slug === slug);
	if (slug && list.length === 0) throw new Error(`no article "${slug}"`);
	for (const lang of langs) {
		if (!/^[a-z]{2,3}(-[a-z0-9]+)?$/i.test(lang)) throw new Error(`"${lang}" is not a language code`);
		console.log(`${lang}:`);
		await translateLocale(lang);
		const { name } = JSON.parse(readFileSync(join(LOCALES, `${lang}.json`), 'utf8')) as { name: string };
		for (const s of list) {
			const st = stateOf(s, lang);
			if (st === 'ok' && !force) continue;
			await translateArticle(s, lang, name);
		}
	}
}

/** Hand-made or hand-checked translations: record the fingerprint of the English article they now match. */
function mark(langs: string[], slug: string | null): void {
	for (const lang of langs)
		for (const s of sources().filter((x) => !slug || x.slug === slug)) {
			const file = join(BLOG, s.slug, `${lang}.md`);
			if (!existsSync(file)) continue;
			const { data, content } = matter(readFileSync(file, 'utf8'));
			if (data.source === s.hash) continue;
			writeFileSync(file, matter.stringify(content, { ...data, source: s.hash }));
			console.log(`  marked content/blog/${s.slug}/${lang}.md`);
		}
}

const args = process.argv.slice(2);
const flag = (n: string) => {
	const i = args.indexOf(`--${n}`);
	return i >= 0 ? (args[i + 1] ?? '') : null;
};
const command = args[0];
if (command === 'status') status();
else if (command === 'mark') {
	const lang = flag('lang');
	mark(args.includes('--all') ? configured() : lang ? lang.split(',') : [], flag('slug'));
}
else if (command === 'translate') {
	const lang = flag('lang');
	const langs = args.includes('--all') ? configured() : lang ? lang.split(',') : [];
	if (langs.length === 0) {
		console.error('Usage: blog:translate -- --lang <code>[,<code>] [--slug <slug>] [--force] | --all');
		process.exit(1);
	}
	translate(langs, flag('slug'), args.includes('--force')).catch((e) => {
		console.error(e instanceof Anthropic.APIError ? `API error ${e.status}: ${e.message}` : e);
		process.exit(1);
	});
} else {
	console.error('Usage: blog-translations.ts status | translate ...');
	process.exit(1);
}
