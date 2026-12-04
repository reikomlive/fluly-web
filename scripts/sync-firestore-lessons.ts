// Usage: npm run sync-firestore-lessons   (env PUBLIC_FIREBASE_API_KEY and PUBLIC_FIREBASE_PROJECT_ID, read from .env; FIRESTORE_LESSONS_DIR)
// Reads the public lesson collections anonymously (the rules allow it: `lessons` is `read: if true`, `generated_lessons` needs
// isPublic == true) and writes data/firestore-lessons/<lang>.json. Read only: nothing is ever written to Firestore.
// The build never calls this: `npm run build` folds the committed snapshot in, offline.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mapCatalogLesson } from '../src/lib/domain/lesson';
import { isEmptyCatalogVideo } from '../src/lib/domain/lesson-search';
import { fetchWhereEquals } from './lib/firestore-rest';
import { GENERATED_OWNER, SYSTEM_OWNERS, slimDoc, writeSnapshot, type SnapshotRecord } from './lib/firestore-snapshot';
import { wordFrequencies } from './lib/catalog-builder';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
function envValue(name: string): string {
	if (process.env[name]) return process.env[name]!;
	const envFile = resolve(root, '.env');
	const line = existsSync(envFile) ? readFileSync(envFile, 'utf8').split('\n').find((l) => l.startsWith(`${name}=`)) : undefined;
	if (!line) throw new Error(`${name} is not set (it is the site's public web config, in .env).`);
	return line.slice(name.length + 1).trim();
}
const o = { projectId: envValue('PUBLIC_FIREBASE_PROJECT_ID'), apiKey: envValue('PUBLIC_FIREBASE_API_KEY') };
const outDir = process.env.FIRESTORE_LESSONS_DIR ?? resolve(root, 'data/firestore-lessons');

const byLanguage = new Map<string, SnapshotRecord[]>();
const counts: Record<string, number> = {};
const add = (doc: Record<string, unknown>, owner: string) => {
	const lesson = mapCatalogLesson({ ...doc, userId: doc.userId ?? owner }, String(doc.language ?? ''), owner);
	if (!lesson || lesson.language === '') return;
	// loadAllSystemFromFirestore drops a catalogue video that has no text.
	if (isEmptyCatalogVideo(lesson)) return;
	const hasText = lesson.content.trim() !== '' || lesson.sentences.length > 0 || lesson.transcript.length > 0;
	const record: SnapshotRecord = { d: slimDoc({ ...doc, userId: owner === GENERATED_OWNER ? GENERATED_OWNER : (doc.userId ?? owner) }) };
	// The recommender only ranks the cards the Home lists; generated lessons are listed as one card per level, so they need no word counts.
	if (hasText && owner !== GENERATED_OWNER) record.f = wordFrequencies(lesson);
	const key = lesson.language.toLowerCase();
	if (!byLanguage.has(key)) byLanguage.set(key, []);
	byLanguage.get(key)!.push(record);
	counts[owner] = (counts[owner] ?? 0) + 1;
};

for (const owner of SYSTEM_OWNERS) for (const doc of await fetchWhereEquals(o, 'lessons', 'userId', owner)) add(doc, owner);
for (const doc of await fetchWhereEquals(o, 'generated_lessons', 'isPublic', true)) add(doc, GENERATED_OWNER);
writeSnapshot(outDir, byLanguage);
writeFileSync(resolve(outDir, '_synced.json'), JSON.stringify({ syncedAt: new Date().toISOString(), languages: byLanguage.size, counts }, null, 1) + '\n');
console.log(`firestore lessons: ${Object.values(counts).reduce((a, b) => a + b, 0)} in ${byLanguage.size} languages -> ${outDir}`, counts);
