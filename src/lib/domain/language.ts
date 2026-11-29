// Port of packages/learning_core/lib/src/language/language_helper.dart.
// Behaviour is intentionally identical (including UTF-16 single-unit CJK splits)
// so a word saved on web matches a word saved on mobile.
import { AVAILABLE_LANGUAGES } from './language-data';

const NAMES = new Map<string, string>(AVAILABLE_LANGUAGES);

export function isKnownLanguageCode(code: string): boolean {
	return NAMES.has(code);
}

/** LanguageHelper.getLangCode */
export function getLangCode(input: string): string {
	if (input.length === 0) return 'en';
	const clean = input.toLowerCase().trim();
	if (NAMES.has(clean)) return clean;
	for (const [code, name] of AVAILABLE_LANGUAGES) {
		if (name.toLowerCase() === clean) return code;
	}
	for (const [code, name] of AVAILABLE_LANGUAGES) {
		if (name.toLowerCase().includes(clean)) return code;
	}
	return 'en';
}

/** reader_screen_web.dart `_lessonLanguage`: canonical BCP-47-ish code. */
export function canonicalLessonLanguage(language: string): string {
	const raw = language.trim().replaceAll('_', '-').toLowerCase();
	if (raw === '') return 'en';
	if (NAMES.has(raw)) return raw;
	const base = raw.split('-')[0];
	return NAMES.has(base) ? base : raw;
}

const CJK = /[぀-ヿ㐀-䶿一-鿿豈-﫿ｦ-ﾟ]/;
const THAI = /[฀-๿]/;

export function hasCJK(text: string): boolean {
	return CJK.test(text);
}

export function hasThai(text: string): boolean {
	return THAI.test(text);
}

const NO_SPACE_LANGS = new Set(['zh', 'ja', 'th', 'lo', 'km', 'my']);

/** LanguageHelper.usesNoSpaces */
export function usesNoSpaces(text: string, langCode: string): boolean {
	if (NO_SPACE_LANGS.has(getLangCode(langCode))) return true;
	if (hasCJK(text)) return true;
	if (hasThai(text)) return true;
	return false;
}

const LESSON_RTL = new Set(['ar', 'he', 'fa', 'ur', 'ps', 'ary', 'syr', 'sd', 'ku', 'kmr']);

/** LanguageHelper.isRTL (lesson text direction). */
export function isRTL(langCode: string): boolean {
	return LESSON_RTL.has(getLangCode(langCode));
}

const UI_RTL = new Set(['ar', 'fa', 'he', 'ps', 'ur']);

/** accessible_app_shell.dart:22 (UI chrome direction). */
export function isUiRTL(locale: string): boolean {
	return UI_RTL.has(locale.toLowerCase().split(/[-_]/)[0]);
}

const TOKENIZER = /([\p{L}\p{N}]+(?:['’'_-][\p{L}\p{N}]+)*)|(\s+)|([^\p{L}\p{N}\s]+)/gu;

/** LanguageHelper.tokenizeText. CJK/Thai: one UTF-16 code unit per token (Dart `split('')`). */
export function tokenizeText(text: string, langCode: string): string[] {
	if (usesNoSpaces(text, langCode)) return text.split('');
	return Array.from(text.matchAll(TOKENIZER), (m) => m[0]);
}

/** LanguageHelper.getSentenceSplitter */
export function getSentenceSplitter(langCode: string): RegExp {
	const code = getLangCode(langCode);
	if (code === 'zh' || code === 'ja') return /(?<=[.!?。！？])\s*/;
	if (code === 'am' || code === 'ti') return /(?<=[.!?።])\s*/;
	if (['ar', 'fa', 'ur', 'ary'].includes(code)) return /(?<=[.!?؟])\s+/;
	return /(?<=[.!?])\s+/;
}

/** generateCleanId from reader_utils.dart:13-26. */
export function generateCleanId(text: string): string {
	if (text.length === 0) return '';
	return text.toLowerCase().trim().replace(/[^\p{L}\p{N}\s_’'-]/gu, '');
}
