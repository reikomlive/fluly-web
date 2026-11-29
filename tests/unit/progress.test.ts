import { describe, expect, it } from 'vitest';
import { levelDetails } from '../../src/lib/domain/progress';

describe('levelDetails (ProgressScreen._getLevelDetails)', () => {
	it('milestone boundaries', () => {
		expect(levelDetails(0)).toEqual({ level: 0, fullLabel: 'Building vocabulary', nextGoal: 500, progress: 0 });
		expect(levelDetails(499).level).toBe(0);
		expect(levelDetails(500)).toMatchObject({ level: 1, fullLabel: '500-word milestone', nextGoal: 1000, progress: 0 });
		expect(levelDetails(1500)).toMatchObject({ level: 2, nextGoal: 2000, progress: 0.5 });
		expect(levelDetails(3999)).toMatchObject({ level: 3, nextGoal: 4000 });
		expect(levelDetails(7999)).toMatchObject({ level: 4, nextGoal: 8000 });
		expect(levelDetails(8000)).toMatchObject({ level: 5, fullLabel: '8,000-word milestone', nextGoal: 16000, progress: 0 });
	});
});
