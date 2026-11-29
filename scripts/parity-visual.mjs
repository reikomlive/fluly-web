// Visual parity: screenshots both servers with Chrome and diffs the pixels in a canvas.
// Usage: node scripts/parity-visual.mjs <astroBase> <kitBase> <path...>
import { chromium } from '@playwright/test';

const [astroBase, kitBase, ...paths] = process.argv.slice(2);
const browser = await chromium.launch({ channel: 'chrome' });
let worst = 0;
for (const width of [1280, 390]) {
	const ctx = await browser.newContext({ viewport: { width, height: 900 } });
	for (const path of paths) {
		const shots = [];
		for (const base of [astroBase, kitBase]) {
			const page = await ctx.newPage();
			await page.goto(base + path, { waitUntil: 'networkidle' });
			await page.addStyleTag({ content: '*{animation:none!important;transition:none!important;scroll-behavior:auto!important}' });
			shots.push((await page.screenshot({ fullPage: true })).toString('base64'));
			await page.close();
		}
		const page = await ctx.newPage();
		const r = await page.evaluate(async ([a, b]) => {
			const load = (s) => new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.src = 'data:image/png;base64,' + s; });
			const [ia, ib] = await Promise.all([load(a), load(b)]);
			const w = Math.max(ia.width, ib.width), h = Math.max(ia.height, ib.height);
			const data = (img) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); x.drawImage(img, 0, 0); return x.getImageData(0, 0, w, h).data; };
			const da = data(ia), db = data(ib);
			let diff = 0;
			for (let i = 0; i < da.length; i += 4) if (Math.abs(da[i] - db[i]) + Math.abs(da[i + 1] - db[i + 1]) + Math.abs(da[i + 2] - db[i + 2]) > 24) diff++;
			return { sizeA: [ia.width, ia.height], sizeB: [ib.width, ib.height], diffPct: (100 * diff) / (w * h) };
		}, shots);
		await page.close();
		worst = Math.max(worst, r.diffPct);
		console.log(`${String(width).padStart(4)}px ${path.padEnd(34)} astro=${r.sizeA} kit=${r.sizeB} diff=${r.diffPct.toFixed(3)}%`);
	}
	await ctx.close();
}
await browser.close();
console.log('worst diff %', worst.toFixed(3));
