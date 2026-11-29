// UI localisation. Keys are the English source strings (same as apps/fluly/assets/translations/*.json),
// so translators keep one source. SSR and prerender always render English; the browser swaps the locale
// after hydration. Never mutate this from server code (module state is shared across requests).
import { browser } from '$app/environment';
import { isUiRTL } from '../domain/language';

type Dict = Record<string, string>;

const loaders = import.meta.glob<{ default: Dict }>('../i18n/locales/*.json');

export const SUPPORTED_LOCALES = ['en', ...Object.keys(loaders).map((p) => p.split('/').pop()!.replace('.json', ''))]
	.filter((v, i, a) => a.indexOf(v) === i);

export function resolveLocale(candidates: readonly string[]): string {
	for (const c of candidates) {
		const base = c.toLowerCase().split(/[-_]/)[0];
		if (SUPPORTED_LOCALES.includes(base)) return base;
	}
	return 'en';
}

export function format(template: string, args?: Record<string, string | number>): string {
	if (!args) return template;
	return template.replace(/\{(\w+)\}/g, (m, k: string) => (k in args ? String(args[k]) : m));
}

class I18n {
	locale = $state('en');
	dict = $state<Dict>({});

	dir = $derived<'ltr' | 'rtl'>(isUiRTL(this.locale) ? 'rtl' : 'ltr');

	/** Arrow property so it can be destructured: `const t = i18n.t`. */
	t = (key: string, args?: Record<string, string | number>): string => format(this.dict[key] ?? key, args);

	async setLocale(locale: string): Promise<void> {
		if (!browser) return;
		const next = resolveLocale([locale]);
		let dict: Dict = {};
		const loader = loaders[`../i18n/locales/${next}.json`];
		if (next !== 'en' && loader) {
			try {
				dict = (await loader()).default;
			} catch {
				dict = {};
			}
		}
		this.dict = dict;
		this.locale = next;
		document.documentElement.lang = next;
		document.documentElement.dir = this.dir;
	}
}

export const i18n = new I18n();
