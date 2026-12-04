// The browser's speech recognition (Chrome, Edge, Safari). It listens continuously, restarts itself, and reports partial and final text.
interface Rec {
	lang: string;
	continuous: boolean;
	interimResults: boolean;
	onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
	onend: (() => void) | null;
	onerror: ((e: { error: string }) => void) | null;
	start(): void;
	stop(): void;
}
type Ctor = new () => Rec;

/** Whether the browser has a recognizer at all (a test build included: a spec stubs `SpeechRecognition`). */
export const recognitionAvailable = (): boolean => typeof window !== 'undefined' && !!((window as unknown as { SpeechRecognition?: Ctor }).SpeechRecognition ?? (window as unknown as { webkitSpeechRecognition?: Ctor }).webkitSpeechRecognition);

export const speechSupported = (): boolean => import.meta.env.MODE !== 'e2e' && recognitionAvailable();

export class Listener {
	private rec: Rec | null = null;
	private keep = false;
	constructor(private locale: string, private onText: (text: string, isFinal: boolean) => void, private onProblem: (kind: 'denied' | 'other') => void) {}
	start(): void {
		const C = (window as unknown as { SpeechRecognition?: Ctor; webkitSpeechRecognition?: Ctor });
		const Ctor = C.SpeechRecognition ?? C.webkitSpeechRecognition;
		if (!Ctor) return;
		this.keep = true;
		const rec = new Ctor();
		rec.lang = this.locale.replace('_', '-');
		rec.continuous = true;
		rec.interimResults = true;
		rec.onresult = (e) => {
			for (let i = e.resultIndex; i < e.results.length; i++) {
				const r = e.results[i];
				const t = r[0].transcript.trim();
				if (t) this.onText(t, r.isFinal);
			}
		};
		rec.onerror = (e) => {
			if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
				this.keep = false;
				this.onProblem('denied');
			}
		};
		rec.onend = () => {
			if (this.keep) setTimeout(() => this.keep && this.start(), 300);
		};
		this.rec = rec;
		try {
			rec.start();
		} catch {
			this.onProblem('other');
		}
	}
	setLocale(locale: string): void {
		if (locale === this.locale) return;
		this.locale = locale;
		if (this.keep) {
			this.rec?.stop();
		}
	}
	stop(): void {
		this.keep = false;
		try {
			this.rec?.stop();
		} catch {
			// already stopped
		}
	}
}
