import { describe, expect, it } from 'vitest';
import type { LessonCard } from '../../src/lib/domain/card';
import {
	coachSteps, completeHomeTutorial, findTutorialLesson, hasSeenTutorial, markTutorialAsSeen, resetTutorial, shouldShowHomeTutorial, shouldShowReaderTutorial, skipFirstTimeTutorial, startFirstTimeTutorial
} from '../../src/lib/domain/tutorial';
import { FlutterPrefs } from '../../src/lib/storage/prefs';

function store() {
	const m = new Map<string, string>();
	return { prefs: new FlutterPrefs({ getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) }), raw: m };
}
const card = (id: string, type: string) => ({ id, type }) as LessonCard;

describe('TutorialRepository port (same shared keys and rules as Flutter)', () => {
	it('shows nothing to a person who never started the first-time flow', () => {
		const { prefs } = store();
		expect(shouldShowHomeTutorial(prefs)).toBe(false);
		expect(shouldShowReaderTutorial(prefs)).toBe(false);
		expect(hasSeenTutorial(prefs)).toBe(true);
	});
	it('start turns both steps on; the Home step completes alone and the Reader step stays', () => {
		const { prefs } = store();
		startFirstTimeTutorial(prefs);
		expect(shouldShowHomeTutorial(prefs)).toBe(true);
		expect(shouldShowReaderTutorial(prefs)).toBe(true);
		expect(hasSeenTutorial(prefs)).toBe(false);
		completeHomeTutorial(prefs);
		expect(shouldShowHomeTutorial(prefs)).toBe(false);
		expect(shouldShowReaderTutorial(prefs)).toBe(true);
	});
	it('finishing or skipping ends everything and keeps the legacy marker', () => {
		const { prefs, raw } = store();
		startFirstTimeTutorial(prefs);
		markTutorialAsSeen(prefs);
		expect(shouldShowHomeTutorial(prefs)).toBe(false);
		expect(shouldShowReaderTutorial(prefs)).toBe(false);
		expect(raw.get('flutter.has_seen_reader_tutorial_v1')).toBe('true');
		startFirstTimeTutorial(prefs);
		skipFirstTimeTutorial(prefs);
		expect(shouldShowReaderTutorial(prefs)).toBe(false);
	});
	it('reset restarts the flow and removes the legacy marker', () => {
		const { prefs, raw } = store();
		markTutorialAsSeen(prefs);
		resetTutorial(prefs);
		expect(shouldShowHomeTutorial(prefs)).toBe(true);
		expect(shouldShowReaderTutorial(prefs)).toBe(true);
		expect(raw.has('flutter.has_seen_reader_tutorial_v1')).toBe(false);
	});
	it('writes exactly the keys Flutter reads, in its shared_preferences layout', () => {
		const { prefs, raw } = store();
		startFirstTimeTutorial(prefs);
		expect([...raw.entries()].sort()).toEqual([
			['flutter.first_time_tutorial_active_v1', 'true'],
			['flutter.has_seen_home_lesson_guide_v1', 'false'],
			['flutter.has_seen_reader_tutorial_v2', 'false']
		]);
	});
});

describe('guide content', () => {
	it('picks the first non-audio lesson, guided first, and none when nothing fits', () => {
		expect(findTutorialLesson([card('g1', 'audio'), card('g2', 'text')], [card('a', 'video')])?.id).toBe('g2');
		expect(findTutorialLesson([], [card('a', 'audio'), card('b', 'video')])?.id).toBe('b');
		expect(findTutorialLesson([card('', 'text')], [card('a', 'audio')])).toBeNull();
	});
	it('has two coach marks, plus the reading view switch only when the reader has it', () => {
		expect(coachSteps(false).map((s) => s.id)).toEqual(['word', 'phrase']);
		expect(coachSteps(true).map((s) => s.id)).toEqual(['word', 'phrase', 'mode']);
	});
});
