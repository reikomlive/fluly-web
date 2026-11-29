// Port of SettingsBloc (packages/shared_ui/lib/blocs/settings/settings_bloc.dart): the same preference keys and index encodings
// as Flutter Web, so a choice made in either app is read by the other (on the same origin).
import type { PrefsStore } from '../storage/prefs';

/** AppThemeStyle enum order. */
export const APP_THEME_STYLES = ['standardLight', 'standardDark', 'brandedLight', 'brandedDark'] as const;
export type AppThemeStyle = (typeof APP_THEME_STYLES)[number];
/** ThemeMode enum order: system, light, dark. */
export const THEME_MODES = ['system', 'light', 'dark'] as const;
/** ReaderTheme enum order. */
export const READER_THEMES = ['light', 'dark', 'sepia'] as const;
export type ReaderTheme = (typeof READER_THEMES)[number];
export const FONT_FAMILIES = ['Roboto', 'Serif', 'OpenDyslexic'] as const;
export type FontFamily = (typeof FONT_FAMILIES)[number];
/** Text size labels from settings_screen.dart `_getFontSizeName`. */
export const FONT_SCALES = [0.8, 1.0, 1.2, 1.5] as const;

export const KEYS = {
	appThemeStyle: 'appThemeStyle',
	themeMode: 'themeMode',
	readerTheme: 'readerTheme',
	languageCode: 'languageCode',
	countryCode: 'countryCode',
	fontScale: 'fontScale',
	fontFamily: 'fontFamily',
	lineHeight: 'lineHeight',
	reduceMotion: 'reduceMotion'
} as const;

export interface Settings {
	/** null = never chosen: the web follows the system colour scheme (Flutter's own default is dark). */
	appThemeStyle: AppThemeStyle | null;
	readerTheme: ReaderTheme | null;
	languageCode: string;
	fontScale: number;
	fontFamily: FontFamily;
	lineHeight: number;
	reduceMotion: boolean;
}

export const isDarkStyle = (s: AppThemeStyle) => s === 'standardDark' || s === 'brandedDark';
const modeOf = (dark: boolean) => (dark ? 'dark' : 'light');

export function loadSettings(prefs: PrefsStore): Settings {
	const styleIndex = prefs.getInt(KEYS.appThemeStyle);
	const readerIndex = prefs.getInt(KEYS.readerTheme);
	const family = prefs.getString(KEYS.fontFamily);
	return {
		appThemeStyle: styleIndex !== null && styleIndex >= 0 && styleIndex < 4 ? APP_THEME_STYLES[styleIndex] : null,
		readerTheme: readerIndex !== null && readerIndex >= 0 && readerIndex < 3 ? READER_THEMES[readerIndex] : null,
		languageCode: prefs.getString(KEYS.languageCode) ?? 'en',
		fontScale: prefs.getDouble(KEYS.fontScale) ?? 1.0,
		fontFamily: (FONT_FAMILIES as readonly string[]).includes(family ?? '') ? (family as FontFamily) : 'Roboto',
		lineHeight: prefs.getDouble(KEYS.lineHeight) ?? 1.5,
		reduceMotion: prefs.getBool(KEYS.reduceMotion) ?? false
	};
}

/** `_syncReaderToTheme`: dark themes force the dark reader, light themes keep sepia but otherwise use light. */
export function syncReaderToTheme(dark: boolean, current: ReaderTheme | null): ReaderTheme {
	if (dark) return 'dark';
	return current === 'sepia' ? 'sepia' : 'light';
}

/** ChangeAppThemeStyle: writes appThemeStyle, themeMode and readerTheme, exactly as the bloc does. */
export function setAppThemeStyle(prefs: PrefsStore, style: AppThemeStyle, currentReader: ReaderTheme | null): void {
	const dark = isDarkStyle(style);
	const reader = syncReaderToTheme(dark, currentReader);
	prefs.setInt(KEYS.appThemeStyle, APP_THEME_STYLES.indexOf(style));
	prefs.setInt(KEYS.themeMode, THEME_MODES.indexOf(modeOf(dark)));
	prefs.setInt(KEYS.readerTheme, READER_THEMES.indexOf(reader));
}

/** ChangeReaderTheme: dark reader means dark standard style; light and sepia mean the standard light style. */
export function setReaderTheme(prefs: PrefsStore, reader: ReaderTheme): void {
	const dark = reader === 'dark';
	prefs.setInt(KEYS.readerTheme, READER_THEMES.indexOf(reader));
	prefs.setInt(KEYS.themeMode, THEME_MODES.indexOf(modeOf(dark)));
	prefs.setInt(KEYS.appThemeStyle, APP_THEME_STYLES.indexOf(dark ? 'standardDark' : 'standardLight'));
}

/** ChangeAppLocale: languageCode, plus countryCode only when the locale has one. */
export function setAppLocale(prefs: PrefsStore, languageCode: string, countryCode?: string): void {
	prefs.setString(KEYS.languageCode, languageCode);
	if (countryCode) prefs.setString(KEYS.countryCode, countryCode);
	else prefs.remove(KEYS.countryCode);
}
export const setFontScale = (p: PrefsStore, v: number) => p.setDouble(KEYS.fontScale, v);
export const setFontFamily = (p: PrefsStore, v: FontFamily) => p.setString(KEYS.fontFamily, v);
export const setLineHeight = (p: PrefsStore, v: number) => p.setDouble(KEYS.lineHeight, v);
export const setReduceMotion = (p: PrefsStore, v: boolean) => p.setBool(KEYS.reduceMotion, v);
