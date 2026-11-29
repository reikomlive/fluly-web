// Preferences and interface language for the app screens. The lesson page loads this with its reader instead.
import { i18n } from './i18n.svelte';
import { preferences } from './preferences.svelte';

export function bootPreferences(): void {
	preferences.init();
	void i18n.setLocale(preferences.uiLocale);
}
