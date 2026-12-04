import { describe, expect, it } from 'vitest';
import { filterLanguages } from '../../src/lib/domain/language-filter';
import { AVAILABLE_LANGUAGES } from '../../src/lib/domain/language-data';
import { DEFAULT_LEVEL_VALUE, levelCode, levelValue, PROFILE_LEVELS } from '../../src/lib/domain/profile-levels';
import { canDownscale, checkPhoto, fitWithin, photoExtension } from '../../src/lib/domain/profile-photo';
import { languageChips } from '../../src/lib/domain/profile';

describe('profile photo rules (HybridStorageService.uploadProfilePicture)', () => {
	it('accepts 1000 bytes up to 10 MB, nothing outside', () => {
		expect(checkPhoto({ name: 'a.jpg', size: 999 })).toMatchObject({ ok: false, reason: 'small', size: 999 });
		expect(checkPhoto({ name: 'a.jpg', size: 1000 }).ok).toBe(true);
		expect(checkPhoto({ name: 'a.jpg', size: 10 * 1024 * 1024 }).ok).toBe(true);
		expect(checkPhoto({ name: 'a.jpg', size: 10 * 1024 * 1024 + 1 })).toMatchObject({ ok: false, reason: 'large' });
	});
	it('maps the extension to the content type', () => {
		expect(checkPhoto({ name: 'A.PNG', size: 5000 })).toEqual({ ok: true, ext: 'png', contentType: 'image/png' });
		expect(checkPhoto({ name: 'x.jpeg', size: 5000 })).toMatchObject({ contentType: 'image/jpeg' });
		expect(checkPhoto({ name: 'x.webp', size: 5000 })).toMatchObject({ contentType: 'image/webp' });
		expect(checkPhoto({ name: 'x.gif', size: 5000 })).toMatchObject({ contentType: 'image/gif' });
		expect(checkPhoto({ name: 'x.heic', size: 5000 })).toMatchObject({ contentType: 'image/heic' });
	});
	it('rejects other types; a missing extension falls back to the MIME type', () => {
		expect(checkPhoto({ name: 'x.pdf', size: 5000 })).toMatchObject({ ok: false, reason: 'type' });
		expect(checkPhoto({ name: 'x.svg', type: 'image/svg+xml', size: 5000 })).toMatchObject({ ok: false, reason: 'type' });
		expect(photoExtension('image', 'image/jpeg')).toBe('jpg');
		expect(photoExtension('image', '')).toBeNull();
	});
	it('fits the longest side to 1024 px and keeps small pictures', () => {
		expect(fitWithin(4000, 2000)).toEqual({ width: 1024, height: 512 });
		expect(fitWithin(1500, 3000)).toEqual({ width: 512, height: 1024 });
		expect(fitWithin(800, 600)).toEqual({ width: 800, height: 600 });
		expect(canDownscale('gif')).toBe(false);
		expect(canDownscale('png')).toBe(true);
	});
});

describe('language levels in both formats', () => {
	it('reads the code from every stored format', () => {
		for (const raw of ['A1', 'a1', 'A1 - Newcomer', 'A1 – Newcomer', 'Newcomer', ' a1 ']) expect(levelCode(raw)).toBe('A1');
		expect(levelCode('B2 - Upper Intermediate')).toBe('B2');
		expect(levelCode('C2 - Proficient')).toBe('C2');
		expect(levelCode('Upper Intermediate')).toBe('B2');
		expect(levelCode('C2 - Mastery')).toBe('C2');
		expect(levelCode('nonsense')).toBeNull();
		expect(levelCode(null)).toBeNull();
	});
	it('writes the format of Flutter edit profile', () => {
		expect(PROFILE_LEVELS.map((l) => l.value)).toEqual(['A1 - Newcomer', 'A2 - Elementary', 'B1 - Intermediate', 'B2 - Upper Intermediate', 'C1 - Advanced', 'C2 - Proficient']);
		expect(levelValue('b1')).toBe('B1 - Intermediate');
		expect(levelValue('C1 - Advanced')).toBe('C1 - Advanced');
		expect(levelValue(undefined)).toBe(DEFAULT_LEVEL_VALUE);
		expect(DEFAULT_LEVEL_VALUE).toBe('A1 - Newcomer');
	});
	it('profile chips show the short code for either format', () => {
		const chips = languageChips({ nativeLanguage: 'en', targetLanguages: ['fr', 'de', 'es'], languageLevels: { fr: 'A2 - Elementary', de: 'b1', es: 'weird' } });
		expect(chips.filter((c) => c.kind === 'learns').map((c) => c.level)).toEqual(['A2', 'B1', 'WEIRD']);
	});
});

describe('language picker filter', () => {
	it('lists everything without a query', () => expect(filterLanguages(AVAILABLE_LANGUAGES, '')).toHaveLength(AVAILABLE_LANGUAGES.length));
	it('matches the name, ignoring case and spaces around', () => {
		const r = filterLanguages(AVAILABLE_LANGUAGES, '  SPAN ');
		expect(r[0][0]).toBe('es');
	});
	it('puts names that start with the text first', () => {
		const r = filterLanguages([['xx', 'Old Greek'], ['gr', 'Greek'], ['yy', 'Bgreek']], 'gre');
		expect(r.map((x) => x[0])).toEqual(['gr', 'xx', 'yy']);
	});
	it('matches the code and the translated name, ignoring accents', () => {
		expect(filterLanguages(AVAILABLE_LANGUAGES, 'fr').map((x) => x[0])).toContain('fr');
		const r = filterLanguages([['es', 'Spanish']], 'espanol', () => 'Español');
		expect(r).toHaveLength(1);
		expect(filterLanguages(AVAILABLE_LANGUAGES, 'zzzzqq')).toEqual([]);
	});
});
