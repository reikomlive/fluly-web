import { describe, expect, it } from 'vitest';
import {
	generateCleanId,
	getLangCode,
	getSentenceSplitter,
	isRTL,
	isUiRTL,
	tokenizeText,
	usesNoSpaces,
	canonicalLessonLanguage
} from '../../src/lib/domain/language';

describe('getLangCode (LanguageHelper.getLangCode)', () => {
	it('resolves codes, names and falls back to en', () => {
		expect(getLangCode('FR')).toBe('fr');
		expect(getLangCode(' French ')).toBe('fr');
		expect(getLangCode('')).toBe('en');
		expect(getLangCode('fr-FR')).toBe('en'); // Dart behaviour: not a code or name
		expect(getLangCode('span')).toBe('es'); // substring of the name "Spanish"
	});
});

describe('canonicalLessonLanguage (_lessonLanguage)', () => {
	it('canonicalises BCP-47-ish values', () => {
		expect(canonicalLessonLanguage('EN_us')).toBe('en');
		expect(canonicalLessonLanguage(' fr-FR ')).toBe('fr');
		expect(canonicalLessonLanguage('')).toBe('en');
		expect(canonicalLessonLanguage('zz-ZZ')).toBe('zz-zz');
	});
});

describe('tokenizeText', () => {
	it('keeps apostrophes and hyphens inside words (space-based languages)', () => {
		expect(tokenizeText("l'oeuf de Jean-Jacques, don’t!", 'fr')).toEqual([
			"l'oeuf", ' ', 'de', ' ', 'Jean-Jacques', ',', ' ', 'don’t', '!'
		]);
	});
	it('splits Chinese and Japanese one UTF-16 unit at a time', () => {
		expect(tokenizeText('我爱你', 'zh')).toEqual(['我', '爱', '你']);
		expect(tokenizeText('こんにちは', 'ja')).toEqual(['こ', 'ん', 'に', 'ち', 'は']);
	});
	it('detects CJK/Thai in the text even if the language code is wrong', () => {
		expect(usesNoSpaces('你好', 'en')).toBe(true);
		expect(usesNoSpaces('สวัสดี', 'en')).toBe(true);
		expect(tokenizeText('你好 world', 'en')).toEqual(['你', '好', ' ', 'w', 'o', 'r', 'l', 'd']);
	});
	it('splits Korean on spaces (Hangul is not in the CJK regex)', () => {
		expect(tokenizeText('안녕하세요 세계', 'ko')).toEqual(['안녕하세요', ' ', '세계']);
	});
	it('does not split surrogate pairs differently from Dart split("")', () => {
		expect(tokenizeText('𠮷', 'zh')).toHaveLength(2);
	});
});

describe('generateCleanId (reader_utils.dart)', () => {
	const cases: Array<[string, string]> = [
		["  L'Oeuf!! ", "l'oeuf"],
		['Don’t', 'don’t'],
		['Jean-Jacques', 'jean-jacques'],
		['مرحبا،', 'مرحبا'],
		['你好！', '你好'],
		['こんにちは。', 'こんにちは'],
		['안녕하세요?', '안녕하세요'],
		['Merhaba!', 'merhaba'],
		['hello world', 'hello world'],
		['snake_case', 'snake_case'],
		['', '']
	];
	it.each(cases)('cleanId(%j) = %j', (input, expected) => {
		expect(generateCleanId(input)).toBe(expected);
	});
	it('Turkish dotted capital I: JS lowercases to i + combining dot, which the regex strips', () => {
		// Recorded JS behaviour. Dart-on-device parity for this character is NOT verified (plan 6.2).
		expect(generateCleanId('İstanbul')).toBe('istanbul');
		expect(generateCleanId('ISPARTA')).toBe('isparta');
	});
});

describe('direction', () => {
	it('lesson direction uses the Dart isRTL list', () => {
		for (const c of ['ar', 'he', 'fa', 'ur', 'ps', 'ary', 'syr', 'sd', 'ku', 'kmr']) expect(isRTL(c)).toBe(true);
		expect(isRTL('en')).toBe(false);
		expect(isRTL('Arabic')).toBe(true);
	});
	it('UI direction list is {ar, fa, he, ps, ur}', () => {
		expect(isUiRTL('ar-EG')).toBe(true);
		expect(isUiRTL('sd')).toBe(false);
	});
});

describe('getSentenceSplitter', () => {
	it('splits Latin text after sentence punctuation + whitespace', () => {
		expect('Hi there. How are you? Fine!'.split(getSentenceSplitter('en'))).toEqual(['Hi there.', 'How are you?', 'Fine!']);
	});
	it('splits Chinese without needing whitespace', () => {
		expect('你好。再见！'.split(getSentenceSplitter('zh')).filter(Boolean)).toEqual(['你好。', '再见！']);
	});
	it('Arabic question mark', () => {
		expect('كيف حالك؟ بخير.'.split(getSentenceSplitter('ar'))).toEqual(['كيف حالك؟', 'بخير.']);
	});
});
