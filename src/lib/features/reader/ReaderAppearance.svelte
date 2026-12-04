<script lang="ts">
	// ReaderSettingsSheet inside the lesson: theme, text size, line height and font, applied at once. The same preference keys as /settings
	// (domain/settings.ts), so a choice made here is the one Settings shows. Loaded the first time it is opened.
	import { FONT_FAMILIES, READER_THEMES, loadSettings, setFontFamily, setFontScale, setLineHeight, setReaderTheme, type FontFamily, type ReaderTheme } from '$lib/domain/settings';
	import { i18n } from '$lib/state/i18n.svelte';
	import { applyAppearance } from '$lib/state/appearance';
	import { browserPrefs } from '$lib/storage/prefs';
	import Modal from '$lib/ui/Modal.svelte';

	let { onclose }: { onclose: () => void } = $props();
	const t = i18n.t;
	let s = $state(loadSettings(browserPrefs()));
	const refresh = () => {
		s = loadSettings(browserPrefs());
		applyAppearance();
	};
	const THEME_LABELS: Record<ReaderTheme, string> = { light: 'Light', dark: 'Dark', sepia: 'Sepia' };
	const FAMILY_LABELS: Record<FontFamily, string> = { Roboto: 'Sans-Serif (Modern)', Serif: 'Serif (Classic)', OpenDyslexic: 'OpenDyslexic' };
	const theme = $derived(s.readerTheme ?? 'light');
</script>

<Modal title={t('Reader appearance')} {onclose} testid="reader-appearance" sheet dismissible>
	<div class="themes" role="radiogroup" aria-label={t('Reader theme')}>
		{#each READER_THEMES as r (r)}
			<button type="button" role="radio" aria-checked={theme === r} class={`theme ${r}`} onclick={() => (setReaderTheme(browserPrefs(), r), refresh())} data-testid={`appearance-${r}`}>{t(THEME_LABELS[r])}</button>
		{/each}
	</div>
	<label>{t('Text size')}: {s.fontScale.toFixed(1)}
		<input type="range" min="0.8" max="1.6" step="0.1" value={s.fontScale} oninput={(e) => (setFontScale(browserPrefs(), Number(e.currentTarget.value)), refresh())} data-testid="appearance-size" />
	</label>
	<label>{t('Line height')}: {s.lineHeight.toFixed(1)}
		<input type="range" min="1.2" max="2.4" step="0.2" value={s.lineHeight} oninput={(e) => (setLineHeight(browserPrefs(), Number(e.currentTarget.value)), refresh())} data-testid="appearance-line" />
	</label>
	<label>{t('Font')}
		<select value={s.fontFamily} onchange={(e) => (setFontFamily(browserPrefs(), e.currentTarget.value as FontFamily), refresh())} data-testid="appearance-font">
			{#each FONT_FAMILIES as f (f)}<option value={f}>{t(FAMILY_LABELS[f])}</option>{/each}
		</select>
	</label>
</Modal>

<style>
	.themes {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		gap: var(--space-2);
		margin-block-end: var(--space-4);
	}
	.theme {
		padding: var(--space-3);
		font: inherit;
		font-weight: 800;
		border: 2px solid var(--c-border);
		border-radius: var(--radius-md, 0.75rem);
		cursor: pointer;
	}
	.theme.light {
		color: #1f2430;
		background: #ffffff;
	}
	.theme.dark {
		color: #ffffff;
		background: #1e1e1e;
	}
	.theme.sepia {
		color: #3b2f1e;
		background: #f4ecd8;
	}
	.theme[aria-checked='true'] {
		border-color: var(--c-accent);
		outline: 1px solid var(--c-accent);
	}
	.theme:focus-visible {
		outline: 2px solid var(--c-focus);
		outline-offset: 2px;
	}
	label {
		display: grid;
		gap: var(--space-1);
		margin-block-end: var(--space-4);
		font-weight: 600;
	}
	select {
		padding: var(--space-2);
		font: inherit;
	}
	input[type='range'] {
		inline-size: 100%;
		accent-color: var(--c-accent);
	}
</style>
