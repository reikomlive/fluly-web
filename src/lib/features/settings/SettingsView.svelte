<script lang="ts">
	// /settings: learning experience, appearance, interface language, accessibility, support and data, sign out and delete account (SettingsScreen).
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
	import Modal from '$lib/ui/Modal.svelte';
	import Avatar from '$lib/ui/Avatar.svelte';
	import { goto } from '$app/navigation';
	import { languageFlag } from '$lib/domain/flags';
	import type { PublicUserCard } from '$lib/domain/social';
	import { changeLanguage, writeProfile } from '../home/home-actions';
	import { unblockPerson } from '../safety/safety';
	import { toast } from '$lib/ui/toast';

	const t = i18n.t;
	let s = $state<Settings | null>(null);
	let confirming = $state(false);
	let tutorialReset = $state(false);
	let typed = $state('');
	let deleteMsg = $state('');
	let deleting = $state(false);

	onMount(() => (s = loadSettings(browserPrefs())));

	// Learning Experience (SettingsDialogs: native / target language, correction style)
	const STYLES = [
		{ code: 'gentle', label: 'Gentle', description: 'Correct major mistakes and keep conversation flowing.' },
		{ code: 'moderate', label: 'Moderate', description: 'Correct mistakes that affect clarity or sound unnatural.' },
		{ code: 'strict', label: 'Strict', description: 'Point out grammar and word choice errors directly.' },
		{ code: 'every-mistake', label: 'Perfectionist', description: 'Include stylistic suggestions for native-level precision.' }
	] as const;
	const native = $derived((session.profile?.nativeLanguage ?? 'en').toLowerCase());
	const learning = $derived((session.profile?.currentLanguage ?? '').toLowerCase());
	const correction = $derived.by(() => {
		const v = String(session.profile?.doc?.correctionStyle ?? '').toLowerCase();
		return v === 'informal' ? 'moderate' : STYLES.some((x) => x.code === v) ? v : 'gentle';
	});
	const setNative = (code: string) => writeProfile({ nativeLanguage: code });
	const setCorrection = (code: string) => writeProfile({ correctionStyle: code });

	function retakeOnboarding() {
		resetOnboarding(browserPrefs());
		session.touchPreferences();
		void goto('/onboarding');
	}

	// ClearCacheButton: a confirmation, then the lesson caches go and a message says so (a SnackBar in the app).
	let cacheOpen = $state(false);
	let cacheBusy = $state(false);
	async function clearCache() {
		cacheBusy = true;
		try {
			await (await import('$lib/sw/clear')).clearLessonCache();
			toast(t('Cache cleared. Lessons will reload fresh.'));
		} catch {
			toast(t('Could not clear the cache.'));
		}
		cacheBusy = false;
		cacheOpen = false;
		queueMicrotask(() => document.querySelector<HTMLElement>('[data-testid="set-clear-cache"]')?.focus());
	}

	// Support & Data
	let blockedOpen = $state(false);
	let blocked = $state<PublicUserCard[] | null>(null);
	const blockedIds = $derived(Array.isArray(session.profile?.doc?.blockedUsers) ? (session.profile.doc.blockedUsers as unknown[]).filter((x): x is string => typeof x === 'string') : []);
	async function openBlocked() {
		blockedOpen = true;
		blocked = null;
		const ids = blockedIds;
		const cards = ids.length ? await (await getBackend()).getPublicUsers(ids).catch(() => []) : [];
		blocked = ids.map((id) => cards.find((c) => c.id === id) ?? ({ id, displayName: '', photoUrl: null } as PublicUserCard));
	}
	async function unblock(id: string) {
		if (await unblockPerson(id)) blocked = (blocked ?? []).filter((c) => c.id !== id);
	}

	let bugOpen = $state(false);
	let bugTitle = $state('');
	let bugDesc = $state('');
	let bugSeverity = $state<'low' | 'medium' | 'high' | 'critical'>('low');
	let bugBusy = $state(false);
	let bugMsg = $state('');
	let bugFailed = $state(false);
	async function sendBug(e: SubmitEvent) {
		e.preventDefault();
		const uid = session.user?.uid;
		if (!uid || bugBusy || !bugTitle.trim() || !bugDesc.trim()) return;
		bugBusy = true;
		bugFailed = false;
		try {
			await (await getBackend()).submitBugReport({ title: bugTitle.trim(), description: bugDesc.trim(), severity: bugSeverity, userId: uid, userEmail: session.user?.email ?? null });
			bugMsg = t('Thank you! Report sent.');
			bugTitle = '';
			bugDesc = '';
			bugSeverity = 'low';
		} catch {
			bugFailed = true;
			bugMsg = t('Something went wrong. Please try again.');
		}
		bugBusy = false;
	}

	let exporting = $state(false);
	let exportFailed = $state(false);
	async function exportData() {
		const uid = session.user?.uid;
		if (!uid || exporting) return;
		exporting = true;
		exportFailed = false;
		try {
			const d = await (await getBackend()).exportUserData(uid);
			const data = {
				generated_at: new Date().toISOString(),
				app: 'Fluly',
				profile: d.profile,
				vocabulary_count: d.vocabulary.length,
				vocabulary: d.vocabulary,
				mastery_evidence_count: d.masteryEvidence.length,
				mastery_evidence: d.masteryEvidence
			};
			const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
			const a = Object.assign(document.createElement('a'), { href: url, download: 'fluly_export.json' });
			document.body.append(a);
			a.click();
			a.remove();
			setTimeout(() => URL.revokeObjectURL(url), 1000);
		} catch {
			exportFailed = true;
		}
		exporting = false;
	}

	// Usage analytics (SettingsScreen, RetentionAnalytics.enabled): the same consent key as the app, synced to analyticsPreferences/{uid} when signed in.
	let analytics = $state<{ enabled: boolean } | null>(null);
	onMount(() => {
		void import('$lib/analytics/analytics.svelte').then((m) => {
			// Shown only when tracking could start, like RetentionAnalytics.available.
			if (m.startAnalytics()) analytics = m.analyticsState;
		});
	});
	const toggleAnalytics = async (on: boolean) => (await import('$lib/analytics/analytics.svelte')).setAnalyticsEnabled(on);

	// Push alerts (SettingsScreen) and the daily reminder (ReminderTimeTile): both live on users/{uid}, so they follow the person across devices.
	let pushSupported = $state<boolean | null>(null);
	let pushBusy = $state(false);
	const pushOn = $derived(session.profile?.doc?.notificationsEnabled === true);
	onMount(() => void getBackend().then((b) => b.pushSupported()).then((v) => (pushSupported = v), () => (pushSupported = false)));
	async function togglePush(e: Event & { currentTarget: HTMLInputElement }) {
		const box = e.currentTarget;
		const enable = box.checked;
		pushBusy = true;
		try {
			const ok = await (await import('../push/push')).applyPush(enable);
			if (enable && !ok) {
				const denied = (await (await getBackend()).pushPermission()) === 'denied';
				toast(denied ? t('Allow notifications for this app in your device settings, then try again.') : t('Could not enable notifications in this browser.'), 5000);
			}
		} finally {
			pushBusy = false;
			box.checked = pushOn; // the switch shows what the profile says
		}
	}
	const DEFAULT_REMINDER_HOUR = 19;
	const remEnabled = $derived(session.profile?.doc?.streakRemindersEnabled !== false);
	const remHour = $derived.by(() => {
		const h = session.profile?.doc?.streakReminderHour;
		return typeof h === 'number' && Number.isInteger(h) && h >= 0 && h <= 23 ? h : DEFAULT_REMINDER_HOUR;
	});
	const hourLabel = (h: number) => new Intl.DateTimeFormat(i18n.locale, { hour: 'numeric' }).format(new Date(2000, 0, 1, h));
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
		{#if session.status === 'signed-in' && session.profile}
			<section aria-labelledby="lx">
				<h2 id="lx">{t('Learning Experience')}</h2>
				<label>{t('Native Language')} <span class="hint">{t('Used for translations')}</span>
					<select value={native} onchange={(e) => setNative(e.currentTarget.value)} data-testid="set-native">
						{#each AVAILABLE_LANGUAGES as [code, name] (code)}<option value={code}>{languageFlag(code)} {t(name)}</option>{/each}
					</select>
				</label>
				<label>{t('Learning Language')} <span class="hint">{t('Set your target language')}</span>
					<select value={learning} onchange={(e) => changeLanguage(e.currentTarget.value)} data-testid="set-learning">
						{#each AVAILABLE_LANGUAGES.filter(([c]) => c !== native || c === learning) as [code, name] (code)}<option value={code}>{languageFlag(code)} {t(name)}</option>{/each}
					</select>
				</label>
				<fieldset class="styles" data-testid="set-correction">
					<legend>{t('Correction style')}</legend>
					{#each STYLES as st (st.code)}
						<label class="style" class:on={correction === st.code}>
							<input type="radio" name="correction" value={st.code} checked={correction === st.code} onchange={() => setCorrection(st.code)} />
							<span><b>{t(st.label)}</b><small>{t(st.description)}</small></span>
						</label>
					{/each}
				</fieldset>
			</section>
		{/if}

		<section aria-labelledby="ap">
			<h2 id="ap">{t('Appearance & App')}</h2>
			<label>{t('App Theme')}
				<!-- Nothing chosen yet shows as Light: light is the default theme. -->
				<select value={s.appThemeStyle ?? 'standardLight'} onchange={(e) => (setAppThemeStyle(browserPrefs(), e.currentTarget.value as AppThemeStyle, s?.readerTheme ?? null), refresh())} data-testid="set-theme">
					{#each APP_THEME_STYLES as st (st)}<option value={st}>{t(STYLE_LABELS[st])}</option>{/each}
				</select>
			</label>
			<label>{t('Reader theme')}
				<select value={s.readerTheme ?? 'light'} onchange={(e) => (setReaderTheme(browserPrefs(), e.currentTarget.value as ReaderTheme), refresh())} data-testid="set-reader">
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
			{#if analytics}
				<label class="inline sw" data-testid="set-analytics-row">
					<input type="checkbox" role="switch" checked={analytics.enabled} onchange={(e) => toggleAnalytics(e.currentTarget.checked)} data-testid="set-analytics" />
					<span class="two">{t('Usage analytics')}<small>{t('Share app and learning activity to help improve Fluly')}</small></span>
				</label>
			{/if}
			{#if session.status === 'signed-in' && session.profile}
				<label class="inline sw" data-testid="set-push-row">
					<input type="checkbox" role="switch" checked={pushOn} disabled={pushBusy || (pushSupported === false && !pushOn)} onchange={togglePush} data-testid="set-push" />
					<span class="two">{t('Push alerts')}<small>{pushSupported === false && !pushOn ? t('Notifications are not available in this browser.') : t('Messages and new episodes from followed shows')}</small></span>
				</label>
				{#if pushOn}
					<label class="inline sw" data-testid="set-reminder-row">
						<input type="checkbox" role="switch" checked={remEnabled} onchange={(e) => writeProfile({ streakRemindersEnabled: e.currentTarget.checked })} data-testid="set-reminder" />
						<span class="two">{t('Daily reminder')}<small data-testid="set-reminder-text">{remEnabled ? t('Every day at {time}. Tap to change.', { time: hourLabel(remHour) }) : t('Off')}</small></span>
					</label>
					{#if remEnabled}
						<label>{t('Reminders are sent on the hour')}
							<select value={String(remHour)} onchange={(e) => writeProfile({ streakReminderHour: Number(e.currentTarget.value) })} data-testid="set-reminder-hour">
								{#each Array.from({ length: 24 }, (_, h) => h) as h (h)}<option value={String(h)}>{hourLabel(h)}</option>{/each}
							</select>
						</label>
					{/if}
				{/if}
			{/if}
			<div>
				<Button onclick={retakeOnboarding} data-testid="set-onboarding">{t('Retake Onboarding')}</Button>
				<span class="hint">{t('Reset preferences')}</span>
			</div>
			<div>
				<Button onclick={() => (cacheOpen = true)} data-testid="set-clear-cache">{t('Clear Lesson Cache')}</Button>
				<span class="hint">{t('Forces a fresh reload next launch')}</span>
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

		{#if session.status === 'signed-in'}
			<section aria-labelledby="sd">
				<h2 id="sd">{t('Support & Data')}</h2>
				<div class="tiles">
					<button type="button" class="tile" onclick={openBlocked} data-testid="set-blocked"><span aria-hidden="true">🚫</span>{t('Blocked people')}<span class="count">{blockedIds.length || ''}</span></button>
					<button type="button" class="tile" onclick={() => ((bugOpen = true), (bugMsg = ''))} data-testid="set-bug"><span aria-hidden="true">🐞</span>{t('Report a Bug')}</button>
					<button type="button" class="tile" onclick={exportData} disabled={exporting} data-testid="set-export"><span aria-hidden="true">⬇️</span><span class="two">{t('Export Data')}<small>{exporting ? t('Generating export file... please wait.') : t('Download your profile')}</small></span></button>
				</div>
				{#if exportFailed}<p role="alert" class="err" data-testid="set-export-error">{t('Something went wrong. Please try again.')}</p>{/if}
			</section>
		{/if}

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

{#if cacheOpen}
	<Modal title={t('Clear Lesson Cache')} onclose={() => (cacheOpen = false)} testid="set-cache-dialog" dismissible>
		<p>{t('Lessons saved by this browser for faster loading are removed and load fresh next time. Offline downloads, settings, vocabulary and sign-in are kept.')}</p>
		<div class="row">
			<Button onclick={() => (cacheOpen = false)} data-testid="set-cache-cancel">{t('Cancel')}</Button>
			<Button variant="primary" onclick={clearCache} disabled={cacheBusy} data-testid="set-cache-confirm">{t('Clear')}</Button>
		</div>
	</Modal>
{/if}

{#if blockedOpen}
	<Modal title={t('Blocked people')} onclose={() => (blockedOpen = false)} testid="set-blocked-list" dismissible>
		{#if blocked === null}
			<p class="muted" role="status">{t('Loading...')}</p>
		{:else if blocked.length === 0}
			<p class="muted" data-testid="set-blocked-empty">{t("You haven't blocked anyone.")}</p>
		{:else}
			<ul class="people">
				{#each blocked as b (b.id)}
					<li>
						<Avatar name={b.displayName || '?'} src={b.photoUrl} size={40} />
						<span class="name">{b.displayName || t('Fluly user')}</span>
						<Button onclick={() => unblock(b.id)} data-testid={`set-unblock-${b.id}`}>{t('Unblock')}</Button>
					</li>
				{/each}
			</ul>
		{/if}
	</Modal>
{/if}

{#if bugOpen}
	<Modal title={t('Report a Problem')} onclose={() => (bugOpen = false)} testid="set-bug-dialog" dismissible>
		<form class="bug" onsubmit={sendBug}>
			<label>{t('Subject')}<input bind:value={bugTitle} maxlength="200" required data-testid="set-bug-title" /></label>
			<label>{t('Description')}<textarea bind:value={bugDesc} rows="5" maxlength="5000" required data-testid="set-bug-desc"></textarea></label>
			<label>{t('Impact Severity')}
				<select bind:value={bugSeverity} data-testid="set-bug-severity">
					{#each ['low', 'medium', 'high', 'critical'] as const as sv (sv)}<option value={sv}>{t(sv.toUpperCase())}</option>{/each}
				</select>
			</label>
			{#if bugMsg}<p role={bugFailed ? 'alert' : 'status'} class:err={bugFailed} data-testid="set-bug-message">{bugMsg}</p>{/if}
			<div class="row">
				<Button variant="quiet" onclick={() => (bugOpen = false)}>{t('Cancel')}</Button>
				<Button type="submit" variant="primary" disabled={bugBusy || !bugTitle.trim() || !bugDesc.trim()} data-testid="set-bug-send">{t('Submit')}</Button>
			</div>
		</form>
	</Modal>
{/if}

<style>
	.styles {
		display: grid;
		gap: var(--space-2);
		margin: 0;
		padding: 0;
		border: 0;
	}
	legend {
		margin-block-end: var(--space-1);
		padding: 0;
	}
	.style {
		display: flex;
		gap: var(--space-3);
		align-items: flex-start;
		padding: var(--space-3);
		cursor: pointer;
		border: 1.5px solid var(--c-border);
		border-radius: var(--radius);
	}
	.style.on {
		background: var(--c-accent-soft);
		border-color: var(--c-accent);
	}
	.style input {
		margin-block-start: 0.2rem;
		accent-color: var(--c-accent);
	}
	.style span,
	.two {
		display: grid;
		gap: 0.1rem;
	}
	.style small,
	.two small {
		font-size: 0.8125rem;
		color: var(--c-muted);
	}
	.tiles {
		display: grid;
		gap: var(--space-2);
	}
	.tile {
		display: flex;
		gap: var(--space-3);
		align-items: center;
		min-block-size: 3rem;
		padding: var(--space-2) var(--space-3);
		font: inherit;
		font-weight: 600;
		color: inherit;
		text-align: start;
		cursor: pointer;
		background: var(--c-surface-subtle);
		border: 0;
		border-radius: var(--radius);
	}
	.tile:hover:not(:disabled) {
		background: var(--c-accent-soft);
	}
	.tile:focus-visible {
		outline: 3px solid var(--c-focus);
		outline-offset: 2px;
	}
	.tile:disabled {
		cursor: progress;
		opacity: 0.7;
	}
	.count {
		margin-inline-start: auto;
		color: var(--c-muted);
	}
	.people {
		display: grid;
		gap: var(--space-2);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.people li {
		display: flex;
		gap: var(--space-3);
		align-items: center;
	}
	.name {
		flex: 1;
		font-weight: 600;
	}
	.bug {
		display: grid;
		gap: var(--space-3);
	}
	textarea {
		padding: var(--space-2) var(--space-3);
		font: inherit;
		color: inherit;
		resize: vertical;
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
	}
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
	label.sw {
		align-items: flex-start;
	}
	label.sw input {
		margin-block-start: 0.2rem;
		accent-color: var(--c-accent);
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
