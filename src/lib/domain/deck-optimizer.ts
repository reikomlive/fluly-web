// Port of packages/learning_core/lib/src/learning/vocabulary_deck_optimizer.dart.
import type { VocabularyItem } from './vocabulary';

export function normalizeForm(value: string): string {
	return value.toLowerCase().replace(/[^\p{L}\p{N}'’-]+/gu, ' ').replace(/\s+/g, ' ').trim();
}

export function normalizedLexeme(item: VocabularyItem): string {
	return normalizeForm(item.baseForm.trim() !== '' ? item.baseForm : item.word);
}

const UNSEGMENTED = /[぀-ヿ㐀-鿿฀-๿]/;
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function textContainsForm(text: string, form: string): boolean {
	const t = normalizeForm(text);
	const f = normalizeForm(form);
	if (t === '' || f === '') return false;
	if (UNSEGMENTED.test(f)) return t.includes(f);
	return new RegExp(`(?:^| )${escapeRe(f)}(?: |$)`).test(t);
}

export interface Optimization {
	items: VocabularyItem[];
	changedItems: VocabularyItem[];
}

export const hasAudioContext = (i: VocabularyItem) => (i.sourceAudioUrl?.trim() ?? '') !== '' || (i.sourceVideoUrl?.trim() ?? '') !== '';

function contextScore(i: VocabularyItem): number {
	let s = 0;
	if ((i.sentenceContext?.trim() ?? '') !== '') s += 2;
	if (hasAudioContext(i)) s += 2;
	if (i.translation.trim() !== '') s += 1;
	return s;
}

function comparePrimary(a: VocabularyItem, b: VocabularyItem): number {
	if (a.isSuspended !== b.isSuspended) return a.isSuspended ? 1 : -1;
	const ctx = contextScore(b) - contextScore(a);
	if (ctx !== 0) return ctx;
	const enc = b.timesEncountered - a.timesEncountered;
	if (enc !== 0) return enc;
	const rev = b.reviewCount - a.reviewCount;
	if (rev !== 0) return rev;
	return a.createdAt.getTime() - b.createdAt.getTime();
}

function sameForms(a: string[], b: string[]): boolean {
	const left = new Set(a.map(normalizeForm).filter((f) => f !== ''));
	const right = new Set(b.map(normalizeForm).filter((f) => f !== ''));
	return left.size === right.size && [...left].every((x) => right.has(x));
}

/** Normalises lexical forms and suspends redundant duplicate cards (same language and lemma). */
export function optimizeDeck(source: Iterable<VocabularyItem>): Optimization {
	const items = [...source];
	const groups = new Map<string, VocabularyItem[]>();
	for (const item of items) {
		const lexeme = normalizedLexeme(item);
		if (lexeme === '') continue;
		const key = `${item.language.toLowerCase().trim()}::${lexeme}`;
		if (!groups.has(key)) groups.set(key, []);
		groups.get(key)!.push(item);
	}
	const replacements = new Map<string, VocabularyItem>();
	for (const group of groups.values()) {
		if (group.length <= 1) continue;
		// Dart's List.sort is not guaranteed stable; ties fall through to createdAt, then keep input order here.
		const ranked = [...group].sort(comparePrimary);
		let primary = ranked[0];
		const all = new Set<string>([primary.word, primary.baseForm, ...primary.inflections]);
		for (const dup of ranked.slice(1)) {
			for (const f of [dup.word, dup.baseForm, ...dup.inflections]) all.add(f);
			const reason = `duplicate_lemma:${primary.id}`;
			if (!dup.isSuspended || dup.suspensionReason !== reason) {
				replacements.set(dup.id, { ...dup, isSuspended: true, suspensionReason: reason });
			}
		}
		for (const f of [...all]) if (f.trim() === '') all.delete(f);
		const inflections = [...all].sort();
		if (!sameForms(primary.inflections, inflections)) {
			primary = { ...primary, inflections };
			replacements.set(primary.id, primary);
		}
	}
	return { items: items.map((i) => replacements.get(i.id) ?? i), changedItems: [...replacements.values()] };
}
