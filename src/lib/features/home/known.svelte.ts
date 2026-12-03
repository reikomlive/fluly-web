// Shared state behind the "% known" bar on lesson cards. One vocabulary snapshot per signed-in person (Home hands over the one it
// already loaded; other screens load it once), and one word list per lesson: catalog cards fetch theirs from
// /catalog/cards/<lang>/words/<id>.json when they come on screen, own lessons read the text their card carries.
import type { LessonCard } from '$lib/domain/card';
import { catalogFileName } from '$lib/catalog-path';
import { knownStats, lessonWordIds, type KnownStats } from '$lib/domain/known-words';
import type { VocabularyItem } from '$lib/domain/vocabulary';
import { session } from '$lib/state/session.svelte';

/** A snapshot is reused for this long, so moving between screens does not reread the whole vocabulary. */
const FRESH_MS = 2 * 60_000;

class KnownWords {
	vocab = $state.raw<Map<string, VocabularyItem> | null>(null);
	/** Lesson id to its distinct clean ids (null: no list for it). */
	words = $state.raw<Record<string, string[] | null>>({});
	#vocabFor: { uid: string; at: number; loading: Promise<void> | null } | null = null;
	#pending = new Set<string>();
	#observer: IntersectionObserver | null = null;
	#watched = new Map<Element, LessonCard>();

	/** Home's own snapshot, so the cards do not read the vocabulary a second time. */
	setVocabulary(uid: string, vocab: Map<string, VocabularyItem>): void {
		this.#vocabFor = { uid, at: Date.now(), loading: null };
		this.vocab = vocab;
	}

	#ensureVocabulary(): void {
		const uid = session.status === 'signed-in' ? (session.user?.uid ?? null) : null;
		if (!uid) return;
		const v = this.#vocabFor;
		if (v && v.uid === uid && (v.loading || Date.now() - v.at < FRESH_MS)) return;
		const entry = { uid, at: Date.now(), loading: null as Promise<void> | null };
		this.#vocabFor = entry;
		entry.loading = (async () => {
			const [{ getBackend }, { loadVocabularyOnce }] = await Promise.all([import('$lib/firebase/backend'), import('./learner.svelte')]);
			const map = await loadVocabularyOnce(await getBackend(), uid);
			if (this.#vocabFor !== entry) return;
			entry.at = Date.now();
			entry.loading = null;
			this.vocab = map;
		})().catch(() => {
			if (this.#vocabFor === entry) entry.loading = null;
		});
	}

	#setWords(id: string, ids: string[] | null): void {
		this.words = { ...this.words, [id]: ids };
	}

	async #fetchWords(card: LessonCard): Promise<void> {
		if (card.id in this.words || this.#pending.has(card.id)) return;
		if (card.text !== undefined) {
			this.#setWords(card.id, lessonWordIds(card.text, card.language));
			return;
		}
		this.#pending.add(card.id);
		try {
			const r = await fetch(`/catalog/cards/${encodeURIComponent(card.language.toLowerCase())}/words/${encodeURIComponent(catalogFileName(card.id))}`);
			const list = r.ok ? ((await r.json()) as unknown) : null;
			this.#setWords(card.id, typeof list === 'string' && list !== '' ? list.split(' ') : null);
		} catch {
			// Offline or missing: the card simply has no bar; a later visit tries again.
		} finally {
			this.#pending.delete(card.id);
		}
	}

	/** A card element to fill once it is near the screen. Returns the clean-up. Guests get nothing (no vocabulary). */
	watch(el: Element, card: LessonCard): () => void {
		if (session.status !== 'signed-in') return () => {};
		this.#ensureVocabulary();
		if (card.id in this.words) return () => {};
		if (typeof IntersectionObserver === 'undefined') {
			void this.#fetchWords(card);
			return () => {};
		}
		this.#observer ??= new IntersectionObserver(
			(entries) => {
				for (const e of entries) {
					if (!e.isIntersecting) continue;
					const c = this.#watched.get(e.target);
					this.#observer!.unobserve(e.target);
					this.#watched.delete(e.target);
					if (c) void this.#fetchWords(c);
				}
			},
			{ rootMargin: '300px' }
		);
		this.#watched.set(el, card);
		this.#observer.observe(el);
		return () => {
			this.#observer?.unobserve(el);
			this.#watched.delete(el);
		};
	}

	stats(id: string): KnownStats | null {
		const vocab = this.vocab;
		const ids = this.words[id];
		if (!vocab || !ids || session.status !== 'signed-in') return null;
		return knownStats(ids, (w) => vocab.get(w)?.status ?? 0);
	}
}

export const knownWords = new KnownWords();
