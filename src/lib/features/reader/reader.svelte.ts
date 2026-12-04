// ReaderController: one per lesson view (created in LessonReader, torn down on unmount).
// Ports the guest gates, word tap, dictionary limit, save and vocabulary listener of
// reader_screen_web.dart. All Firebase access goes through the Backend interface.
import { untrack } from 'svelte';
import { type Backend, type VocabularyDocRaw, getBackend } from '../../firebase/backend';
import { generateCleanId, getLangCode } from '../../domain/language';
import type { LessonView } from '../../domain/lesson-view';
import {
	checkGuestLessonAccess,
	consumeGuestTap,
	recordListening,
	recordLessonOpened,
	recordWordSaved,
	recordWordTapped,
	resumeKey,
	loadResume,
	saveResume
} from '../../domain/guest';
import { localDateKey } from '../../domain/usage';
import {
	buildVocabularyWrite,
	hasUsableTranslation,
	normalizeTranslation,
	parseVocabularyItem,
	vocabularyMatchesLanguage,
	type VocabularyItem
} from '../../domain/vocabulary';
import { calculateSmartXP, currentLevel } from '../../domain/xp';
import { autoMarkTargets, parseAutoMarkMode, type AutoMarkMode } from '../../domain/auto-mark';
import { track } from '../../analytics/lite';
import { readDate } from '../../domain/streak-sync';
import { activityDateId, allWordsExplored, completionXp, nextLessonCounters, sessionXpTotal, unknownWords, vocabProgress } from '../../domain/lesson-completion';
import { recordLessonCompleted, recordXp } from '../../domain/guest';
import { session } from '../../state/session.svelte';
import { i18n } from '../../state/i18n.svelte';
import { preferences } from '../../state/preferences.svelte';
import { browserPrefs } from '../../storage/prefs';
import { PlaybackController, type PlaybackHooks } from '../playback/playback.svelte';
import { cardSources, combinedTranslations, rootTranslation, translate } from '../vocab/translate';
import { lemmaFor } from '../vocab/lemmatizer';
import { XpBuffer } from '../vocab/xp-buffer';
import { SessionTracker, recordVideoOpened, recordVideoSession } from '../recommendation/signals';
import type { WordHit } from './word-hit';

export interface CardState {
	text: string;
	cleanId: string;
	isPhrase: boolean;
	sentenceIndex: number;
	rect: { top: number; bottom: number; left: number; right: number };
	translation: string | null;
	/** What a save stores: the Google translation (Flutter saves `_cardTranslationFuture`, not the merged list shown on the card). */
	saved: string | null;
	loading: boolean;
	/** The lemma when it differs from the tapped word (shown as "Root:"), and the meaning of that root. */
	baseForm: string | null;
	root: string | null;
}

export interface Toast {
	text: string;
	kind: 'info' | 'error';
}

export type Notice = 'guest-lessons' | 'guest-lookups' | 'free-lookups' | null;

const XP_FLUSH_MS = 5 * 60 * 1000;

export class ReaderController {
	card = $state<CardState | null>(null);
	notice = $state<Notice>(null);
	/** cleanId -> item, replaced (not mutated) on every change so highlights refresh. */
	vocabulary = $state.raw<ReadonlyMap<string, VocabularyItem>>(new Map());
	signInOpen = $state(false);
	savedMessage = $state('');
	view = $state.raw<LessonView>() as LessonView;
	/** The Flutter snackbar: the one-time "Word status updated" hint and the failed-save message. */
	toast = $state<Toast | null>(null);
	/** True while a save waits for its translation or the write (the rank buttons ignore a second tap). */
	saving = $state(false);
	playback: PlaybackController;
	/** Auto-mark while reading (`_autoMarkMode`): Off until the saved choice has been read. */
	autoMarkMode = $state<AutoMarkMode>('off');
	private autoMarkLoaded: Promise<void> | null = null;

	private backend: Backend | null = null;
	private stopVocab: (() => void) | null = null;
	private vocabUid: string | null = null;
	private cardToken = 0;
	/** The Google translation of the open card, awaited by a save that comes before the card finished loading (_cardTranslationFuture). */
	private googleFuture: Promise<string> | null = null;
	/** What was playing when the card opened (_wasPlayingBeforeCard): only media resumes on close, as in Flutter. */
	private pausedFor: 'media' | 'tts' | null = null;
	private hintSeen: boolean | null = null;
	private pendingSaves = new Map<string, Promise<boolean>>();
	private toastTimer: ReturnType<typeof setTimeout> | null = null;
	private speaker: { stop(): void } | null = null;
	/** Pending XP, flushed every 5 minutes, when the page is hidden, and on pagehide (keepalive request). */
	private readonly xp = new XpBuffer(() => (this.backend ? Promise.resolve(this.backend) : getBackend().then((b) => (this.backend = b))), () => this.uid, XP_FLUSH_MS);
	private sessionXp = 0;
	private tappedManualWords = new Set<string>();
	private destroyed = false;
	private listeningRecorded = false;
	/** RecommendationSessionTracker: coarse engagement for the interest profile (video lessons, signed in). */
	private readonly tracker = new SessionTracker();
	private readonly onVisibility = () => (document.visibilityState === 'visible' ? this.tracker.resume() : this.tracker.pause());

	// ---- completion (reader_screen_web.dart: _markLessonAsComplete and the state it reads) ----
	/** True once the lesson has been marked complete (Flutter: _hasMarkedLessonComplete). */
	completed = $state(false);
	/** Words saved with XP this session (_sessionWordsLearned) and manual taps (_tappedManualWords). */
	learnedCount = $state(0);
	tappedCount = $state(0);
	/** Unknown words of the lesson at the last snapshot, and how many of them were tapped since (_lessonUnknownWords/_tappedUnknownWords). */
	unknownCount = $state(0);
	tappedUnknownCount = $state(0);
	explored = $state(false);
	streakNow = $state<number | null>(null);
	/** Completion XP shown on the panel (_sessionXpTotal). */
	xpTotal = $state(20);
	/** Set by the reader when a video started (LessonAnalyticsAttempt.playback). */
	videoStarted = false;
	private sessionWordsLearned = new Set<string>();
	private lessonUnknown = new Set<string>();
	private tappedUnknown = new Set<string>();
	private bonusXp = 0;
	private readonly sessionStartedAt = new Date();
	private readonly sessionZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'local';

	constructor(
		view: LessonView,
		hooks: { mediaContainer: () => HTMLElement | null; isWide: () => boolean; onActive: (i: number) => void },
		/** Audio that kept playing in the now-playing bar while the person was elsewhere. */
		existing: PlaybackController | null = null
	) {
		this.view = view;
		const playbackHooks: PlaybackHooks = {
			mediaContainer: hooks.mediaContainer,
			isWide: hooks.isWide,
			getResumeMs: () => this.resumeMs(),
			onActiveSentence: hooks.onActive,
			onNextSentence: (i) => void this.autoMarkSentence(i),
			onYouTubeEnded: () => void this.markComplete(),
			onListeningSecond: (total) => {
				// +2 XP per full minute of listening (reader_screen_web.dart:_startListeningTracker).
				if (total % 60 === 0) {
					this.addXp(2);
					this.bonusXp += 2;
					this.refreshPanel();
				}
			}
		};
		if (existing) {
			existing.setHooks(playbackHooks);
			this.playback = existing;
		} else {
			this.playback = new PlaybackController(view, playbackHooks);
		}
		this.snapshotUnknown();
		document.addEventListener('visibilitychange', this.onVisibility);
		void this.signalOpened();
	}

	/** reader initState: opening a video is a light interest signal (signed-in people only). */
	private async signalOpened(): Promise<void> {
		if (this.view.type.toLowerCase() !== 'video') return;
		if (session.status === 'unknown') await session.whenResolved();
		const uid = session.status === 'signed-in' ? session.user?.uid : null;
		if (!uid || this.destroyed) return;
		this.backend ??= await getBackend();
		await recordVideoOpened(this.backend, uid, this.trackedLesson());
	}

	private trackedLesson() {
		const v = this.view;
		return { id: v.id, type: v.type, language: v.language, title: v.title, genre: v.genre, tags: v.tags ?? [], seriesTitle: v.seriesTitle };
	}

	/** reader dispose: one session write. */
	private finishSignals(): void {
		const uid = session.status === 'signed-in' ? session.user?.uid : null;
		if (!uid || this.view.type.toLowerCase() !== 'video') return;
		const s = this.tracker.finish(this.playback.listenedSeconds, this.sessionWordsLearned.size, this.completed);
		if (!s) return;
		void getBackend().then((b) => recordVideoSession(b, uid, this.trackedLesson(), s));
	}

	/** `_snapshotUnknownWords`: runs when the content is ready and on every vocabulary listener update; clears the tapped set. */
	private snapshotUnknown(): void {
		this.lessonUnknown = unknownWords(this.view.chunks, this.view.language, (id) => this.vocabulary.get(id)?.status ?? 0);
		this.tappedUnknown.clear();
		this.refreshPanel();
	}

	private refreshPanel(): void {
		this.unknownCount = this.lessonUnknown.size;
		this.tappedUnknownCount = this.tappedUnknown.size;
		this.explored = allWordsExplored(this.lessonUnknown, this.tappedUnknown);
		this.learnedCount = this.sessionWordsLearned.size;
		this.tappedCount = this.tappedManualWords.size;
		this.xpTotal = sessionXpTotal({ tappedManual: this.tappedManualWords.size, learned: this.sessionWordsLearned.size, vocabProgress: vocabProgress(this.lessonUnknown, this.tappedUnknown), bonusXp: this.bonusXp });
	}

	get lang(): string {
		return this.view.lang;
	}
	get uid(): string | null {
		return session.user?.uid ?? null;
	}
	get nativeLanguage(): string {
		return session.profile?.nativeLanguage ?? preferences.nativeLanguage;
	}

	private get prefsKey(): string {
		return resumeKey(this.uid ?? 'guest', getLangCode(this.view.language));
	}

	private resumeMs(): number | null {
		const r = loadResume(browserPrefs(), this.prefsKey);
		return r && r.lessonId === this.view.id && r.positionMs > 0 ? r.positionMs : null;
	}

	/** Called once the session is resolved. */
	async onSessionResolved(): Promise<void> {
		if (session.status === 'guest') {
			const access = checkGuestLessonAccess(browserPrefs(), this.view.id);
			if (access === 'blocked') this.notice = 'guest-lessons';
			recordLessonOpened(browserPrefs(), {
				lessonId: this.view.id,
				languageCode: this.lang,
				lessonType: this.view.type.trim().toLowerCase()
			});
		}
	}

	/** Start/stop the vocabulary listener to follow the session. Idempotent per uid. */
	async syncVocabularyListener(): Promise<void> {
		const uid = session.status === 'signed-in' ? session.user?.uid ?? null : null;
		if (uid === this.vocabUid) return;
		this.stopVocabulary();
		if (!uid || this.destroyed) return;
		this.backend ??= await getBackend();
		if (this.destroyed || session.user?.uid !== uid) return;
		this.vocabUid = uid;
		this.stopVocab = this.backend.watchVocabulary(
			uid,
			(docs) => this.applyVocabulary(uid, docs),
			() => undefined
		);
	}

	/** The lesson text changed in place (sentences built from a subtitle file): the text-derived state follows. */
	setView(view: LessonView): void {
		if (view === this.view) return;
		this.view = view;
		this.playback.setView(view);
		this.snapshotUnknown();
	}

	private applyVocabulary(uid: string, docs: VocabularyDocRaw[]): void {
		if (this.vocabUid !== uid) return;
		const next = new Map<string, VocabularyItem>();
		for (const d of docs) {
			if (!vocabularyMatchesLanguage(d.data.language, this.lang)) continue;
			next.set(d.id, parseVocabularyItem(d.data, d.id, { userIdFromPath: uid }));
		}
		this.vocabulary = next;
		this.snapshotUnknown();
	}

	private stopVocabulary(): void {
		this.stopVocab?.();
		this.stopVocab = null;
		this.vocabUid = null;
		this.vocabulary = new Map();
	}

	// ---- taps ----

	async handleWordTap(hit: WordHit): Promise<void> {
		if (hit.cleanId.trim() === '') return;
		if (this.view.type.toLowerCase() === 'video') this.tracker.recordVocabularyLookup(hit.cleanId, (this.vocabulary.get(hit.cleanId)?.status ?? 0) > 0);
		await this.openFor(hit.word, hit.cleanId, hit.rect, hit.sentenceIndex, false);
	}

	async handlePhrase(text: string, rect: DOMRect, sentenceIndex: number): Promise<void> {
		const phrase = text.replace(/\s+/g, ' ').trim();
		if (phrase === '') return;
		await this.openFor(phrase, generateCleanId(phrase), rect, sentenceIndex, true);
	}

	private async openFor(text: string, cleanId: string, rect: DOMRect, sentenceIndex: number, isPhrase: boolean): Promise<void> {
		// Tapping needs the session; this loads Firebase Auth right away if idle has not yet.
		// Hint present but the session is still restoring: wait. No hint (provisional guest): proceed as a guest and
		// resolve the real session in the background.
		if (session.status === 'unknown') await session.whenResolved();
		else if (session.provisional) void session.start();
		const prefs = browserPrefs();
		if (session.status !== 'signed-in') {
			if (!isPhrase) {
				recordWordTapped(prefs, {
					cleanId, word: text, languageCode: this.lang, lessonId: this.view.id, sentenceIndex
				});
			}
			if (!consumeGuestTap(prefs)) {
				this.notice = 'guest-lookups';
				return;
			}
		} else if (!session.profile?.isPremium) {
			this.backend ??= await getBackend();
			const ok = await this.backend.consumeDictionaryLookup(session.user!.uid, localDateKey());
			if (!ok) {
				this.notice = 'free-lookups';
				return;
			}
		}
		this.activateCard(text, cleanId, rect, sentenceIndex, isPhrase);
	}

	private activateCard(text: string, cleanId: string, rect: DOMRect, sentenceIndex: number, isPhrase: boolean): void {
		const token = ++this.cardToken;
		// Media and TTS stop while the card is open. A second tap with the card already open keeps what the first one noted.
		if (this.card === null) this.pausedFor = this.playback.pauseForCard();
		else this.playback.pauseForCard();
		this.stopSpeaker();
		this.card = {
			text, cleanId, isPhrase, sentenceIndex,
			rect: { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right },
			translation: null, saved: null, loading: true, baseForm: null, root: null
		};
		this.savedMessage = '';
		void this.loadCard(token, text, isPhrase);
	}

	/**
	 * FloatingTranslationCard._loadAllTranslations. Phase 1: Google, shown as soon as it arrives. Phase 2 (in parallel): the merged list
	 * (MyMemory, LibreTranslate, Google, dictionary_api_free; phrases: Google, LibreTranslate, MyMemory) that replaces it, and the meaning of the lemma.
	 */
	private async loadCard(token: number, text: string, isPhrase: boolean): Promise<void> {
		const live = () => token === this.cardToken && this.card !== null;
		const from = getLangCode(this.lang);
		const to = getLangCode(this.nativeLanguage);
		const sameLanguage = from === to;
		const lemma = isPhrase ? Promise.resolve(text) : lemmaFor(this.lang, text);
		let google = '';
		if (!sameLanguage) {
			const future = translate(text, this.lang, this.nativeLanguage).then((v) => v ?? '', () => '');
			this.googleFuture = future;
			google = await future;
		}
		if (!live()) return;
		if (google !== '') this.card = { ...this.card!, translation: google, saved: google, loading: false };
		if (sameLanguage) {
			this.card = { ...this.card!, loading: false };
			return;
		}
		const sources = cardSources(from, to);
		const [combined, base] = await Promise.all([combinedTranslations(text, google, text.trim().includes(' '), sources), lemma]);
		if (!live()) return;
		const baseForm = base !== text ? base : null;
		this.card = {
			...this.card!,
			baseForm,
			translation: combined !== 'Translation not found.' ? combined : this.card!.translation,
			// no Google answer: the first line of the merged list stands in for it, so the save buttons keep working
			saved: this.card!.saved ?? (combined !== 'Translation not found.' ? (combined.split('\n')[0]?.replace(/^- /, '') ?? null) : null),
			loading: false
		};
		if (baseForm) {
			const root = await rootTranslation(baseForm, text, sources);
			if (live()) this.card = { ...this.card!, root };
		}
	}

	closeCard(): void {
		const wasPhrase = this.card?.isPhrase === true;
		this.cardToken++;
		this.card = null;
		this.googleFuture = null;
		this.stopSpeaker();
		// A phrase card owns the text selection (_activeSelectionClearer).
		if (wasPhrase) getSelection()?.removeAllRanges();
		// Resume only what the card paused, and only media (reader_screen_web.dart:1666-1670).
		const resume = this.pausedFor === 'media';
		this.pausedFor = null;
		if (resume) this.playback.resumeMedia();
	}

	/** The card's speaker button: the word or phrase, in the lesson language, with the browser voice. */
	async speakCard(): Promise<void> {
		const card = this.card;
		if (!card) return;
		const { Tts } = await import('../playback/tts');
		if (!Tts.supported()) return;
		this.stopSpeaker();
		const tts = new Tts();
		this.speaker = tts;
		await tts.speak(card.text, this.view.lang, 1);
	}

	private stopSpeaker(): void {
		this.speaker?.stop();
		this.speaker = null;
	}

	showToast(text: string, kind: Toast['kind'] = 'info'): void {
		if (this.toastTimer) clearTimeout(this.toastTimer);
		this.toast = { text, kind };
		this.toastTimer = setTimeout(() => (this.toast = null), kind === 'error' ? 5000 : 2500);
	}

	/**
	 * A rank button: saves, and after a successful save the card closes (`onUpdateStatus`, reader_screen_web.dart:1920-1925).
	 * A failed save keeps the card open so the person can try again.
	 */
	async chooseStatus(status: number): Promise<boolean> {
		const card = this.card;
		if (!card) return false;
		const ok = await this.saveWord(status);
		if (ok && this.card?.cleanId === card.cleanId) this.closeCard();
		return ok;
	}

	/** Flutter reads the flag at start (users/{uid}/preferences/reader, or reader_status_hint_seen for guests); here it is read once, on the first save. */
	private async showStatusHintOnce(): Promise<void> {
		const uid = session.status === 'signed-in' ? (session.user?.uid ?? null) : null;
		if (this.hintSeen === null) {
			if (uid) {
				this.backend ??= await getBackend();
				this.hintSeen = await this.backend.getReaderStatusHintSeen(uid);
			} else this.hintSeen = browserPrefs().getBool('reader_status_hint_seen') === true;
		}
		if (this.hintSeen || this.destroyed) return;
		this.hintSeen = true;
		this.showToast(i18n.t('Word status updated'));
		if (uid) void this.backend?.setReaderStatusHintSeen(uid).catch(() => undefined);
		else browserPrefs().setBool('reader_status_hint_seen', true);
	}

	/**
	 * `_saveSelectedWordStatus`: the offered translation, else the card's Google future, else a fresh Google lookup. Null = nothing usable,
	 * so nothing is saved (a status without a translation is never written).
	 */
	private async resolveTranslation(card: CardState): Promise<string | null> {
		let translation = normalizeTranslation(card.saved);
		if (hasUsableTranslation(translation)) return translation;
		if (this.googleFuture) {
			translation = normalizeTranslation(await this.googleFuture);
			if (hasUsableTranslation(translation)) return translation;
		}
		translation = normalizeTranslation((await translate(card.text, this.lang, this.nativeLanguage).catch(() => null)) ?? '');
		return hasUsableTranslation(translation) ? translation : null;
	}

	// ---- save ----

	existingStatus(cleanId: string): number {
		return this.vocabulary.get(cleanId)?.status ?? 0;
	}

	async saveWord(status: number): Promise<boolean> {
		const card = this.card;
		if (!card) return false;
		const pending = this.pendingSaves.get(card.cleanId);
		if (pending) return pending;
		const operation = this.saveWordNow(card, status);
		this.pendingSaves.set(card.cleanId, operation);
		this.saving = true;
		try {
			return await operation;
		} finally {
			this.pendingSaves.delete(card.cleanId);
			this.saving = this.pendingSaves.size > 0;
		}
	}

	private async saveWordNow(card: CardState, status: number): Promise<boolean> {
		const translation = await this.resolveTranslation(card);
		if (translation === null) {
			this.showToast(i18n.t('The translation could not be verified. Please try again.'), 'error');
			return false;
		}
		const starts = this.view.starts;
		const idx = this.playback.activeIndex >= 0 ? this.playback.activeIndex : card.sentenceIndex;
		const prefs = browserPrefs();
		// LocalLemmatizer().getLemma(orig), for words and phrases alike (an unknown text, or a language without a dictionary, stays as it is)
		const baseForm = await lemmaFor(this.lang, card.text);

		if (session.status !== 'signed-in') {
			recordWordSaved(prefs, {
				cleanId: card.cleanId,
				word: card.text,
				baseForm,
				translation,
				status,
				languageCode: this.lang,
				lessonId: this.view.id,
				timestamp: starts && this.playback.activeIndex >= 0 ? starts[this.playback.activeIndex] : null
			});
			this.savedMessage = 'Saved';
			void this.showStatusHintOnce();
			return true;
		}

		const user = session.user!;
		const existing = this.vocabulary.get(card.cleanId);
		const oldStatus = existing?.status ?? 0;
		const isMedia = this.view.mediaKind !== 'none';
		let timestamp: number | null = null;
		let sentenceContext: string | null = null;
		if (isMedia && starts && this.playback.activeIndex >= 0 && this.playback.activeIndex < starts.length) {
			timestamp = starts[this.playback.activeIndex];
			sentenceContext = this.view.chunks[this.playback.activeIndex] ?? null;
		}
		const xpGained = calculateSmartXP({
			word: card.text,
			langCode: this.view.language,
			oldStatus,
			newStatus: status,
			userLevel: currentLevel(session.profile ?? {})
		});
		this.tappedManualWords.add(card.cleanId);
		if (xpGained > 0) {
			this.addXp(xpGained);
			this.sessionWordsLearned.add(card.cleanId); // the 10 XP "saved" summary
		}
		let learnedAt = existing?.learnedAt ?? null;
		if (learnedAt === null && oldStatus === 0 && status > 0) learnedAt = new Date();

		const write = buildVocabularyWrite({
			word: card.text,
			baseForm,
			language: this.view.language,
			translation,
			status,
			xpGained,
			isAutoMark: false,
			learnedAt,
			sourceVideoUrl: isMedia ? this.view.mediaUrl : null,
			timestamp,
			sentenceContext
		});
		// Optimistic recolour; the live listener then confirms it.
		const optimistic = new Map(this.vocabulary);
		optimistic.set(
			card.cleanId,
			parseVocabularyItem(
				{
					word: card.text, baseForm, language: this.view.language, translation, status,
					timesEncountered: (existing?.timesEncountered ?? 0) + 1, lastReviewed: new Date().toISOString(),
					createdAt: existing?.createdAt.toISOString(), learnedAt: learnedAt?.toISOString()
				},
				card.cleanId,
				{ userIdFromPath: user.uid }
			)
		);
		this.vocabulary = optimistic;
		// Progress tracking, then the completion check, before the Firestore write (_updateWordStatus steps 5 and 6).
		if (status > 0) this.tappedUnknown.add(card.cleanId);
		this.refreshPanel();
		if (allWordsExplored(this.lessonUnknown, this.tappedUnknown) && !this.completed) void this.markComplete();
		this.backend ??= await getBackend();
		try {
			await this.backend.saveWord(user.uid, card.cleanId, write);
		} catch {
			// Flutter logs and moves on; the listener restores the true state.
		}
		void idx;
		this.savedMessage = 'Saved';
		void this.showStatusHintOnce();
		return true;
	}

	// ---- auto-mark while reading (_loadUserPreferences, _persistAutoMarkMode, _handleSwipeMarking) ----

	/** The saved mode: `users/{uid}/preferences/reader.autoMarkMode` for a signed-in person, `reader_auto_mark_mode` for a guest. Read once. */
	loadAutoMark(): Promise<void> {
		this.autoMarkLoaded ??= (async () => {
			if (session.status === 'unknown') await session.whenResolved();
			const uid = session.status === 'signed-in' ? (session.user?.uid ?? null) : null;
			let saved: unknown;
			if (uid) {
				this.backend ??= await getBackend();
				saved = await this.backend.getReaderAutoMark(uid);
			} else saved = browserPrefs().getString('reader_auto_mark_mode');
			if (!this.destroyed) this.autoMarkMode = parseAutoMarkMode(saved);
		})();
		return this.autoMarkLoaded;
	}

	async setAutoMarkMode(mode: AutoMarkMode): Promise<void> {
		this.autoMarkMode = mode;
		this.autoMarkLoaded ??= Promise.resolve();
		const uid = session.status === 'signed-in' ? (session.user?.uid ?? null) : null;
		if (uid) {
			this.backend ??= await getBackend();
			await this.backend.setReaderAutoMark(uid, mode).catch(() => undefined);
		} else browserPrefs().setString('reader_auto_mark_mode', mode);
	}

	/**
	 * `_handleSwipeMarking(index)`: the words of the sentence just left that the mode allows become Known (status 5) with `xpGained` incremented by 0,
	 * and count as explored (`_tappedUnknownWords`) without being taps. Guests have no stored translations, so nothing is written for them (as in Flutter).
	 */
	async autoMarkSentence(index: number): Promise<void> {
		if (index < 0 || index >= this.view.chunks.length) return;
		await this.loadAutoMark();
		if (this.autoMarkMode === 'off' || this.destroyed || session.status !== 'signed-in' || !session.user) return;
		const user = session.user;
		const view = this.view;
		const targets = autoMarkTargets(view.chunks[index], view.language, this.autoMarkMode, (id) => {
			const item = this.vocabulary.get(id);
			return item ? { status: item.status, translation: item.translation } : undefined;
		});
		if (targets.length === 0) return;
		const isMedia = view.mediaKind !== 'none';
		const starts = view.starts;
		const active = this.playback.activeIndex;
		const timed = isMedia && starts !== null && active >= 0 && active < starts.length;
		const next = new Map(this.vocabulary);
		const writes: Array<{ cleanId: string; write: ReturnType<typeof buildVocabularyWrite> }> = [];
		for (const target of targets) {
			const existing = next.get(target.cleanId);
			const oldStatus = existing?.status ?? 0;
			const baseForm = await lemmaFor(this.lang, target.word);
			let learnedAt = existing?.learnedAt ?? null;
			if (learnedAt === null && oldStatus === 0) learnedAt = new Date();
			const translation = normalizeTranslation(target.translation);
			writes.push({
				cleanId: target.cleanId,
				write: buildVocabularyWrite({
					word: target.word,
					baseForm,
					language: view.language,
					translation,
					status: 5,
					xpGained: 0,
					isAutoMark: true,
					learnedAt,
					sourceVideoUrl: isMedia ? view.mediaUrl : null,
					timestamp: timed ? starts![active] : null,
					sentenceContext: timed ? (view.chunks[active] ?? null) : null
				})
			});
			next.set(
				target.cleanId,
				parseVocabularyItem(
					{
						word: target.word, baseForm, language: view.language, translation, status: 5,
						timesEncountered: (existing?.timesEncountered ?? 0) + 1, lastReviewed: new Date().toISOString(),
						createdAt: existing?.createdAt.toISOString(), learnedAt: learnedAt?.toISOString()
					},
					target.cleanId,
					{ userIdFromPath: user.uid }
				)
			);
			this.tappedUnknown.add(target.cleanId);
		}
		this.vocabulary = next;
		this.refreshPanel();
		if (allWordsExplored(this.lessonUnknown, this.tappedUnknown) && !this.completed) void this.markComplete();
		this.backend ??= await getBackend();
		const backend = this.backend;
		await Promise.allSettled(writes.map((w) => backend.saveWord(user.uid, w.cleanId, w.write)));
	}

	// ---- completion ----

	/**
	 * `_markLessonAsComplete`. Triggers (same as Flutter Web): every unknown word of the lesson saved, the YouTube player ending, and the
	 * "Finish" button. Audio and video files do not complete a lesson on web (Flutter skips its position check there).
	 */
	async markComplete(): Promise<void> {
		if (this.completed) return;
		this.completed = true;
		// LessonAnalyticsAttempt.complete()
		track('lessonCompleted');
		if (this.view.type.toLowerCase() === 'video') {
			if (!this.videoStarted) track('videoStarted');
			track('videoCompleted');
		}
		this.playback.pause();
		const xp = completionXp(this.sessionWordsLearned.size);
		const prefs = browserPrefs();
		if (session.status === 'signed-in' && session.user) {
			const uid = session.user.uid;
			this.addXp(xp); // AuthUpdateXP
			const doc = session.profile?.doc ?? {};
			const now = new Date();
			const counters = nextLessonCounters(
				{
					lessonsCompleted: typeof doc.lessonsCompleted === 'number' ? Math.trunc(doc.lessonsCompleted) : 0,
					todayLessonsCompleted: typeof doc.todayLessonsCompleted === 'number' ? Math.trunc(doc.todayLessonsCompleted) : 0,
					lastLessonDate: readDate(doc.lastLessonDate)
				},
				now
			);
			this.backend ??= await getBackend();
			const backend = this.backend;
			try {
				await backend.setLessonCounters(uid, counters); // AuthIncrementLessonsCompleted
				session.mergeProfileDoc({ lessonsCompleted: counters.lessonsCompleted, todayLessonsCompleted: counters.todayLessonsCompleted, lastLessonDate: { seconds: Math.floor(now.getTime() / 1000), nanoseconds: 0 } });
			} catch {
				// Flutter's bloc has no handler for this either
			}
			void this.recordStreak();
			void import('../mastery/evidence').then(async (m) => {
				const { readingCompletionEvidence } = await import('../../domain/mastery');
				return m.recordEvidence(readingCompletionEvidence({ userId: uid, language: this.lang, lessonId: this.view.id, title: this.view.title, difficulty: this.view.difficulty, content: this.view.chunks.join(' ') }));
			});
			void backend.logActivitySession(uid, activityDateId(now), { minutes: 0, xp, lessonId: this.view.id }).catch(() => undefined);
		} else {
			recordXp(prefs, { xp, languageCode: this.lang });
			recordLessonCompleted(prefs, { lessonId: this.view.id, languageCode: this.lang });
		}
		this.refreshPanel();
	}

	private async recordStreak(): Promise<void> {
		try {
			const m = await import('../streak');
			const user = m.currentStreakUser();
			if (!user) return;
			const r = await m.getStreakTracker().record(user, 'lessonRead', { sessionStartedAt: this.sessionStartedAt, sessionTimeZoneId: this.sessionZone, completedLesson: true });
			this.streakNow = r.newStreak;
		} catch {
			// streaks must not break the lesson
		}
	}

	// ---- XP (flushed at most every 5 minutes, like AuthBloc._onAuthUpdateXP) ----

	addXp(n: number): void {
		if (n <= 0 || session.status !== 'signed-in') return;
		this.sessionXp += n;
		this.xp.add(n);
	}

	async flushXp(): Promise<void> {
		await this.xp.flush();
	}

	/** The page is hidden or closing: pending XP goes out now with a keepalive request. Calling it twice never sends anything twice. */
	flushXpOnHide(): void {
		this.xp.flushOnUnload();
	}

	// ---- lifecycle ----

	/** Save resume + listening time. Called on unmount and pagehide (`unloading`: the page is going away, so XP goes out as a keepalive request). */
	persistProgress(unloading = false): void {
		const prefs = browserPrefs();
		saveResume(prefs, this.prefsKey, {
			lessonId: this.view.id,
			page: 0,
			positionMs: this.playback.positionMs,
			completed: false
		});
		const seconds = this.playback.listenedSeconds;
		if (seconds > 10 && session.status !== 'signed-in' && !this.listeningRecorded) {
			this.listeningRecorded = true;
			recordListening(prefs, { seconds, languageCode: this.lang, lessonId: this.view.id });
		}
		if (unloading) this.flushXpOnHide();
		else void this.flushXp();
	}

	/** `handOver`: the audio keeps playing in the now-playing bar, so the controller must not be torn down. */
	destroy(handOver = false): void {
		this.destroyed = true;
		if (this.toastTimer) clearTimeout(this.toastTimer);
		this.stopSpeaker();
		document.removeEventListener('visibilitychange', this.onVisibility);
		untrack(() => this.finishSignals());
		untrack(() => this.persistProgress());
		if (!handOver) this.playback.destroy();
		this.stopVocabulary();
	}
}
