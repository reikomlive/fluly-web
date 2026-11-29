// Applies the stored settings to the document (CSS variables and attributes). Tiny and dependency-light on purpose:
// the (app) layout runs it on every page, including lesson pages.
import { loadSettings, isDarkStyle } from '../domain/settings';
import { browserPrefs } from '../storage/prefs';

const FAMILIES: Record<string, string> = {
	Roboto: 'var(--font-ui)',
	Serif: "Georgia, 'Noto Serif', 'Times New Roman', serif",
	OpenDyslexic: "'OpenDyslexic', 'Comic Sans MS', 'Trebuchet MS', sans-serif"
};

export function applyAppearance(): void {
	const s = loadSettings(browserPrefs());
	const root = document.documentElement;
	if (s.appThemeStyle) {
		root.dataset.theme = isDarkStyle(s.appThemeStyle) ? 'dark' : 'light';
		root.dataset.themeStyle = s.appThemeStyle;
	} else {
		delete root.dataset.theme; // never chosen: follow the system
		delete root.dataset.themeStyle;
	}
	if (s.readerTheme) root.dataset.readerTheme = s.readerTheme;
	else delete root.dataset.readerTheme;
	// Only values the person chose are applied: the defaults of the server-rendered page stay as they are, so nothing shifts at load.
	const prefs = browserPrefs();
	const set = (name: string, value: string | null) => (value === null ? root.style.removeProperty(name) : root.style.setProperty(name, value));
	set('--reader-scale', prefs.getDouble('fontScale') === null ? null : String(s.fontScale));
	set('--reader-line-height', prefs.getDouble('lineHeight') === null ? null : String(s.lineHeight));
	set('--reader-font', prefs.getString('fontFamily') === null ? null : FAMILIES[s.fontFamily]);
	root.dataset.reduceMotion = s.reduceMotion ? 'true' : 'false';
}
