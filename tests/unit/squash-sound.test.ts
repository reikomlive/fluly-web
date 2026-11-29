import { describe, expect, it, vi } from 'vitest';
import { MUTE_KEY, SQUASH_SOUND_URL, SquashSound, createSoundPlayer, type SoundPlayer } from '../../src/lib/features/games/squash/sound';
import { MemoryPrefs } from '../../src/lib/storage/prefs';
import { LEADERBOARD_LIMIT, leaderboardRows } from '../../src/lib/domain/games';

const fakePlayer = () => {
	const calls: string[] = [];
	const player: SoundPlayer = { preload: () => calls.push('preload'), play: () => calls.push('play') };
	return { calls, player };
};

describe('SquashSound', () => {
	it('creates nothing until a run starts: no player, no download', () => {
		const make = vi.fn(() => fakePlayer().player);
		const s = new SquashSound(new MemoryPrefs(), make);
		expect(make).not.toHaveBeenCalled();
		expect(s.muted).toBe(false);
		s.prepare();
		expect(make).toHaveBeenCalledTimes(1);
	});

	it('plays a squash once per call, and nothing after the game is over', () => {
		const { calls, player } = fakePlayer();
		const s = new SquashSound(new MemoryPrefs(), () => player);
		s.prepare();
		s.squash();
		s.squash();
		s.squash(true);
		expect(calls).toEqual(['preload', 'play', 'play']);
	});

	it('mute is remembered, never fetches or plays, and unmuting loads the file again', () => {
		const prefs = new MemoryPrefs();
		const a = fakePlayer();
		const s = new SquashSound(prefs, () => a.player);
		s.setMuted(true);
		expect(prefs.getBool(MUTE_KEY)).toBe(true);
		s.prepare();
		s.squash();
		expect(a.calls).toEqual([]);
		// a new visit starts muted
		const b = fakePlayer();
		const again = new SquashSound(prefs, () => b.player);
		expect(again.muted).toBe(true);
		again.prepare();
		again.squash();
		expect(b.calls).toEqual([]);
		again.setMuted(false);
		again.squash();
		expect(b.calls).toEqual(['preload', 'play']);
		expect(prefs.getBool(MUTE_KEY)).toBe(false);
	});
});

describe('createSoundPlayer', () => {
	it('builds the audio element lazily with the copied Flutter asset and restarts it for each play', () => {
		const made: Array<{ src: string; plays: number; currentTime: number; preload: string }> = [];
		const p = createSoundPlayer((src) => {
			const el = { src, plays: 0, currentTime: 5, preload: '', load() {}, play() { this.plays++; return Promise.resolve(); } };
			made.push(el);
			return el;
		});
		expect(made).toHaveLength(0);
		p.play();
		p.play();
		expect(made).toHaveLength(1);
		expect(made[0]).toMatchObject({ src: SQUASH_SOUND_URL, plays: 2, currentTime: 0, preload: 'auto' });
		expect(SQUASH_SOUND_URL).toBe('/squash/gem_shatter.mp3');
	});

	it('a refused play (autoplay policy) or a missing audio API never throws', async () => {
		const refuse = createSoundPlayer(() => ({ currentTime: 0, preload: '', load() {}, play: () => Promise.reject(new Error('NotAllowedError')) }));
		expect(() => refuse.play()).not.toThrow();
		const broken = createSoundPlayer(() => {
			throw new Error('no Audio');
		});
		expect(() => broken.play()).not.toThrow();
		await new Promise((r) => setTimeout(r, 0));
	});
});

describe('leaderboardRows', () => {
	const d = (id: string, data: Record<string, unknown>) => ({ id, data });
	it('orders by XP, then wins, then id; fills missing numbers with 0; takes the id from the document when userId is absent', () => {
		const rows = leaderboardRows([d('b', { userId: 'b', xpFromGames: 100, wins: 1, losses: 0, draws: 0, gamesPlayed: 1, winStreak: 1 }), d('a', { xpFromGames: 100, wins: 1 }), d('c', { userId: 'c', xpFromGames: 310, wins: 3, losses: 1, gamesPlayed: 4, winStreak: 3 }), d('z', {}), d('y', { xpFromGames: 'x' as never })]);
		expect(rows.map((r) => r.userId)).toEqual(['c', 'a', 'b', 'y', 'z']);
		expect(rows[0]).toEqual({ userId: 'c', wins: 3, losses: 1, draws: 0, gamesPlayed: 4, xpFromGames: 310, winStreak: 3 });
		expect(rows[1]).toMatchObject({ userId: 'a', losses: 0, gamesPlayed: 0 });
		expect(LEADERBOARD_LIMIT).toBe(20);
	});
});
