import { describe, expect, it } from 'vitest';
import { SquashEngine, extractTarget, matchScore, obstacleSpeed, spawnInterval, speechLocale, squashWords } from '../../src/lib/domain/squash';

// Expected values printed by the native engine's own calculate_match_score (src/lingua_squash_engine.cpp), compiled with cc and run on these pairs.
const NATIVE: Array<[string, string, number]> = [['maison', 'maison', 1], ['maizon', 'maison', 0.833333313], ['MAISON', 'maison', 1], ['mais', 'maison', 0.666666687], ['maisonette', 'maison', 1], ['chat', 'maison', 0], ['été', 'été', 1], ['eté', 'été', 0], ['bonjour tout', 'bonjour', 1], ['abc', 'abcdef', 0.5]];

describe('phonetic score = the native engine', () => {
	it.each(NATIVE)('%s vs %s', (a, b, expected) => expect(matchScore(a, b)).toBe(Math.fround(expected)));
	it('empty target is 0', () => expect(matchScore('x', '')).toBe(0));
	it('extractTarget drops a repeated previous word and keeps the best tail', () => {
		expect(extractTarget('chat maison', 'maison', 'chat')).toBe('maison');
		expect(extractTarget('um maison', 'maison', null)).toBe('maison');
		expect(extractTarget('   ', 'maison', null)).toBe('   ');
	});
});

const w = (t: string) => ({ id: t, text: t, translation: 'x', languageCode: 'fr' });
const run = (words = [w('maison'), w('chat')]) => new SquashEngine(words, 800, 600, () => 0.5);

describe('the run', () => {
	it('difficulty ramps from 15 s to 90 s', () => {
		expect(obstacleSpeed(0)).toBe(70);
		expect(obstacleSpeed(90)).toBeCloseTo(135);
		expect(spawnInterval(0)).toBe(4.2);
		expect(spawnInterval(90)).toBeCloseTo(2.5);
	});
	it('first word after 2.5 s; speaking it activates squash mode for 4 s (+5); hitting it then scores +10', () => {
		const g = run();
		g.update(2.6);
		expect(g.target?.text).toBe('maison');
		g.playerY = g.obstacles[0].y;
		while (g.obstacles[0].x > 250) g.update(0.05); // it travels in from the right at 70 px/s
		expect(g.hear(g.target!.text.slice(0, -1), false)).toBe(true); // the target is the newest word
		expect(g.score).toBe(5);
		expect(g.squashing).toBe(true);
		for (let i = 0; i < 100 && g.obstacles.length; i++) g.update(0.05);
		expect(g.events.map((e) => e.kind)).toContain('squash');
		expect(g.score).toBe(15);
		expect(g.lives).toBe(3);
	});
	it('an obstacle hit without squash mode costs a life; three end the run after 0.9 s', () => {
		const g = run([w('a')]);
		let t = 0;
		while (g.lives > 0 && t < 200) {
			g.update(0.05);
			t += 0.05;
			if (g.obstacles[0]) g.playerY = g.obstacles[0].y;
		}
		expect(g.lives).toBe(0);
		expect(g.over).toBe(false);
		g.update(1);
		expect(g.over).toBe(true);
		expect(g.result()).toMatchObject({ stumbles: 1, wordsSeen: 1, wordsSquashed: 0 });
	});
	it('a wrong final result counts an attempt, a partial one does not; the squash timer runs out', () => {
		const g = run();
		g.update(2.6);
		g.hear('xxxxxx', false);
		expect(g.result().speechAttempts).toBe(0);
		g.hear('xxxxxx', true);
		expect(g.result().speechAttempts).toBe(1);
		expect(g.hear('maison', true)).toBe(true);
		expect(g.hear('maison', true)).toBe(false); // already squashing
		g.update(4.1);
		expect(g.squashing).toBe(false);
	});
	it('result XP is max(10, 0.8 * score); the player is dragged between 100 and height - 100', () => {
		const g = run();
		expect(g.result().xpAwarded).toBe(10);
		g.score = 100;
		expect(g.result().xpAwarded).toBe(80);
		g.movePlayer(-1000);
		expect(g.playerY).toBe(100);
		g.movePlayer(5000);
		expect(g.playerY).toBe(500);
	});
	it('locales and words', () => {
		expect(speechLocale('fr')).toBe('fr_FR');
		expect(speechLocale('pt-BR')).toBe('pt_br');
		expect(speechLocale('')).toBe('en_US');
		expect(squashWords([{ id: '1', word: 'a', translation: 'x', language: 'FR' }, { id: '2', word: 'b', translation: '...', language: 'fr' }, { id: '3', word: 'c', translation: 'y', language: 'es' }], 'fr').map((x) => x.id)).toEqual(['1']);
	});
});
