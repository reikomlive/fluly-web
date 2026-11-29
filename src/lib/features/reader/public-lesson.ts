// Lessons that are not in the bundled catalog (AI stories, community and shared lessons, any other Firestore id), read in the
// browser. Loaded on demand by the lesson route's universal load, so the first load of a prerendered lesson never includes it.
import { parseLesson, type Lesson } from '../../domain/lesson';
import { toLessonView, type LessonView } from '../../domain/lesson-view';
import { FirestoreUnavailableError, getDocument } from '../../firebase/firestore-rest';

export interface PublicLesson {
	lesson: Lesson;
	source: 'lessons' | 'generated_lessons';
}

/**
 * Firestore `lessons/{id}`, then `generated_lessons/{id}` only when `isPublic === true` (plan 3.1), read as an anonymous visitor.
 * Returns null for unknown or non-public lessons. Throws FirestoreUnavailableError when Firestore cannot be reached.
 */
export async function getPublicLesson(id: string, fetchFn: typeof fetch = fetch): Promise<PublicLesson | null> {
	const [lessonDoc, generatedDoc] = await Promise.all([getDocument('lessons', id, fetchFn), getDocument('generated_lessons', id, fetchFn)]);
	if (lessonDoc) return { lesson: parseLesson(lessonDoc, id), source: 'lessons' };
	if (generatedDoc && generatedDoc.isPublic === true) return { lesson: parseLesson(generatedDoc, id), source: 'generated_lessons' };
	return null;
}

export type RemoteLesson =
	| { status: 'found'; lesson: LessonView; source: PublicLesson['source'] }
	| { status: 'missing' }
	| { status: 'down' };

/** The three states the lesson page shows for a non-bundled id. Never rejects. */
export async function loadRemoteLesson(id: string, fetchFn: typeof fetch = fetch): Promise<RemoteLesson> {
	try {
		const found = await getPublicLesson(id, fetchFn);
		return found ? { status: 'found', lesson: toLessonView(found.lesson), source: found.source } : { status: 'missing' };
	} catch (e) {
		// An outage is never shown as "not found", which would look final. A document the parser cannot read is.
		return e instanceof FirestoreUnavailableError ? { status: 'down' } : { status: 'missing' };
	}
}
