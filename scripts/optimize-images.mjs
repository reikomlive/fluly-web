// Build-time image pipeline for blog content (replaces Astro's image service).
//   content/blog/<slug>/<file>.{webp,png,jpg}  ->
//     static/img/blog/<slug>/<name>.webp        original size, webp quality 80   (images inside posts)
//     static/img/blog/<slug>/card.webp          800x400 cover crop, webp q80     (blog cards, first image only)
//   content/blog/<slug>/<file>.svg  ->  static/img/blog/<slug>/<file>.svg   copied as is (diagrams stay sharp; never a card)
//   .generated/blog-images.json                 { "/img/blog/<slug>/<name>.webp": { width, height }, card: ... }
// Output is cached by source mtime. Usage: node scripts/optimize-images.mjs
import { copyFileSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, parse } from 'node:path';
import sharp from 'sharp';

const src = 'content/blog';
const out = 'static/img/blog';
const manifest = {};
for (const slug of existsSync(src) ? readdirSync(src) : []) {
	const dir = join(src, slug);
	if (!statSync(dir).isDirectory()) continue;
	const images = readdirSync(dir).filter((f) => /\.(webp|png|jpe?g)$/i.test(f)).sort();
	mkdirSync(join(out, slug), { recursive: true });
	for (const file of readdirSync(dir).filter((f) => /\.svg$/i.test(f))) {
		const meta = await sharp(join(dir, file)).metadata();
		copyFileSync(join(dir, file), join(out, slug, file));
		manifest[`/img/blog/${slug}/${file}`] = { width: meta.width, height: meta.height };
	}
	for (const [i, file] of images.entries()) {
		const input = join(dir, file);
		const name = parse(file).name;
		const full = join(out, slug, `${name}.webp`);
		const fresh = (p) => existsSync(p) && statSync(p).mtimeMs >= statSync(input).mtimeMs;
		const meta = await sharp(input).metadata();
		if (!fresh(full)) await sharp(input).webp({ quality: 80 }).toFile(full);
		manifest[`/img/blog/${slug}/${name}.webp`] = { width: meta.width, height: meta.height };
		if (i === 0) {
			const card = join(out, slug, 'card.webp');
			if (!fresh(card)) await sharp(input).resize(800, 400, { fit: 'cover' }).webp({ quality: 80 }).toFile(card);
			manifest[`/img/blog/${slug}/card.webp`] = { width: 800, height: 400 };
		}
	}
}
mkdirSync('.generated', { recursive: true });
writeFileSync('.generated/blog-images.json', JSON.stringify(manifest));
console.log(`images: ${Object.keys(manifest).length} outputs`);
