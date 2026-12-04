import { describe, expect, it } from 'vitest';
import type { LessonCard } from '../../src/lib/domain/card';
import { explainKey, explainPrefKey, parseExplanation, saveExplanation, savedExplanation, takeFreeExplanation } from '../../src/lib/domain/explain';
import { buildRewrittenLessonDoc, MAX_REWRITE_CONTENT, parseRewrite, REWRITE_LEVELS, rewriteIsCut, rewriteSource } from '../../src/lib/domain/rewrite';
import { aiRecommendation, deepCandidates, parseChoice, recommendPlan, toCandidates, type ScoreInput } from '../../src/lib/domain/smart-recommender';
import { menuEntries } from '../../src/lib/domain/lesson-actions';
import { MemoryPrefs } from '../../src/lib/storage/prefs';

const NOW = new Date('2026-12-04T00:00:00Z');
const c = (id: string, o: Partial<LessonCard> = {}): LessonCard => ({ id, title: id, language: 'fr', type: 'text', owner: 'user1', imageUrl: null, difficulty: 'A1', genre: 'general', seriesId: null, seriesTitle: null, seriesIndex: null, tags: [], durationSeconds: null, createdAt: '2020-01-01T00:00:00Z', createdAtKind: 'string', mediaKind: 'none', ...o });
const input: ScoreInput = { level: 'advanced', topics: [], mood: '', seen: new Set<string>(), now: NOW };

describe('AI Rewrite', () => {
	it('offers the five levels of the Target Level dialog', () => {
		expect([...REWRITE_LEVELS]).toEqual(['A1', 'A2', 'B1', 'B2', 'C1']);
	});
	it('the menu has AI Rewrite first, with the Pro badge unless the person has Premium', () => {
		const card = { owner: 'u1', isFavorite: false, isPublic: false };
		expect(menuEntries(card, 'u1', null, { premium: false })[0]).toEqual({ action: 'rewrite', label: 'AI Rewrite', pro: true });
		expect(menuEntries(card, 'u1', null, { premium: true })[0]).toEqual({ action: 'rewrite', label: 'AI Rewrite', pro: false });
		expect(menuEntries(card, null, null, { premium: false }).map((e) => e.action)).toEqual(['rewrite', 'share']);
		expect(menuEntries(card, 'u1').some((e) => e.action === 'rewrite')).toBe(false);
	});
	it('reads the server answer: text, off without a key, anything else unusable', () => {
		expect(parseRewrite({ configured: true, content: 'Hello.' })).toEqual({ kind: 'text', content: 'Hello.' });
		expect(parseRewrite({ configured: false })).toEqual({ kind: 'off' });
		expect(parseRewrite({ configured: true, content: '  ' })).toEqual({ kind: 'bad' });
		expect(parseRewrite([1])).toEqual({ kind: 'bad' });
		expect(parseRewrite(null)).toEqual({ kind: 'bad' });
	});
	it('the source text is the content, else the sentences, capped to what the server takes', () => {
		expect(rewriteSource({ content: ' A b. ' })).toBe('A b.');
		expect(rewriteSource({ content: '', sentences: ['One.', 'Two.'] })).toBe('One. Two.');
		expect(rewriteSource({ content: '', sentences: [] })).toBeNull();
		expect(rewriteSource({ content: 'x'.repeat(MAX_REWRITE_CONTENT + 50) })?.length).toBe(MAX_REWRITE_CONTENT);
		expect(rewriteIsCut({ content: 'x'.repeat(MAX_REWRITE_CONTENT + 1) })).toBe(true);
		expect(rewriteIsCut({ content: 'x'.repeat(MAX_REWRITE_CONTENT) })).toBe(false);
		expect(rewriteIsCut({ content: '', sentences: ['y'.repeat(MAX_REWRITE_CONTENT), 'z'] })).toBe(true);
	});
	it('the new lesson is a favorite AI text titled with its level, naming the original author', () => {
		const doc = buildRewrittenLessonDoc({ title: 'Le chat', language: 'fr', genre: 'news', imageUrl: 'i.jpg', seriesId: 's', seriesTitle: 'S', seriesIndex: 2, userId: 'old' }, 'Nouveau texte.', { id: 'n1', uid: 'me', level: 'B1', originalAuthorId: 'old', now: NOW });
		expect(doc).toMatchObject({ id: 'n1', userId: 'me', title: 'Le chat (B1)', language: 'fr', content: 'Nouveau texte.', type: 'text', originality: 'ai_story', source: 'ai', isFavorite: true, difficulty: 'B1', genre: 'news', imageUrl: 'i.jpg', originalAuthorId: 'old', seriesId: 's', seriesTitle: 'S', seriesIndex: 2, isLocal: false, isPublic: false, sentences: [], transcript: [], videoUrl: null });
		expect(doc.createdAt).toBe(NOW.toISOString());
	});
});

describe('AI word explanation', () => {
	it('keeps the cache key and the preferences key of the app', () => {
		expect(explainKey('  Gato ', 'es', 'en')).toBe('es_en_gato');
		expect(explainPrefKey('es_en_gato')).toBe('ai_expl_es_en_gato');
	});
	it('saves only an explanation longer than ten characters', () => {
		const p = new MemoryPrefs();
		saveExplanation(p, 'k', 'short');
		expect(savedExplanation(p, 'k')).toBeNull();
		saveExplanation(p, 'k', 'Meaning: a small pet.');
		expect(savedExplanation(p, 'k')).toBe('Meaning: a small pet.');
		expect(p.map.get('ai_expl_k')).toBe('Meaning: a small pet.');
	});
	it('a free person gets five a day, and a new day starts again', () => {
		const p = new MemoryPrefs();
		for (let i = 0; i < 5; i++) expect(takeFreeExplanation(p, '2026-12-04')).toBe(true);
		expect(takeFreeExplanation(p, '2026-12-04')).toBe(false);
		expect(p.getInt('ai_usage_count')).toBe(5);
		expect(takeFreeExplanation(p, '2026-12-05')).toBe(true);
		expect(p.getInt('ai_usage_count')).toBe(1);
		expect(p.getString('ai_usage_date')).toBe('2026-12-05');
	});
	it('reads the server answer', () => {
		expect(parseExplanation({ configured: true, explanation: ' Meaning. ' })).toEqual({ kind: 'text', text: 'Meaning.' });
		expect(parseExplanation({ configured: false })).toEqual({ kind: 'off' });
		expect(parseExplanation({ explanation: '' })).toEqual({ kind: 'bad' });
	});
});

describe('the finder AI step', () => {
	it('asks the AI only when the best score is under 2 and the pool has three lessons', () => {
		const thin = [c('a'), c('b'), c('c'), c('d')];
		const plan = recommendPlan(thin, 'fr', input, () => 0);
		expect(plan.local).not.toBeNull();
		expect(plan.candidates?.length).toBe(4);
		expect(recommendPlan([c('a'), c('b')], 'fr', input).candidates).toBeNull();
		const strong = [c('a', { difficulty: 'C1' }), c('b'), c('c')];
		expect(recommendPlan(strong, 'fr', input).candidates).toBeNull();
		expect(recommendPlan([], 'fr', input)).toEqual({ local: null, candidates: null });
	});
	it('the candidates are the best twenty', () => {
		const many = Array.from({ length: 30 }, (_, i) => c(`l${i}`));
		expect(recommendPlan(many, 'fr', input).candidates?.length).toBe(20);
	});
	it('Deep Analysis takes twenty lessons of the language in a random order', () => {
		const many = [...Array.from({ length: 30 }, (_, i) => c(`l${i}`)), c('de1', { language: 'de' })];
		const a = deepCandidates(many, 'fr', () => 0);
		const b = deepCandidates(many, 'fr', () => 0.99);
		expect(a.length).toBe(20);
		expect(a.every((x) => x.language === 'fr')).toBe(true);
		expect(a.map((x) => x.id)).not.toEqual(b.map((x) => x.id));
		expect(deepCandidates([c('x', { language: 'de' })], 'fr').length).toBe(1);
	});
	it('sends only lessons the server accepts', () => {
		const out = toCandidates([c('ok1', { title: '  A  title ', genre: 'g'.repeat(50) }), c('bad id!'), c('empty', { title: '  ' }), c('x'.repeat(65))]);
		expect(out).toEqual([{ id: 'ok1', title: 'A title', genre: 'g'.repeat(40), level: 'A1', type: 'text' }]);
	});
	it('sends a lesson id once', () => {
		expect(toCandidates([c('a'), c('b'), c('a', { title: 'Again' })]).map((x) => x.id)).toEqual(['a', 'b']);
	});
	it('uses the AI choice only when it is one of the lessons sent', () => {
		const sent = [{ id: 'a' }, { id: 'b' }];
		expect(parseChoice({ configured: true, lessonId: 'b', reason: ' Fun. ' }, sent)).toEqual({ kind: 'choice', id: 'b', reason: 'Fun.' });
		expect(parseChoice({ configured: true, lessonId: 'z', reason: 'x' }, sent)).toEqual({ kind: 'bad' });
		expect(parseChoice({ configured: false }, sent)).toEqual({ kind: 'off' });
		expect(parseChoice('no', sent)).toEqual({ kind: 'bad' });
		const cards = [c('a'), c('b')];
		expect(aiRecommendation(cards, { id: 'b', reason: 'Fun.' })).toMatchObject({ card: { id: 'b' }, aiReason: 'Fun.', reasons: [] });
		expect(aiRecommendation(cards, { id: 'q', reason: '' })).toBeNull();
	});
});
