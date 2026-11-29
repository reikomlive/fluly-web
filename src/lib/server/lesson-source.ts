import { parseLesson, type Lesson } from '../domain/lesson';
import { getCatalogLesson } from './catalog';
import { getDocument } from './firestore-rest';

export interface PublicLesson {
	lesson: Lesson;
	source: 'catalog' | 'lessons' | 'generated_lessons';
}

/**
 * Catalog (build time), then Firestore `lessons/{id}`, then `generated_lessons/{id}` only when
 * `isPublic === true` (plan 3.1). Returns null for unknown or non-public lessons.
 * Throws FirestoreUnavailableError when Firestore cannot be reached (the caller must not cache that).
 */
export async function getPublicLesson(id: string, fetchFn: typeof fetch = fetch): Promise<PublicLesson | null> {
	const bundled = getCatalogLesson(id);
	if (bundled) return { lesson: bundled, source: 'catalog' };

	const [lessonDoc, generatedDoc] = await Promise.all([
		getDocument('lessons', id, fetchFn),
		getDocument('generated_lessons', id, fetchFn)
	]);
	if (lessonDoc) return { lesson: parseLesson(lessonDoc, id), source: 'lessons' };
	if (generatedDoc && generatedDoc.isPublic === true) {
		return { lesson: parseLesson(generatedDoc, id), source: 'generated_lessons' };
	}
	return null;
}
