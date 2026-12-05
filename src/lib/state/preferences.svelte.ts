// Browser-only preferences backed by the shared Flutter localStorage keys (see storage/prefs.ts).
import { browser } from '$app/environment';
import { browserPrefs } from '../storage/prefs';
import { resolveLocale } from './i18n.svelte';

// EasyLocalization stores its locale under this key (assumption A2; verified only by reading the package docs).
const EASY_LOCALIZATION_KEY = 'locale';
// Web-only key: deliberately NOT under the Flutter shared_preferences layout.
const SENTENCE_MODE_KEY = 'fluly_web.sentence_mode';
const READING_MODE_KEY = 'fluly_web.reading_mode';
const NATIVE_LANGUAGE_KEY = 'fluly_web.native_language';

class Preferences {
	uiLocale = $state('en');
	nativeLanguage = $state('en');
	sentenceMode = $state(false);
	/** Video lessons: the video is collapsed away and the full text shows (the audio keeps playing). Kept for the next video lesson. */
	readingMode = $state(false);

	/** Locale resolution order from the plan: stored (Flutter) preference, navigator.languages, en. */
	init(): void {
		if (!browser) return;
		const prefs = browserPrefs();
		// SettingsBloc's `languageCode` is a verified key; EasyLocalization's own `locale` key is an unverified guess kept as fallback.
		const stored = prefs.getString('languageCode') ?? prefs.getString(EASY_LOCALIZATION_KEY);
		const candidates = [...(stored ? [stored] : []), ...navigator.languages];
		this.uiLocale = resolveLocale(candidates);
		// A guest's native language is whatever their browser or saved Flutter locale says, even when the UI
		// has no translation for it (translation targets do not depend on UI translations).
		let chosen: string | null = null;
		try {
			chosen = localStorage.getItem(NATIVE_LANGUAGE_KEY);
		} catch {
			chosen = null;
		}
		this.nativeLanguage = chosen || (candidates[0] ?? 'en').toLowerCase().split(/[-_]/)[0] || 'en';
		try {
			this.sentenceMode = localStorage.getItem(SENTENCE_MODE_KEY) === '1';
		} catch {
			this.sentenceMode = false;
		}
		try {
			this.readingMode = localStorage.getItem(READING_MODE_KEY) === '1';
		} catch {
			this.readingMode = false;
		}
	}
}

export const preferences = new Preferences();

export function persistSentenceMode(value: boolean): void {
	preferences.sentenceMode = value;
	try {
		localStorage.setItem(SENTENCE_MODE_KEY, value ? '1' : '0');
	} catch {
		// ignore
	}
}

export function persistReadingMode(value: boolean): void {
	preferences.readingMode = value;
	try {
		localStorage.setItem(READING_MODE_KEY, value ? '1' : '0');
	} catch {
		// ignore
	}
}
