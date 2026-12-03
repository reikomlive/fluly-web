// The fingerprint a translation records of the English article it was made from (frontmatter `source`). When the English
// title, excerpt or text changes, the fingerprint no longer matches and the translation counts as outdated
// (`npm run blog:status` lists it, `npm run blog:translate` redoes it). Shared by the build and the scripts.
import { createHash } from 'node:crypto';

export function blogSourceHash(title: string, excerpt: string, body: string): string {
	return createHash('sha256').update(`${title.trim()}\n${excerpt.trim()}\n${body.trim()}`).digest('hex').slice(0, 12);
}
