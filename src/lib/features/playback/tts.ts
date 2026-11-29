// Text-only lessons: browser speechSynthesis, one sentence at a time (reader_screen_web.dart:1638-1645).
export class Tts {
	private speaking = false;

	static supported(): boolean {
		return typeof speechSynthesis !== 'undefined' && typeof SpeechSynthesisUtterance !== 'undefined';
	}

	get isSpeaking(): boolean {
		return this.speaking;
	}

	/** Speaks `text`; the promise resolves true when the sentence finished, false if interrupted. */
	speak(text: string, lang: string, rate = 1): Promise<boolean> {
		return new Promise((resolve) => {
			if (!Tts.supported()) return resolve(false);
			speechSynthesis.cancel();
			const u = new SpeechSynthesisUtterance(text);
			u.lang = lang;
			u.rate = rate;
			this.speaking = true;
			u.onend = () => {
				this.speaking = false;
				resolve(true);
			};
			u.onerror = () => {
				this.speaking = false;
				resolve(false);
			};
			speechSynthesis.speak(u);
		});
	}

	stop(): void {
		this.speaking = false;
		if (Tts.supported()) speechSynthesis.cancel();
	}
}
