import { describe, expect, it } from 'vitest';
import { CONSENT_KEY, INSTALL_KEY, Journal, QUEUE_KEY, SIGNED_IN_KEY } from '../../src/lib/analytics/journal';
import { loadSettings, setAppLocale, setAppThemeStyle, setFontFamily, setFontScale, setLineHeight, setReaderTheme, setReduceMotion, syncReaderToTheme } from '../../src/lib/domain/settings';
import { MemoryPrefs } from '../../src/lib/storage/prefs';

describe('settings keys and encodings (SettingsBloc)', () => {
	it('defaults match the bloc, and an unset theme is "follow the system"', () => {
		const s = loadSettings(new MemoryPrefs());
		expect(s).toEqual({ appThemeStyle: null, readerTheme: null, languageCode: 'en', fontScale: 1, fontFamily: 'Roboto', lineHeight: 1.5, reduceMotion: false });
	});
	it('ChangeAppThemeStyle writes appThemeStyle, themeMode (system 0, light 1, dark 2) and readerTheme', () => {
		const p = new MemoryPrefs();
		setAppThemeStyle(p, 'brandedDark', null);
		expect([p.getInt('appThemeStyle'), p.getInt('themeMode'), p.getInt('readerTheme')]).toEqual([3, 2, 1]);
		setAppThemeStyle(p, 'standardLight', 'sepia'); // sepia survives a switch to a light style
		expect([p.getInt('appThemeStyle'), p.getInt('themeMode'), p.getInt('readerTheme')]).toEqual([0, 1, 2]);
		expect(syncReaderToTheme(true, 'sepia')).toBe('dark');
		expect(syncReaderToTheme(false, 'dark')).toBe('light');
	});
	it('ChangeReaderTheme also sets the standard light/dark app style', () => {
		const p = new MemoryPrefs();
		setReaderTheme(p, 'sepia');
		expect([p.getInt('readerTheme'), p.getInt('themeMode'), p.getInt('appThemeStyle')]).toEqual([2, 1, 0]);
		setReaderTheme(p, 'dark');
		expect([p.getInt('readerTheme'), p.getInt('themeMode'), p.getInt('appThemeStyle')]).toEqual([1, 2, 1]);
		expect(loadSettings(p)).toMatchObject({ appThemeStyle: 'standardDark', readerTheme: 'dark' });
	});
	it('locale, font, size, line height and motion round trip', () => {
		const p = new MemoryPrefs();
		setAppLocale(p, 'es', 'MX');
		setAppLocale(p, 'fr');
		expect(p.getString('countryCode')).toBeNull();
		setFontScale(p, 1.2);
		setFontFamily(p, 'OpenDyslexic');
		setLineHeight(p, 1.8);
		setReduceMotion(p, true);
		expect(loadSettings(p)).toMatchObject({ languageCode: 'fr', fontScale: 1.2, fontFamily: 'OpenDyslexic', lineHeight: 1.8, reduceMotion: true });
		p.setString('fontFamily', 'Comic');
		expect(loadSettings(p).fontFamily).toBe('Roboto'); // unknown families fall back
	});
});

describe('Journal.forgetAccount (after account deletion)', () => {
	it('drops the install and the account\'s queued batches, and starts a new install id', async () => {
		const prefs = new MemoryPrefs();
		let n = 0;
		const j = new Journal({ prefs, uuid: () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`, now: () => Date.now(), version: '1.0.0+web', send: async () => 'retry' });
		j.start({ existingInstall: false, uid: '' });
		j.onAuth('u1');
		j.record('lessonStarted');
		await j.flush();
		const old = prefs.getString(INSTALL_KEY);
		expect(prefs.getStringList(QUEUE_KEY)!.length).toBeGreaterThan(0);
		j.forgetAccount('u1');
		expect(prefs.getStringList(QUEUE_KEY)).toEqual([]);
		expect(prefs.getString(INSTALL_KEY)).not.toBe(old);
		expect(prefs.getBool(SIGNED_IN_KEY)).toBe(false);
		expect(prefs.getBool(CONSENT_KEY)).toBeNull(); // consent is untouched
	});
});
