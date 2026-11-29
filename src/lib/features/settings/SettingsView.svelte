<script lang="ts">
	// /settings: appearance, interface language, accessibility, sign out and delete account (SettingsScreen).
	// Everything is stored in the shared Flutter preference keys (domain/settings.ts), so the Flutter Web app on the same origin sees it too.
	import { onMount } from 'svelte';
	import { AVAILABLE_LANGUAGES } from '$lib/domain/language-data';
	import {
		APP_THEME_STYLES, FONT_FAMILIES, FONT_SCALES, READER_THEMES, loadSettings, setAppLocale, setAppThemeStyle, setFontFamily, setFontScale, setLineHeight, setReaderTheme, setReduceMotion,
		type AppThemeStyle, type FontFamily, type ReaderTheme, type Settings
	} from '$lib/domain/settings';
	import { resetOnboarding } from '$lib/domain/onboarding';
	import { resetTutorial } from '$lib/domain/tutorial';
	import { getBackend } from '$lib/firebase/backend';
	import { SUPPORTED_LOCALES, i18n } from '$lib/state/i18n.svelte';
	import { applyAppearance } from '$lib/state/appearance';
	import { session, writeSignedInHint } from '$lib/state/session.svelte';
	import { browserPrefs } from '$lib/storage/prefs';
	import Button from '$lib/ui/Button.svelte';

	const t = i18n.t;
	let s = $state<Settings | null>(null);
	let confirming = $state(false);
	let tutorialReset = $state(false);
	let typed = $state('');
	let deleteMsg = $state('');
	let deleting = $state(false);

	onMount(() => (s = loadSettings(browserPrefs())));
	const refresh = () => {
		s = loadSettings(browserPrefs());
		applyAppearance();
	};

	const STYLE_LABELS: Record<AppThemeStyle, string> = { standardLight: 'Light', standardDark: 'Dark', brandedLight: 'Branded Light', brandedDark: 'Branded Dark' };
	const READER_LABELS: Record<ReaderTheme, string> = { light: 'Light', dark: 'Dark', sepia: 'Sepia' };
	const FAMILY_LABELS: Record<FontFamily, string> = { Roboto: 'Sans-Serif (Modern)', Serif: 'Serif (Classic)', OpenDyslexic: 'OpenDyslexic' };
	const SIZE_LABELS: Record<string, string> = { '0.8': 'Compact', '1': 'Standard', '1.2': 'Large', '1.5': 'Extra large' };
	const localeName = (c: string) => AVAILABLE_LANGUAGES.find(([k]) => k === c)?.[1] ?? c;

	async function signOut() {
		await session.signOut();
		location.assign('/');
	}

	async function deleteAccount() {
		if (typed !== 'DELETE' || deleting) return;
		deleting = true;
		deleteMsg = '';
		const backend = await getBackend();
		const r = await backend.deleteAccount();
		if (r === 'ok') {
			resetOnboarding(browserPrefs()); // _clearLocalOnboardingData
			writeSignedInHint(false);
			const uid = session.user?.uid ?? '';
			void import('$lib/analytics/lite').then((m) => m.getJournal()?.forgetAccount(uid));
			location.assign('/');
			return;
		}
		deleting = false;
		deleteMsg = t('Failed to delete account. Please log in again and try.');
	}
</script>

<section class="set" aria-labelledby="st-h">
	<h1 id="st-h">{t('Settings')}</h1>
	{#if s}
		<section aria-labelledby="ap">
			<h2 id="ap">{t('Appearance & App')}</h2>
			<label>{t('App Theme')}
				<select value={s.appThemeStyle ?? ''} onchange={(e) => (setAppThemeStyle(browserPrefs(), e.currentTarget.value as AppThemeStyle, s?.readerTheme ?? null), refresh())} data-testid="set-theme">
					{#if s.appThemeStyle === null}<option value="" disabled>{t('System default')}</option>{/if}
					{#each APP_THEME_STYLES as st (st)}<option value={st}>{t(STYLE_LABELS[st])}</option>{/each}
				</select>
			</label>
			<label>{t('Reader theme')}
				<select value={s.readerTheme ?? ''} onchange={(e) => (setReaderTheme(browserPrefs(), e.currentTarget.value as ReaderTheme), refresh())} data-testid="set-reader">
					{#if s.readerTheme === null}<option value="" disabled>{t('System default')}</option>{/if}
					{#each READER_THEMES as r (r)}<option value={r}>{t(READER_LABELS[r])}</option>{/each}
				</select>
			</label>
			<label>{t('Interface Language')}
				<select
					value={SUPPORTED_LOCALES.includes(s.languageCode) ? s.languageCode : 'en'}
					onchange={(e) => (setAppLocale(browserPrefs(), e.currentTarget.value), refresh(), i18n.setLocale(e.currentTarget.value))}
					data-testid="set-locale"
				>
					{#each SUPPORTED_LOCALES as c (c)}<option value={c}>{localeName(c)}</option>{/each}
				</select>
			</label>
			<div>
				<Button onclick={() => (resetTutorial(browserPrefs()), (tutorialReset = true))} data-testid="set-tutorial">{t('Restart Tutorial')}</Button>
				<span class="hint">{t('Step-by-step guide')}</span>
				{#if tutorialReset}<p role="status" data-testid="set-tutorial-done">{t('Tutorial reset. Go to Home to start it.')}</p>{/if}
			</div>
		</section>

		<section aria-labelledby="ac">
			<h2 id="ac">{t('Accessibility')}</h2>
			<label>{t('App text size')}
				<select value={String(s.fontScale)} onchange={(e) => (setFontScale(browserPrefs(), Number(e.currentTarget.value)), refresh())} data-testid="set-size">
					{#each FONT_SCALES as f (f)}<option value={String(f)}>{t(SIZE_LABELS[String(f)])}</option>{/each}
				</select>
			</label>
			<label>{t('Font')}
				<select value={s.fontFamily} onchange={(e) => (setFontFamily(browserPrefs(), e.currentTarget.value as FontFamily), refresh())} data-testid="set-font">
					{#each FONT_FAMILIES as f (f)}<option value={f}>{t(FAMILY_LABELS[f])}</option>{/each}
				</select>
			</label>
			<label>{t('Line height')}: {s.lineHeight.toFixed(1)}
				<input type="range" min="1.2" max="2.2" step="0.1" value={s.lineHeight} oninput={(e) => (setLineHeight(browserPrefs(), Number(e.currentTarget.value)), refresh())} data-testid="set-line" />
			</label>
			<label class="inline">
				<input type="checkbox" checked={s.reduceMotion} onchange={(e) => (setReduceMotion(browserPrefs(), e.currentTarget.checked), refresh())} data-testid="set-motion" />
				{t('Reduce motion')}
			</label>
		</section>

		<section aria-labelledby="acct">
			<h2 id="acct">{t('Account')}</h2>
			{#if session.status === 'signed-in'}
				<Button onclick={signOut} data-testid="set-signout">{t('Logout')}</Button>
				{#if !confirming}
					<Button variant="quiet" onclick={() => (confirming = true)} data-testid="set-delete">{t('Delete Account')}</Button>
				{:else}
					<div class="danger" role="group" aria-labelledby="del-h">
						<p id="del-h">{t("Irreversible action. All your progress will be lost. Type 'DELETE' to confirm:")}</p>
						<input bind:value={typed} aria-label={t('Confirm Action')} autocomplete="off" data-testid="set-delete-input" />
						<div class="row">
							<Button variant="quiet" onclick={() => ((confirming = false), (typed = ''))}>{t('Cancel')}</Button>
							<Button variant="primary" onclick={deleteAccount} disabled={typed !== 'DELETE' || deleting} data-testid="set-delete-confirm">{t('Delete Permanently')}</Button>
						</div>
						{#if deleteMsg}<p role="alert" class="err" data-testid="set-delete-error">{deleteMsg}</p>{/if}
					</div>
				{/if}
			{:else}
				<p class="muted">{t('Sign in to manage your account.')} <a href="/login">{t('Sign in')}</a></p>
			{/if}
		</section>
	{/if}
</section>

<style>
	.hint {
		margin-inline-start: var(--space-2);
		color: var(--c-muted);
		font-size: 0.875rem;
	}
	.set {
		display: grid;
		gap: var(--space-6);
		max-inline-size: 40rem;
		margin-inline: auto;
		padding: var(--space-4);
	}
	h1,
	h2 {
		margin: 0;
	}
	section > section,
	.set > section {
		display: grid;
		gap: var(--space-3);
		padding: var(--space-4);
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius-lg);
		box-shadow: var(--c-shadow);
	}
	label {
		display: grid;
		gap: var(--space-1);
	}
	label.inline {
		display: inline-flex;
		gap: var(--space-2);
		align-items: center;
		min-block-size: 2.75rem;
	}
	select,
	input:not([type='checkbox']):not([type='range']) {
		min-block-size: 2.75rem;
		padding-inline: var(--space-3);
		font: inherit;
		color: inherit;
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
	}
	.danger {
		display: grid;
		gap: var(--space-2);
		padding: var(--space-3);
		border: 1px solid var(--c-error);
		border-radius: var(--radius);
	}
	.row {
		display: flex;
		gap: var(--space-2);
		justify-content: flex-end;
	}
	.err {
		color: var(--c-error);
	}
	.muted {
		color: var(--c-muted);
	}
</style>
