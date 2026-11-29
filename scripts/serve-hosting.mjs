// A small local stand-in for static Firebase Hosting, used by the e2e suite and `npm run preview`. It reads the real Hosting
// config and applies its rules in Hosting's documented order: redirects, then exact static files (with cleanUrls and
// trailingSlash), then rewrites (to a file only: there is no server), then 404.html with status 404. Headers rules are added to
// every response whose path matches. It is not Hosting (no CDN, no i18n rewrites), only enough to test what the config means.
// Usage: node scripts/serve-hosting.mjs [--config hosting/firebase.proposed.json] [--public <dir>] [--port 4176]
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';

const arg = (name, fallback) => {
	const i = process.argv.indexOf(`--${name}`);
	return i > 0 ? process.argv[i + 1] : fallback;
};

/** Hosting glob (`**`, `*`, `?`, `@(a|b)`) to a RegExp over the decoded path. */
export function globToRegExp(glob) {
	let re = '';
	for (let i = 0; i < glob.length; i++) {
		const c = glob[i];
		if (c === '*' && glob[i + 1] === '*') {
			i++;
			if (glob[i + 1] === '/') {
				i++;
				re += '(?:.*/)?';
			} else re += '.*';
		} else if (c === '*') re += '[^/]*';
		else if (c === '?') re += '[^/]';
		else if (c === '@' && glob[i + 1] === '(') {
			const end = glob.indexOf(')', i);
			re += `(?:${glob.slice(i + 2, end).split('|').map((s) => s.replace(/[.+^${}()[\]\\]/g, '\\$&')).join('|')})`;
			i = end;
		} else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
	}
	return new RegExp(`^${re}$`);
}

/** The hosting entry for the site (an array config lists several targets; the one with `site` or the first wins). */
export function siteConfig(cfg) {
	const h = cfg.hosting;
	return Array.isArray(h) ? (h.find((x) => x.site) ?? h[0]) : h;
}

const TYPES = {
	'.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
	'.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.xml': 'application/xml; charset=utf-8',
	'.txt': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
	'.webp': 'image/webp', '.avif': 'image/avif', '.ico': 'image/x-icon', '.gif': 'image/gif', '.woff2': 'font/woff2',
	'.webmanifest': 'application/manifest+json', '.mp3': 'audio/mpeg', '.wav': 'audio/wav'
};

/**
 * Decides what Hosting does for one path: { status, location } for a redirect, { status, file } for a file, { status: 404 }.
 * Pure apart from the file system checks, so the unit tests can call it.
 */
export function route(site, root, rawPath) {
	let path;
	try {
		path = decodeURIComponent(rawPath);
	} catch {
		return { status: 400 };
	}
	for (const r of site.redirects ?? []) {
		if (globToRegExp(r.source).test(path)) return { status: r.type ?? 301, location: r.destination };
	}
	if (site.trailingSlash === false && path.length > 1 && path.endsWith('/')) return { status: 301, location: rawPath.replace(/\/+$/, '') };
	if (site.cleanUrls && path.endsWith('.html')) return { status: 301, location: rawPath.replace(/(?:\/index)?\.html$/, '') || '/' };

	const file = (p) => {
		const abs = normalize(join(root, p));
		if (abs !== root && !abs.startsWith(root + sep)) return null;
		return existsSync(abs) && statSync(abs).isFile() ? abs : null;
	};
	const hit = file(path) ?? (site.cleanUrls ? file(`${path}.html`) : null) ?? file(join(path, 'index.html'));
	if (hit) return { status: 200, file: hit };

	for (const r of site.rewrites ?? []) {
		if (!globToRegExp(r.source).test(path)) continue;
		if (!r.destination) return { status: 500, error: `rewrite ${r.source} has no file destination (a static site cannot run ${JSON.stringify(r)})` };
		const dest = file(r.destination);
		if (dest) return { status: 200, file: dest };
	}
	const notFound = file('404.html');
	return notFound ? { status: 404, file: notFound } : { status: 404 };
}

/** @returns {Record<string, string>} */
export function headersFor(site, rawPath) {
	let path = rawPath;
	try {
		path = decodeURIComponent(rawPath);
	} catch {
		// keep it raw
	}
	/** @type {Record<string, string>} */
	const out = {};
	for (const rule of site.headers ?? []) {
		const re = rule.regex ? new RegExp(rule.regex) : globToRegExp(rule.source);
		if (!re.test(path)) continue;
		for (const { key, value } of rule.headers) out[key.toLowerCase()] = value;
	}
	return out;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename);
if (isMain) {
	const site = siteConfig(JSON.parse(readFileSync(arg('config', 'hosting/firebase.proposed.json'), 'utf8')));
	const root = resolve(arg('public', site.public));
	const port = Number(arg('port', process.env.PORT ?? '4176'));
	createServer((req, res) => {
		const url = new URL(req.url ?? '/', 'http://local');
		const r = route(site, root, url.pathname);
		const headers = headersFor(site, url.pathname);
		if (r.location) {
			res.writeHead(r.status, { ...headers, location: r.location + (r.location.includes('?') ? '' : url.search) }).end();
			return;
		}
		if (!r.file) {
			res.writeHead(r.status, { 'content-type': 'text/plain; charset=utf-8', ...headers }).end(r.error ?? 'Not Found');
			return;
		}
		res.writeHead(r.status, { 'content-type': TYPES[extname(r.file)] ?? 'application/octet-stream', ...headers });
		if (req.method === 'HEAD') res.end();
		else createReadStream(r.file).pipe(res);
	}).listen(port, () => console.log(`static hosting (${root}) on http://localhost:${port}`));
}
