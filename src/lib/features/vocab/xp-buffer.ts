// XP is flushed at most every 5 minutes (AuthBloc._onAuthUpdateXP), and when the page goes away.
import type { Backend } from '../../firebase/backend';

export class XpBuffer {
	private pending = 0;
	private timer: ReturnType<typeof setTimeout> | null = null;
	constructor(private backend: () => Promise<Backend>, private uid: string, private ms = 5 * 60 * 1000) {}

	add(n: number): void {
		if (n <= 0) return;
		this.pending += n;
		if (this.timer) clearTimeout(this.timer);
		this.timer = setTimeout(() => void this.flush(), this.ms);
	}

	async flush(): Promise<void> {
		if (this.timer) clearTimeout(this.timer);
		this.timer = null;
		if (this.pending <= 0) return;
		const n = this.pending;
		this.pending = 0;
		try {
			await (await this.backend()).addXp(this.uid, n);
		} catch {
			this.pending += n; // retried with the next flush
		}
	}
}
