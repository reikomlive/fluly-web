// Port of ProgressScreen._getLevelDetails (packages/shared_ui/lib/screens/progress/progress_screen.dart:45-110).
export interface LevelDetails {
	level: number;
	fullLabel: string;
	nextGoal: number;
	progress: number;
}

const STEPS: Array<{ below: number; level: number; label: string; next: number; from: number }> = [
	{ below: 500, level: 0, label: 'Building vocabulary', next: 500, from: 0 },
	{ below: 1000, level: 1, label: '500-word milestone', next: 1000, from: 500 },
	{ below: 2000, level: 2, label: '1,000-word milestone', next: 2000, from: 1000 },
	{ below: 4000, level: 3, label: '2,000-word milestone', next: 4000, from: 2000 },
	{ below: 8000, level: 4, label: '4,000-word milestone', next: 8000, from: 4000 }
];

export function levelDetails(knownWords: number): LevelDetails {
	for (const s of STEPS) {
		if (knownWords < s.below) return { level: s.level, fullLabel: s.label, nextGoal: s.next, progress: (knownWords - s.from) / (s.next - s.from) };
	}
	return { level: 5, fullLabel: '8,000-word milestone', nextGoal: 16000, progress: (knownWords - 8000) / 8000 };
}
