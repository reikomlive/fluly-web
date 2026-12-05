// Which cards are Flutter's text card and what their preview line holds (text_lesson_card.dart, the call sites listed on isTextCard).
import { describe, expect, it } from 'vitest';
import { isTextCard, previewOf, previewSource, toCard, PREVIEW_MAX, type LessonCard } from '../../src/lib/domain/card';
import { mapCatalogLesson } from '../../src/lib/domain/lesson';
import { foldSnapshot } from '../../scripts/lib/firestore-fold';
import { slimDoc } from '../../scripts/lib/firestore-snapshot';

const base = { id: 'x', type: 'video', genre: 'drama', owner: 'system_native', mediaKind: 'video', imageUrl: null } as Pick<LessonCard, 'id' | 'type' | 'genre' | 'owner' | 'mediaKind' | 'imageUrl'>;
const lesson = (extra: Record<string, unknown> = {}) =>
	mapCatalogLesson({ id: 'l1', title: 'T', language: 'fr', type: 'text', difficulty: 'A1', genre: 'daily_life', content: 'Bonjour le monde. Ceci est une phrase.', ...extra }, 'fr', 'system_storybooks')!;

describe('isTextCard (the app: lesson.type == text)', () => {
	it('is true for text lessons, even with a picture', () => {
		expect(isTextCard({ ...base, type: 'text', mediaKind: 'none' })).toBe(true);
		expect(isTextCard({ ...base, type: 'text', mediaKind: 'none', imageUrl: 'https://example.com/a.jpg' })).toBe(true);
	});
	it('is true for the generated Guided Lessons and the Tatoeba playlists (guided_courses_section.dart:304,331)', () => {
		expect(isTextCard({ ...base, type: 'story', owner: 'system_generated', mediaKind: 'none' })).toBe(true);
		expect(isTextCard({ ...base, id: 'tatoeba_fr_beginner_part1', genre: 'sentence_practice', type: 'story', mediaKind: 'none' })).toBe(true);
	});
	it('is false for video and audio cards', () => {
		expect(isTextCard(base)).toBe(false);
		expect(isTextCard({ ...base, type: 'audio', mediaKind: 'audio' })).toBe(false);
		expect(isTextCard({ ...base, type: 'audio', mediaKind: 'youtube-audio' })).toBe(false);
	});
	it('is true for a card with no media and no picture, false when it has a picture', () => {
		expect(isTextCard({ ...base, type: 'story', mediaKind: 'none' })).toBe(true);
		expect(isTextCard({ ...base, type: 'story', mediaKind: 'none', imageUrl: 'https://example.com/a.jpg' })).toBe(false);
	});
	it('community row: anything that is not a video or audio (community_lessons_preview_section.dart:268)', () => {
		expect(isTextCard({ ...base, type: 'ai_story', mediaKind: 'none', imageUrl: 'https://example.com/a.jpg' }, true)).toBe(true);
		expect(isTextCard({ ...base, type: 'video', mediaKind: 'none' }, true)).toBe(false);
		expect(isTextCard({ ...base, type: 'ai_story', mediaKind: 'video' }, true)).toBe(false);
	});
});

describe('previewOf', () => {
	it('returns short text as it is, newlines as spaces', () => {
		expect(previewOf('Un.\n\nDeux.\n  Trois.')).toBe('Un. Deux. Trois.');
	});
	it('cuts at a whole word within the cap and marks the cut', () => {
		const words = Array.from({ length: 200 }, (_, i) => `mot${i}`).join(' ');
		const p = previewOf(words);
		expect(p.endsWith('…')).toBe(true);
		expect(p.length).toBeLessThanOrEqual(PREVIEW_MAX + 1);
		expect(words.startsWith(p.slice(0, -1))).toBe(true);
		expect(words[p.length - 1]).toBe(' '); // the cut is at a word boundary
	});
	it('cuts text without spaces at the cap', () => {
		const p = previewOf('あ'.repeat(PREVIEW_MAX * 2));
		expect(Array.from(p)).toHaveLength(PREVIEW_MAX + 1);
	});
	it('is empty for no text', () => {
		expect(previewOf('  \n ')).toBe('');
	});
});

describe('previewSource (content, else sentences, else transcript)', () => {
	it('follows text_lesson_card.dart', () => {
		expect(previewSource(lesson())).toBe('Bonjour le monde. Ceci est une phrase.');
		expect(previewSource(lesson({ content: ' ', sentences: ['A.', 'B.'] }))).toBe('A. B.');
		expect(previewSource(lesson({ content: '', sentences: [], transcript: [{ text: 'T1', start: 0, end: 1 }, { text: 'T2', start: 1, end: 2 }] }))).toBe('T1 T2');
	});
});

describe('toCard preview', () => {
	it('is on text cards only', () => {
		expect(toCard(lesson(), 'system_storybooks').preview).toBe('Bonjour le monde. Ceci est une phrase.');
		expect(toCard(lesson({ type: 'video', videoUrl: 'https://example.com/v.mp4' }), 'system_native').preview).toBeUndefined();
	});
	it('uses the stored preview of a lesson without text, else its topic, else none', () => {
		const empty = lesson({ content: '', metadata: { topic: 'Talking about hobbies' } });
		expect(toCard(empty, 'system_generated', false, 'Le debut du texte').preview).toBe('Le debut du texte');
		expect(toCard(empty, 'system_generated', false).preview).toBe('Talking about hobbies');
		expect(toCard(lesson({ content: '' }), 'system_generated', false).preview).toBeUndefined();
	});
});

describe('snapshot fold', () => {
	it('gives a stored preview to the generated guided card and to a remote text card', () => {
		const d = (id: string, extra: Record<string, unknown> = {}) => slimDoc({ id, title: id, language: 'tl', userId: 'system_generated', type: 'text', difficulty: 'A1', genre: 'daily_life', createdAt: '2026-01-01T00:00:00Z', metadata: {}, ...extra });
		const fold = foldSnapshot([{ language: 'tl', record: { d: d('g1'), p: 'Isang kuwento.' } }, { language: 'tl', record: { d: d('r1', { userId: 'system' }), p: 'Ibang kuwento.' } }], new Map());
		expect(fold.remote.get('g1')?.preview).toBe('Isang kuwento.');
		expect(fold.remote.get('r1')?.preview).toBe('Ibang kuwento.');
	});
});
