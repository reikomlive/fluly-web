// Lingua Squash (packages/lingua_squash): the rules of the run as pure functions. The 3D scene and the native engine exist only on mobile;
// on Flutter Web the phonetic score is a stub that returns 0, so this port uses the same algorithm as the native engine
// (calculate_match_score in src/lingua_squash_engine.cpp), verified against that C code in tests/unit/squash.test.ts.

/** calculate_match_score: characters equal at the same position (ASCII case-insensitive, compared as UTF-8 bytes) divided by the target's length in bytes. */
export function matchScore(input: string, target: string): number {
	const enc = new TextEncoder();
	const a = enc.encode(input);
	const b = enc.encode(target);
	if (b.length === 0) return 0;
	const low = (c: number) => (c >= 65 && c <= 90 ? c + 32 : c);
	let n = 0;
	for (let i = 0; i < Math.min(a.length, b.length); i++) if (low(a[i]) === low(b[i])) n++;
	return Math.fround(n / b.length); // the native code divides floats
}

/** `_extractTargetFromSpeech`: drop the previous word when it was said again first, then keep the tail that matches the target best. */
export function extractTarget(heard: string, target: string, lastSquashed: string | null): string {
	let words = heard.trim().split(/\s+/);
	const last = lastSquashed?.toLowerCase();
	if (last && words.length > 0 && words[0].toLowerCase() === last) words = words.slice(1);
	if (words.length === 0 || (words.length === 1 && words[0] === '')) return heard;
	let best = words.join(' ');
	let bestScore = 0;
	for (let i = 0; i < words.length; i++) {
		const cand = words.slice(i).join(' ');
		const s = matchScore(cand, target);
		if (s >= bestScore) {
			bestScore = s;
			best = cand;
		}
	}
	return best;
}

export const PASS_SCORE = 0.65;
export const START_LIVES = 3;
export const SQUASH_SECONDS = 4;
export const difficulty = (t: number) => Math.min(1, Math.max(0, (t - 15) / 75));
export const obstacleSpeed = (t: number) => 70 + 65 * difficulty(t);
export const spawnInterval = (t: number) => 4.2 - 1.7 * difficulty(t);

/** SquashWord.speechLocaleId */
export function speechLocale(code: string): string {
	const n = code.trim().toLowerCase().replace(/-/g, '_');
	if (n === '') return 'en_US';
	if (n.includes('_')) return n;
	const m: Record<string, string> = { ar: 'ar_SA', arabic: 'ar_SA', da: 'da_DK', danish: 'da_DK', de: 'de_DE', german: 'de_DE', en: 'en_US', english: 'en_US', es: 'es_ES', spanish: 'es_ES', fr: 'fr_FR', french: 'fr_FR', hi: 'hi_IN', hindi: 'hi_IN', it: 'it_IT', italian: 'it_IT', ja: 'ja_JP', japanese: 'ja_JP', ko: 'ko_KR', korean: 'ko_KR', nl: 'nl_NL', dutch: 'nl_NL', no: 'nb_NO', norwegian: 'nb_NO', pl: 'pl_PL', polish: 'pl_PL', pt: 'pt_BR', portuguese: 'pt_BR', ru: 'ru_RU', russian: 'ru_RU', sv: 'sv_SE', swedish: 'sv_SE', tr: 'tr_TR', turkish: 'tr_TR', vi: 'vi_VN', vietnamese: 'vi_VN', zh: 'zh_CN', chinese: 'zh_CN' };
	return m[n] ?? n;
}

export interface SquashWord {
	id: string;
	text: string;
	translation: string;
	languageCode: string;
}
export interface WordResult {
	word: SquashWord;
	speechAttempts: number;
	correct: number;
	wrong: number;
	squashed: boolean;
	stumbled: boolean;
	lastHeard: string | null;
	bestScore: number;
}
export interface SquashResult {
	score: number;
	xpAwarded: number;
	wordsSeen: number;
	wordsSquashed: number;
	correctPronunciations: number;
	speechAttempts: number;
	stumbles: number;
	durationSeconds: number;
	words: WordResult[];
}
export interface Obstacle {
	id: number;
	word: SquashWord;
	x: number;
	y: number;
	speed: number;
}
export const OBSTACLE_SIZE = 80;
export const PLAYER_RADIUS = 30;

/** The words of a run: the learner's vocabulary of the current language that has a translation. */
export function squashWords(vocab: ReadonlyArray<{ id: string; word: string; translation: string; language: string }>, language: string): SquashWord[] {
	return vocab.filter((v) => v.translation.trim() !== '' && v.translation !== '...' && v.language.toLowerCase() === language.toLowerCase()).map((v) => ({ id: v.id, text: v.word, translation: v.translation, languageCode: v.language }));
}

export class SquashEngine {
	score = 0;
	lives = START_LIVES;
	time = 0;
	over = false;
	obstacles: Obstacle[] = [];
	playerY: number;
	squashLeft = 0;
	target: SquashWord | null = null;
	lastSquashed: SquashWord | null = null;
	private spawnIn = 2.5;
	private index = 0;
	private nextId = 1;
	private overIn: number | null = null;
	private results = new Map<string, WordResult>();
	events: Array<{ kind: 'ready' | 'squash' | 'stumble' | 'wrong' | 'over'; word?: SquashWord }> = [];

	constructor(readonly words: SquashWord[], public width: number, public height: number, private rng: () => number = Math.random) {
		this.playerY = height / 2;
	}
	get squashing(): boolean {
		return this.squashLeft > 0;
	}
	private rec(w: SquashWord): WordResult {
		let r = this.results.get(w.id);
		if (!r) this.results.set(w.id, (r = { word: w, speechAttempts: 0, correct: 0, wrong: 0, squashed: false, stumbled: false, lastHeard: null, bestScore: 0 }));
		return r;
	}
	movePlayer(dy: number): void {
		this.playerY = Math.min(this.height - 100, Math.max(100, this.playerY + dy));
	}

	/** Heard text (partial or final): returns true when it activated squash mode. */
	hear(text: string, isFinal: boolean): boolean {
		const t = this.target;
		if (this.over || !t) return false;
		const sanitized = extractTarget(text, t.text, this.lastSquashed?.text ?? null);
		const score = matchScore(sanitized, t.text);
		const r = this.rec(t);
		if (score > PASS_SCORE) {
			if (this.squashing) return false;
			this.squashLeft = SQUASH_SECONDS;
			r.speechAttempts++;
			r.correct++;
			r.lastHeard = sanitized;
			r.bestScore = Math.max(r.bestScore, score);
			this.score += 5;
			this.events.push({ kind: 'ready', word: t });
			return true;
		}
		if (isFinal) {
			r.speechAttempts++;
			r.wrong++;
			r.lastHeard = sanitized;
			r.bestScore = Math.max(r.bestScore, score);
			this.events.push({ kind: 'wrong', word: t });
		}
		return false;
	}

	update(dt: number): void {
		if (this.over) return;
		if (this.lives > 0) this.time += dt;
		if (this.overIn !== null) {
			this.overIn -= dt;
			if (this.overIn <= 0) this.finish();
		}
		this.squashLeft = Math.max(0, this.squashLeft - dt);
		this.spawnIn -= dt;
		if (this.spawnIn <= 0 && this.lives > 0 && this.words.length > 0) {
			this.spawn();
			this.spawnIn = spawnInterval(this.time) + this.rng() * 0.35;
		}
		for (const o of [...this.obstacles]) {
			o.x -= o.speed * dt;
			if (o.x < -OBSTACLE_SIZE) this.obstacles.splice(this.obstacles.indexOf(o), 1);
			else if (this.hits(o)) this.collide(o);
		}
	}
	private spawn(): void {
		const word = this.words[this.index];
		this.index = (this.index + 1) % this.words.length;
		this.rec(word);
		this.target = word;
		const minY = 160;
		const maxY = Math.max(minY, this.height - 100);
		this.obstacles.push({ id: this.nextId++, word, x: this.width + 80, y: minY + this.rng() * (maxY - minY), speed: obstacleSpeed(this.time) });
	}
	private hits(o: Obstacle): boolean {
		const px = 120;
		const half = OBSTACLE_SIZE / 2;
		const cx = Math.max(o.x - half, Math.min(px, o.x + half));
		const cy = Math.max(o.y - half, Math.min(this.playerY, o.y + half));
		return (px - cx) ** 2 + (this.playerY - cy) ** 2 <= PLAYER_RADIUS ** 2;
	}
	private collide(o: Obstacle): void {
		this.obstacles.splice(this.obstacles.indexOf(o), 1);
		const r = this.rec(o.word);
		if (this.squashing) {
			r.squashed = true;
			this.score += 10;
			this.lastSquashed = o.word;
			this.events.push({ kind: 'squash', word: o.word });
		} else {
			r.stumbled = true;
			this.lives = Math.max(0, this.lives - 1);
			this.events.push({ kind: 'stumble', word: o.word });
			if (this.lives <= 0 && this.overIn === null) this.overIn = 0.9;
		}
	}
	/** finishRun */
	finish(): void {
		if (this.over) return;
		this.over = true;
		this.overIn = null;
		this.events.push({ kind: 'over' });
	}
	result(): SquashResult {
		const words = [...this.results.values()];
		return { score: this.score, xpAwarded: Math.max(10, Math.round(this.score * 0.8)), wordsSeen: words.length, wordsSquashed: words.filter((w) => w.squashed).length, correctPronunciations: words.reduce((t, w) => t + w.correct, 0), speechAttempts: words.reduce((t, w) => t + w.speechAttempts, 0), stumbles: words.filter((w) => w.stumbled).length, durationSeconds: Math.round(this.time), words };
	}
}
