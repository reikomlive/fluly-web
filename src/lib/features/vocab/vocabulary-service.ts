// Port of VocabularyService (shared_ui/lib/services/lesson/vocabulary/vocabulary_service.dart):
// paged load (1,000 per page, ordered by documentId), deck optimisation persisted in chunks, and update/delete.
import type { Backend } from '../../firebase/backend';
import { optimizeDeck } from '../../domain/deck-optimizer';
import { hasUsableTranslation, parseVocabularyItem, reviewDocId, vocabularyToMap, type VocabularyItem } from '../../domain/vocabulary';

export const VOCAB_BATCH_SIZE = 1000;

/** `pageSize` is only overridden by tests; the real backend reads 1,000 documents per page like Flutter. */
export async function loadVocabulary(backend: Backend, uid: string, pageSize?: number): Promise<VocabularyItem[]> {
	const all: VocabularyItem[] = [];
	let cursor: unknown | null = null;
	for (;;) {
		const page = await backend.getVocabularyPage(uid, cursor, pageSize);
		for (const doc of page.items) {
			if (doc.id.trim() === '') continue;
			try {
				const item = parseVocabularyItem(doc.data, doc.id, { userIdFromPath: uid });
				if (item.word.trim() === '') continue;
				all.push(item);
			} catch {
				// a malformed document is skipped, as Flutter does
			}
		}
		if (page.next === null) break;
		cursor = page.next;
	}
	const optimized = optimizeDeck(all);
	if (optimized.changedItems.length > 0) {
		try {
			await backend.writeVocabulary(
				uid,
				optimized.changedItems
					.map((i) => ({ id: i.id.trim() !== '' ? i.id.trim() : i.word.toLowerCase().trim(), data: vocabularyToMap(i) }))
					.filter((e) => e.id !== '')
			);
		} catch {
			// optimisation is useful but must never stop the vocabulary from loading
		}
	}
	return optimized.items;
}

/** updateVocabulary: skipped for an empty word or an unusable translation; writes the full toMap with merge to the document's stored id (in place). */
export async function updateVocabulary(backend: Backend, uid: string, item: VocabularyItem): Promise<boolean> {
	const id = reviewDocId(item);
	if (id === '' || !hasUsableTranslation(item.translation)) return false;
	await backend.writeVocabulary(uid, [{ id, data: vocabularyToMap({ ...item, userId: item.userId || uid }) }]);
	return true;
}
